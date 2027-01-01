# Code standards

These rules are **Proposed** except where they carry out a rule from the brief or a decision in the [decision log](progress-tracker.md#decision-log). The aim is code a reviewer can follow without a guide.

## Everywhere

- Prefer simple code over clever code. Add an abstraction at the third use, not the first.
- Comments explain why, not what.
- No secrets in the repository. Never commit a `.env` file. Keep a complete `.env.example` with fake values.
- Use npm for the web app. Commit both lockfiles. Pin `prisma`, `@prisma/client`, `@prisma/adapter-pg` and `polars` to exact versions.
- Never log file contents, cell values, tokens or passwords.

## TypeScript and Next.js

- `strict` and `noUncheckedIndexedAccess` are on. No `any`. Use `unknown` and narrow it.
- Use Server Components by default. Add `"use client"` only for interaction, as low in the tree as possible.
- `params`, `searchParams`, `cookies()` and `headers()` are async in Next.js 16. Await them.
- The request hook file is `proxy.ts`, not `middleware.ts`. Use it only for quick redirects. Real permission checks happen next to the data.
- Validate all outside input with Zod: forms, route parameters, engine responses and environment variables.
- `next lint` no longer exists. Run ESLint directly.
- Files use `kebab-case.tsx`. Components use `PascalCase`. Functions use `camelCase`.

```
web/src/
  app/              routes, kept thin
  components/ui/    shadcn components
  components/       app components
  server/data/      every database query
  server/engine/    token creation and engine calls
  lib/              small shared helpers
```

### Ownership

This is the most important rule in the web app.

- Only `server/data/` imports the Prisma client. The one exception is `server/auth.ts`, because Better Auth needs it.
- Every function there that touches private data takes `userId` first and includes it in the query.
- `userId` comes from the session on the server, never from the request.
- If the record belongs to someone else, return the same 404 as for a missing one.
- The daily cleanup uses one separate function that finds old files of all accounts and gives only ids and statuses. Everything after it uses the owner's id as usual.
- Shared reports use one separate function that takes a share token and returns only the shared fields.

```ts
export async function getReport(userId: string, reportId: string) {
  return prisma.report.findFirst({
    where: { id: reportId, dataset: { userId } },
  });
}
```

### Prisma

- Import the client from the generated output path, not from `@prisma/client`.
- Create one client and reuse it.
- Change the schema only through `prisma migrate dev`. Never edit a migration that has been applied elsewhere.

## Rust

- `cargo fmt` and `cargo clippy --all-targets -- -D warnings` must pass.
- No `unwrap()` or `expect()` on anything a request or file can influence. They are fine in tests and for startup settings.
- Use one error type with `thiserror`, turned into a response in one place.
- Handlers check the token, call a function and return. Data logic lives in modules that know nothing about HTTP.
- Polars work runs in `spawn_blocking`.
- Stream request bodies to storage. Never collect a whole file in memory.
- Only the storage module builds file keys.
- Nothing may write to an `original.csv` key that already exists.

```
engine/src/
  main.rs       startup
  lib.rs        the modules, so tests can use them
  config.rs     settings
  error.rs      the one error type
  auth.rs       token checks
  routes/       HTTP handlers
  jobs.rs       job state and limits
  storage.rs    object_store wrapper
  csv/          detection and reading
  analyze/      types, statistics, problems, score
  clean/        one file per cleaning step
```

## Messages between the two services

- JSON fields are `camelCase`. Use Serde's `rename_all` in Rust.
- Every message shape has an example in `contracts/`. Tests on both sides parse the same example.
- Dates and times are ISO 8601 in UTC.
- JSON has no NaN or infinity. Send `null`.
- Errors always look like this:

```json
{ "error": { "code": "ROW_LENGTH_MISMATCH", "message": "Row 214 has 9 values, expected 8.", "details": { "row": 214, "found": 9, "expected": 8 } } }
```

The UI chooses its wording from `code`. `message` is for developers.

## Tests

| Kind | Tool | Must cover |
|---|---|---|
| Rust unit | `cargo test` | Score, each cleaning step, type and date detection |
| Rust API | `cargo test` | Bad, expired and wrong-scope tokens, second upload, size limit |
| Web unit | Vitest | Validation, token claims, data functions |
| End to end | Playwright | Demo flow, and sign up through download |

Tests that must always exist:

1. User A cannot read, clean, download, share or delete user B's data.
2. A revoked share link stops working.
3. The original file has the same SHA-256 hash before and after cleaning.
4. Leading zeros survive a round trip.
5. Scaling a column of equal values produces no NaN.
6. The demo refuses an upload.

Each file in `fixtures/` is small, made up, and shows one kind of mess. Never commit real personal data.

## Git

- Commit a step only after Joe has reviewed it.
- Commits use Joe's GitHub no-reply address. Check `git config user.email` before the first commit in a new clone.
- Work on short branches. `main` always runs.
- Commit messages start with a verb: "Add z-score scaling".
- Before merging, formatting, linting, type checks and tests pass on both sides.
