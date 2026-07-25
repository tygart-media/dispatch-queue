# Dispatch Queue

**GitHub Issues as a structured work queue for AI agents and humans to share — zero new infrastructure, zero new dependencies.**

If you have agents and people both picking up work from the same backlog, you eventually need answers to: what's next, what's claimed, what's blocked, what needs a human's sign-off before an agent touches it, and what happened when it closed. A project-management tool can answer all of that, but it's one more system to keep in sync with the repo the work actually happens in. This is a small, dependency-free pattern for answering the same questions using GitHub Issues you already have — one issue per work item, a label taxonomy for state, and a small fenced YAML block in the issue body for the fields that don't fit as labels.

## Where this fits next to what GitHub already ships

GitHub's own [agent activity in Issues and Projects](https://github.blog/changelog/2026-03-26-agent-activity-in-github-issues-and-projects/) shows live session status (queued/working/waiting-for-review/completed) when a GitHub-hosted coding agent is assigned to an issue. That's the right tool if your agents run *as* GitHub coding-agent sessions. Dispatch Queue is for the more general case: any agent (a local CLI, a scheduled job, a Claude Code session, whatever), any tool, claiming and updating structured state via plain REST calls or the GitHub MCP — no dependency on a specific agent-hosting platform. [Code Conductor](https://github.com/ryanmac/code-conductor) solves a similar problem with a comparable label-and-claim pattern; if that one already fits your workflow, use it — this is a from-scratch, zero-dependency alternative if you want something smaller to read end-to-end and adapt.

## Item shape

One issue per dispatch item, labeled `dispatch`. Human-readable body on top; machine
fields live in one fenced block the scripts read and write:

````markdown
```yaml dispatch
requested_by: alice
model_hint: none
gate: false
claimed_by: null
claimed_at: null
```
````

Keys are flat `key: value` lines (no nesting) so agents can parse without a YAML dependency.

## Label taxonomy

| Label | Meaning |
|---|---|
| `dispatch` | Marks the issue as a queue item at all |
| `status:inbox` → `status:ready` → `status:in-flight` → *(closed)* | Lifecycle. `status:blocked` from anywhere; `status:parked` = closed `not_planned`, revisit deliberately |
| `priority:now` / `priority:next` / `priority:later` | Simple triage priority |
| `gate:needs-approval` → `gate:approved` | Held for a human's sign-off before an agent may claim it |
| `type:task` / `type:routine` / `type:work-order` | What kind of work this is |

Exactly one `status:*` label per open issue; the scripts enforce this. Full label set (names, colors, descriptions) lives in `labels.json` — edit it and run `sync-labels.mjs` to apply.

## Scripts (Node ≥ 22, zero dependencies)

```bash
# one-time / after editing labels.json — idempotent, never deletes a label
GITHUB_TOKEN=... DISPATCH_REPO=owner/repo node sync-labels.mjs

# day-to-day queue ops
GITHUB_TOKEN=... DISPATCH_REPO=owner/repo node dispatch.mjs file --title "..." \
    [--priority now|next|later] [--type task|routine|work-order] \
    [--requested-by alice] [--model-hint sonnet] [--gate] [--body "..."]
node dispatch.mjs list [--status inbox|ready|in-flight|blocked|parked] [--all]
node dispatch.mjs claim <n> --by <agent>
node dispatch.mjs status <n> <inbox|ready|in-flight|blocked>
node dispatch.mjs receipt <n> --text "..."
node dispatch.mjs done <n> [--text "..."]
node dispatch.mjs park <n> [--text "..."]
```

`DISPATCH_REPO` is required — there's deliberately no default, so a forgotten env var can never silently point at the wrong repo.

Agents that already have GitHub API/MCP access can skip the CLI entirely and read/write the same labels and fenced block directly — the conventions above are the contract either way, not the scripts.

## Ambient layer (optional)

`.github/workflows/dispatch-queue-alerts.yml` posts a Slack-compatible webhook payload to `DISPATCH_ALERT_WEBHOOK_URL` whenever a `dispatch`-labeled issue opens, closes, or reopens. No-ops cleanly until the secret exists, and the payload shape is Slack `mrkdwn` — swap the `jq` line if your chat tool needs a different format.

## Suggested rollout

1. Copy `labels.json`, `github-rest.mjs`, `dispatch.mjs`, `sync-labels.mjs` into your repo (or fork this one).
2. Run `sync-labels.mjs` once to create the labels.
3. Optionally set up a [Projects v2](https://docs.github.com/en/issues/planning-and-tracking-with-projects) board as the human-facing view, with built-in workflows for *item added → Inbox* and *issue closed → Done*.
4. File your first item with `dispatch.mjs file` and go.

Nothing here is one-way: it's plain Issues, plain labels, plain comments. Stop using the scripts any time and the data underneath is still just... issues.

## License

MIT — see [LICENSE](./LICENSE).
