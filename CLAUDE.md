# TidyRows

A CSV data health checker: upload a messy file, see what is wrong, fix it, download a clean copy. Joe's portfolio project.

Current status and next tasks: @context/progress-tracker.md

## Read before you work

Read the file that fits the task. Do not load all of them every time.

| Task | File |
|---|---|
| Scope, definitions, quality score, cleaning options | `context/project-overview.md` |
| Services, tokens, data model, storage, versions | `context/architecture.md` |
| Any screen, chart or wording | `context/ui-context.md` |
| The look of a screen: type, spacing, surfaces, buttons | `context/design.md`, after `ui-context.md` |
| Any code or test | `context/code-standards.md` |
| Starting or finishing a task, or unsure whether to ask | `context/ai-workflow-rules.md` |

In these files, **Proposed** means a default Joe has not confirmed. **Open** means undecided, so ask Joe before settling it.

Use `context/design.md` for general look: type, spacing, surfaces and buttons. If it conflicts with `context/ui-context.md`, `ui-context.md` wins. No gradients. Keep our problem colours, score bands, dark mode and accessibility rules.

## Stack

- `web/`: Next.js 16, TypeScript, Tailwind, shadcn/ui, Recharts, Better Auth, Prisma 7, PostgreSQL 16, npm
- `engine/`: Rust, Axum, Tokio, Polars, Serde
- Files on local disk first, then Backblaze B2
- Local development uses the installed PostgreSQL and `cargo run`. No Docker.

## Rules that never bend

1. Users see only their own files and reports, unless a report is shared.
2. The Rust engine accepts uploads only with a short-lived token from Next.js. The demo uses a built-in sample and accepts no upload.
3. Never change the original file. Every fix writes a new file.
4. Process large files in chunks where possible.

If a task seems to need breaking one of these, stop and ask.

## Easy mistakes

- Install Prisma as version 7.10.1 exactly. npm's default is 8, which Better Auth does not support.
- Keep TypeScript on 6.0. The lint packages do not accept 7.
- Keep ESLint on 9. Plugins inside `eslint-config-next` do not accept 10.
- Next.js 16 uses `proxy.ts`, not `middleware.ts`. `params`, `cookies()` and `headers()` must be awaited.
- Uploads go from the browser straight to the engine, never through Next.js.
- Read CSV columns as text first, or values such as `00123` lose their zeros.

## Commands

Engine, run in `engine/`:

| Task | Command |
|---|---|
| Run on port 8080 | `cargo run` |
| Test | `cargo test` |
| Lint | `cargo clippy --all-targets -- -D warnings` |
| Format | `cargo fmt` (`cargo fmt --check` only checks) |

Web app, run in `web/` with Node 26 (`nvm use`):

| Task | Command |
|---|---|
| Install, and generate the Prisma client | `npm ci` |
| Run on port 3000 | `npm run dev` |
| Test | `npm test` |
| Browser test, with both services | `npm run test:e2e` (first time: `npx playwright install chromium`) |
| Lint | `npm run lint` |
| Type check | `npm run typecheck` |
| Format | `npm run format` (`npm run format:check` only checks) |
| Production build | `npm run build` |
| Generate the Prisma client after a schema change | `npm run db:generate` |
| Apply existing migrations | `npm run db:deploy` |
| Create a migration after a schema change | `npm run db:migrate -- --name <name>` |

The web app, its tests and its build need `web/.env`. The running engine needs `engine/.env`, but its tests do not. README step 3 creates both files and the key pair they share. Web tests and the web app also need PostgreSQL running with the migrations applied. Never print or commit a `.env` file.

CI runs the same checks on every push: `.github/workflows/ci.yml`. To run the whole app, follow the README.

## Git

Commit a step only after Joe has reviewed it. Never commit `.env` files or secrets. Commits use Joe's GitHub no-reply address, set for this repository only.

## Finishing a task

Run the checks for each part you changed, then update `context/progress-tracker.md`. Say what you tested and what you did not.
