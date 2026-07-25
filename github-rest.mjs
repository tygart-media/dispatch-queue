// Shared minimal GitHub REST helper for the dispatch scripts. Zero deps.
//
// Env: GITHUB_TOKEN (required) · DISPATCH_REPO=owner/repo (required). Hot-path
// queue ops stay on REST by design — a Projects v2 board's position rides on
// issue state via the board's built-in workflows, so these scripts never need
// GraphQL.

const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) {
	console.error("GITHUB_TOKEN is required");
	process.exit(1);
}

export const REPO = process.env.DISPATCH_REPO;
if (!REPO) {
	console.error("DISPATCH_REPO is required (owner/repo) — no default, so a missing env var can never silently point at the wrong repo.");
	process.exit(1);
}

export async function gh(pathname, { method = "GET", body, allow404 = false } = {}) {
	const url = pathname.startsWith("https://")
		? pathname
		: `https://api.github.com/repos/${REPO}${pathname}`;
	const res = await fetch(url, {
		method,
		headers: {
			Authorization: `Bearer ${TOKEN}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			...(body ? { "Content-Type": "application/json" } : {}),
		},
		body: body ? JSON.stringify(body) : undefined,
	});
	if (res.status === 404 && allow404) return null;
	if (!res.ok) {
		throw new Error(`${method} ${url} -> ${res.status}: ${await res.text()}`);
	}
	return res.status === 204 ? null : res.json();
}

// --- machine-field block ("yaml dispatch" fenced block in the issue body) ---
// Flat key: value lines only. null/true/false are literals; everything else
// is a plain string. No YAML dependency on purpose.

const BLOCK_RE = /```yaml dispatch\n([\s\S]*?)```/;

export function parseMachineFields(body) {
	const match = (body ?? "").match(BLOCK_RE);
	if (!match) return null;
	const fields = {};
	for (const line of match[1].split("\n")) {
		const m = line.match(/^([\w-]+):\s*(.*)$/);
		if (!m) continue;
		const raw = m[2].trim();
		fields[m[1]] =
			raw === "null" || raw === "" ? null :
			raw === "true" ? true :
			raw === "false" ? false : raw;
	}
	return fields;
}

export function renderMachineFields(fields) {
	const lines = Object.entries(fields)
		.map(([k, v]) => `${k}: ${v === null ? "null" : v}`)
		.join("\n");
	return "```yaml dispatch\n" + lines + "\n```";
}

// Replace the machine block in a body (append one if missing).
export function withMachineFields(body, fields) {
	const block = renderMachineFields(fields);
	if (BLOCK_RE.test(body ?? "")) return body.replace(BLOCK_RE, block);
	return `${body ?? ""}\n\n${block}\n`;
}
