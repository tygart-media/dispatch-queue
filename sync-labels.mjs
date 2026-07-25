// Idempotent label sync for the Dispatch Queue: creates/updates every label in
// labels.json on the repo. Never deletes — removing a label is a deliberate
// GitHub-UI act, not something a sync loop should do.
//
// Usage: GITHUB_TOKEN=... DISPATCH_REPO=owner/repo node sync-labels.mjs

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gh } from "./github-rest.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { labels } = JSON.parse(
	await readFile(path.join(__dirname, "labels.json"), "utf8"),
);

for (const label of labels) {
	const body = {
		name: label.name,
		color: label.color,
		description: label.description,
	};
	const existing = await gh(
		`/labels/${encodeURIComponent(label.name)}`,
		{ allow404: true },
	);
	if (existing === null) {
		await gh("/labels", { method: "POST", body });
		console.log(`created  ${label.name}`);
	} else if (
		existing.color !== label.color ||
		(existing.description ?? "") !== label.description
	) {
		await gh(`/labels/${encodeURIComponent(label.name)}`, {
			method: "PATCH",
			body,
		});
		console.log(`updated  ${label.name}`);
	} else {
		console.log(`ok       ${label.name}`);
	}
}
