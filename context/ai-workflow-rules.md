# AI workflow rules

Rules for any AI assistant working on TidyRows. They are **Proposed**, except the four product rules, which come from the brief.

## Before starting

1. Read [progress-tracker.md](progress-tracker.md) to see what is current.
2. Read [project-overview.md](project-overview.md) for scope.
3. Read the file that fits the task: [architecture.md](architecture.md) for services, data and tokens, [ui-context.md](ui-context.md) for screens, [design.md](design.md) for their general look, and [code-standards.md](code-standards.md) for any code.
4. Look at the existing code before adding to it.

If these files and the code disagree, say so. Do not silently pick one.

## Product rules to protect

1. Users see only their own files and reports, unless a report is shared.
2. The engine accepts uploads only with a short-lived token from Next.js. The demo accepts none.
3. The original file is never changed.
4. Large files are processed in chunks where possible.

If a task seems to need breaking one of these, stop and ask Joe.

## While working

- Do one tracker item at a time, in the smallest version that fully works.
- Stay in scope. Put other ideas under "Ideas for later" in the tracker.
- For a change that touches both services, update the example in `contracts/` first.
- Check current documentation for Next.js 16, Prisma 7, Better Auth and Polars. Older examples are often wrong for these versions.
- Do not upgrade Prisma to 8, TypeScript to 7 or ESLint to 10 until the notes in `architecture.md` say the blockers are gone.
- Add a dependency only when it saves real work, and say why.
- Finish a step, run its checks, update the tracker, then stop. Commit only after Joe has reviewed it.
- Fix the cause of a failing test. Do not weaken or skip the test.

## Decide or ask

| Go ahead | Ask Joe first |
|---|---|
| Names, file layout and small refactors within the task | Adding or removing a feature |
| Replacing a **Proposed** detail when the code shows a better way, then noting it | Changing a rule or tool from the brief |
| Adding tests and fixtures | Anything that costs money or needs a new account |
| Local database resets | Deleting or migrating deployed data |
| | Settling an **Open** question |

## Before saying it is done

- [ ] Formatting, linting, type checks and tests pass for each part that changed.
- [ ] The feature was run, not just compiled. UI work was checked at phone and desktop width, in light and dark mode.
- [ ] New private data has an ownership test.
- [ ] Error and empty states exist.
- [ ] The tracker is updated.
- [ ] The summary says what was tested and what was not.

## Keeping these files true

| When this changes | Update |
|---|---|
| Scope, definitions or the score | `project-overview.md` |
| Services, data model, tokens or versions | `architecture.md` |
| Screens, colours or wording | `ui-context.md`. `design.md` describes the look we borrow from, so leave it as it is. |
| Conventions | `code-standards.md` |
| Task status, decisions or open questions | `progress-tracker.md` |

Edit the existing text instead of adding a correction below it. When Joe confirms a proposal, remove its **Proposed** label and add a line to the decision log.

## Setup

Joe develops with Claude Code. It loads `CLAUDE.md` from the repository root at the start of every session, and that file points to this folder. Keep it short, and put details here instead.
