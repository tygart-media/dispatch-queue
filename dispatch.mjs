// Dispatch Queue CLI — the hot-path queue ops, one issue per dispatch item.
// Contract (labels + machine block) documented in README.md; agents using the
// GitHub API/MCP directly follow the same contract.
//
// Usage: GITHUB_TOKEN=... DISPATCH_REPO=owner/repo node dispatch.mjs <command> [args]
//
//   file    --title "..." [--priority now|next|later] [--type task|routine|work-order]
//           [--requested-by <name>] [--model-hint sonnet] [--gate] [--body "..."]
//   list    [--status inbox|ready|in-flight|blocked|parked] [--all]
//   claim   <n> --by <agent>            ready/inbox -> in-flight, stamps claimed_by/at
//   status  <n> <inbox|ready|in-flight|blocked>
//   receipt <n> --text "..."            audit-trail comment
//   done    <n> [--text "..."]          close completed (pass --text to leave a
//                                       closing note — e.g. who/what closed it)
//   park    <n> [--text "..."]          close not_planned + status:parked

import {
	gh,
	parseMachineFields,
	withMachineFields,
} from "./github-rest.mjs";

const STATUSES = ["inbox", "ready", "in-flight", "blocked", "parked"];
const [command, ...rest] = process.argv.slice(2);

function opt(name) {
	const i = rest.indexOf(`--${name}`);
	return i === -1 ? null : rest[i + 1];
}
const flag = (name) => rest.includes(`--${name}`);

// positionals = args not part of an --opt pair (boolean flags take no value)
function positionals() {
	const out = [];
	for (let i = 0; i < rest.length; i++) {
		if (rest[i].startsWith("--")) {
			if (!["gate", "all"].includes(rest[i].slice(2))) i++; // skip the opt's value
			continue;
		}
		out.push(rest[i]);
	}
	return out;
}

async function setStatus(issue, status) {
	const keep = issue.labels
		.map((l) => l.name)
		.filter((n) => !n.startsWith("status:"));
	await gh(`/issues/${issue.number}`, {
		method: "PATCH",
		body: { labels: [...keep, `status:${status}`] },
	});
}

const getIssue = (n) => gh(`/issues/${n}`);

switch (command) {
	case "file": {
		const title = opt("title");
		if (!title) fail("--title is required");
		const machine = withMachineFields(opt("body") ?? "", {
			requested_by: opt("requested-by") ?? "unknown",
			model_hint: opt("model-hint") ?? "none",
			gate: flag("gate"),
			claimed_by: null,
			claimed_at: null,
		});
		const labels = [
			"dispatch",
			"status:inbox",
			`priority:${opt("priority") ?? "later"}`,
			`type:${opt("type") ?? "task"}`,
		];
		if (flag("gate")) labels.push("gate:needs-approval");
		const issue = await gh("/issues", {
			method: "POST",
			body: { title, body: machine, labels },
		});
		console.log(`filed #${issue.number}: ${issue.html_url}`);
		break;
	}

	case "list": {
		const status = opt("status");
		if (status && !STATUSES.includes(status)) fail(`unknown status "${status}"`);
		const state = flag("all") || status === "parked" ? "all" : "open";
		const labels = ["dispatch", status ? `status:${status}` : null]
			.filter(Boolean)
			.join(",");
		const issues = await gh(
			`/issues?labels=${encodeURIComponent(labels)}&state=${state}&per_page=100`,
		);
		for (const i of issues) {
			const s = i.labels.find((l) => l.name.startsWith("status:"))?.name ?? "?";
			const p = i.labels.find((l) => l.name.startsWith("priority:"))?.name ?? "";
			console.log(`#${i.number}\t${i.state}\t${s}\t${p}\t${i.title}`);
		}
		if (!issues.length) console.log("(queue empty for this filter)");
		break;
	}

	case "claim": {
		const [n] = positionals();
		const by = opt("by");
		if (!n || !by) fail("usage: claim <n> --by <agent>");
		const issue = await getIssue(n);
		const fields = parseMachineFields(issue.body) ?? {};
		if (fields.gate === true && !issue.labels.some((l) => l.name === "gate:approved")) {
			fail(`#${n} is gated (gate:needs-approval) — do not claim until it's approved`);
		}
		await gh(`/issues/${n}`, {
			method: "PATCH",
			body: {
				body: withMachineFields(issue.body, {
					...fields,
					claimed_by: by,
					claimed_at: new Date().toISOString(),
				}),
			},
		});
		await setStatus(issue, "in-flight");
		console.log(`claimed #${n} for ${by}`);
		break;
	}

	case "status": {
		const [n, status] = positionals();
		if (!n || !STATUSES.includes(status) || status === "parked") {
			fail("usage: status <n> <inbox|ready|in-flight|blocked>  (park via `park`)");
		}
		await setStatus(await getIssue(n), status);
		console.log(`#${n} -> status:${status}`);
		break;
	}

	case "receipt": {
		const [n] = positionals();
		const text = opt("text");
		if (!n || !text) fail("usage: receipt <n> --text \"...\"");
		await gh(`/issues/${n}/comments`, { method: "POST", body: { body: text } });
		console.log(`receipted #${n}`);
		break;
	}

	case "done":
	case "park": {
		const [n] = positionals();
		if (!n) fail(`usage: ${command} <n> [--text "..."]`);
		const text = opt("text");
		if (text) {
			await gh(`/issues/${n}/comments`, { method: "POST", body: { body: text } });
		}
		if (command === "park") await setStatus(await getIssue(n), "parked");
		await gh(`/issues/${n}`, {
			method: "PATCH",
			body: {
				state: "closed",
				state_reason: command === "done" ? "completed" : "not_planned",
			},
		});
		console.log(`${command === "done" ? "closed" : "parked"} #${n}`);
		break;
	}

	default:
		fail(`unknown command "${command ?? ""}" — see header comment for usage`);
}

function fail(msg) {
	console.error(msg);
	process.exit(1);
}
