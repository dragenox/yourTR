# YourTR contributor guide

## Project purpose

YourTR is a local-first Indian individual income-tax return preparation assistant. The browser UI talks to a Node.js service bound to localhost. User workspaces and imported rows are stored in a local SQLite database. This is a preparation aid, not a government filing portal.

Read `README.md` before making substantial changes. Preserve these product requirements:

- Do not require PAN or Aadhaar to start or use the supported preparation flow.
- Keep taxpayer data on the user's computer; do not add cloud services, analytics, bank connections, or external uploads without explicit product approval.
- Treat imported bank records as evidence for user review. A category suggestion is never a tax decision and must not silently change taxable income.
- Preserve original imported values when users edit parsed rows. Import, undo, restore, and duplicate handling must remain reversible and clear.
- Keep tax calculations and eligibility rules tied to an explicit assessment year. Do not silently reuse one year's rules for another.
- Be clear when a case is outside the current calculation or return-form scope.

## Project layout

- `src/client/`: React and TypeScript user interface.
- `src/server/`: local Express service, SQLite setup, and API routes.
- `src/shared/`: types and helpers shared by the browser and service.
- `tests/`: synthetic tax and import checks.

Keep UI copy plain enough for someone unfamiliar with Indian tax or banking terms. Make responsive changes work at both desktop and narrow phone widths. Avoid exposing internal implementation terms such as “stage,” “commit,” or database concepts in user-facing copy when a familiar action name will do.

## Local development

Requirements: Node.js 24 or newer and npm.

```sh
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. For a production-style local run:

```sh
npm run build
npm start
```

That serves the app at `http://127.0.0.1:4174`.

Before handing off a code change, run the checks relevant to it. The standard project checks are:

```sh
npm run typecheck
npm test
npm run build
```

Tests must use synthetic records. Never copy a user's actual tax, identity, bank, or imported document data into fixtures, screenshots, issue text, or Git history.

## Shared-agent workflow

- Start by reading this file and `README.md`, then inspect `git status` before editing.
- Preserve work already present in the working tree, including changes made by another person or agent. Do not reset, clean, amend, or rewrite another contributor's work without explicit direction.
- Prefer small, focused changes and explain any migration or behavior change in the handoff.
- Do not add dependencies, connect external services, or change the app's data-sharing behavior without explicit product approval.
- If two contributors are working at once, coordinate file ownership or use separate branches/worktrees. Reconcile changes before merging; do not rely on a shared free-form log as the source of truth for code state.
- Report what changed, what checks ran, and any known follow-up work at handoff.
- Make focused Git commits so changes, rationale, and authorship remain reviewable. Keep the configured human Git identity; add an `Agent: Codex` or `Agent: Claude` trailer to the commit message to identify which assistant did the work. Do not put raw shell history or taxpayer data in commit messages.
- Suggested commit format: a short imperative summary, an optional body explaining why, then the agent trailer, for example `Agent: Claude`.
