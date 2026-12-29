# Progress tracker

**Status:** milestone 0 is done and merged. Milestone 1 is done and merged. Milestone 2 is done and merged. Milestone 3 is in progress on the `history` branch.
**Last updated:** 29 December 2026
**Now:** Joe reviews and merges the pull request for milestone 3.
**Next:** milestone 4, cleaning, on a new branch.

The brief estimates about 4–5 weeks part-time and calls that a rough guess. The split below is **Proposed** and adds up to 5 weeks, with no spare time. If it runs over, ask Joe what to cut.

## Milestones

### 0. Setup (about half a week)

One step at a time. Joe reviews each step before it is committed and the next one starts.

- [x] 1. Create the repository: current files on `main`, then a `setup` branch
- [x] 2. Engine with `GET /health`
- [x] 3. Web app with a plain home page
- [x] 4. Prisma 7 connected to the local `tidyrows` database
- [x] 5. Better Auth base and the first migration. Sign-up and login stay off until milestone 2.
- [x] 6. Web app checks the database and the engine at `/api/health`
- [x] 7. Public GitHub repository `tidyrows`, with CI for formatting, linting, type checks and tests
- [x] 8. Finish the README and the commands in `CLAUDE.md`, then test them in a new clone

Done when a new clone runs locally from the README and CI passes.

### 1. Sample report (about 1 week)

- [x] 1. Sample file and report format
- [x] 2. Read a CSV and detect column types
- [x] 3. Column statistics, missing values, duplicates, outliers and format problems
- [x] 4. Quality score
- [x] 5. Create and check service tokens
- [x] 6. Connect the web app to the engine
- [x] 7. Show the report at `/demo`. Charts come in milestone 3.
- [x] 8. Browser test, CI and pull request

Done when a visitor can open the demo and see a correct report.

### 2. Accounts and upload (about 1 week)

- [x] 1. Sign up, log in and log out with email and password
- [x] 2. File records in the database, with ownership tests
- [x] 3. Engine accepts one upload with a short-lived token and stores it on local disk
- [x] 4. Upload page with progress and cancel
- [x] 5. Run analysis as a job, save the report and show it
- [x] 6. Handle bad, empty and oversized files, and encodings other than UTF-8
- [x] Extra: read money as numbers and report footnote marks. Joe asked for this after testing a real file.
- [x] 7. Browser test of an upload, in CI
- [x] 8. Log in with Google and GitHub, then open the pull request. Joe tried both logins.

Done when a user can upload their own file and nobody else can reach it.

### 3. History (about half a week)

- [x] 1. List your own reports at `/reports` and reopen them. Let the browser tests run on other ports.
- [x] 2. Engine deletes everything stored for one file, with a short-lived `delete` token
- [x] 3. Delete a report, its record and its stored files, after a confirmation
- [x] 4. Clean up what cancelled, failed and interrupted uploads leave behind. Cancelled and failed ones go at once, the rest after 24 hours, when their owner opens the list.
- [x] 5. Engine adds grouped chart data to the report. Reports saved earlier still open, with a note instead of charts.
- [x] 6. Finish the column details: charts with a tooltip and a table, and a small chart in the column table
- [x] 7. Browser tests, CI and pull request

Steps 1, 3 and 4 each include tests that nobody can reach someone else's reports.

Done when a user can leave, come back and find their report.

### 4. Cleaning (about 1 week)

- [ ] Spaces, dates and names
- [ ] Duplicates, missing values and outliers
- [ ] Min-max and z-score scaling
- [ ] Preview and download
- [ ] Cleaning in the demo
- [ ] Test that the original never changes

Done when the downloaded file matches the preview and the original is untouched.

### 5. Share and launch (about 1 week)

- [ ] Create and revoke share links
- [ ] Move files to Cloudflare R2
- [ ] Test memory and speed with a large file, then set the upload limit
- [ ] Add a Dockerfile for the engine
- [ ] Create the Neon database on PostgreSQL 16
- [ ] Deploy the web app, engine and database
- [ ] Finish the README with screenshots and a live link

Done when a stranger can use the live demo and open a shared report.

## Open questions

| # | Question | Suggestion | Needed by |
|---|---|---|---|
| 1 | Does "names" mean people's names in cells, column names, or both? | People's names in cells, as written in the overview | Milestone 4 |
| 2 | Railway or Fly.io for the engine? | Test both with a 100 MB file | Milestone 5 |
| 5 | Is password reset in the first version? It needs an email service. | Add it before the public launch | Milestone 5 |
| 6 | How long are files kept? | Delete files after 30 days and keep the report | Milestone 5 |
| 7 | What may a shared report show? | Score, problem counts, charts of those counts and column names, but no cell values | Milestone 5 |
| 9 | Should words such as `ERROR` and `UNKNOWN` count as missing values? Now they do not, so a text column full of them looks clean. | Yes, and list them in the report like the other markers. Scores become version 3. | Milestone 4 |

## Decision log

| Date | Decision | Source |
|---|---|---|
| 28 Dec 2026 | Stack, first version, later work and the four product rules | Joe's brief |
| 28 Dec 2026 | Development uses Claude Code in the terminal | Joe |
| 28 Dec 2026 | PostgreSQL 16 everywhere: the installed one locally, the same version in CI and on Neon | Joe |
| 28 Dec 2026 | No Docker for local development. The engine runs with cargo and gets a Dockerfile in milestone 5. | Joe |
| 28 Dec 2026 | npm for the web app | Joe |
| 28 Dec 2026 | Commit each step after Joe reviews it: current files on `main`, then milestone 0 on `setup`. Never commit `.env` files or secrets. | Joe |
| 28 Dec 2026 | Public GitHub repository named `tidyrows`. Commits use Joe's GitHub no-reply address. | Joe |
| 28 Dec 2026 | The sample is made-up coffee shop orders | Joe |
| 28 Dec 2026 | A column is a number or date when 80% of its filled cells fit. Quartiles use linear interpolation. | Joe |
| 28 Dec 2026 | A file with any problem scores at most 99 | Joe |
| 28 Dec 2026 | Charts wait for milestone 3. The demo analysis runs once, without a job. | Joe |
| 28 Dec 2026 | Uploads may be up to 100 MB at first. Measure memory use before launch, then adjust. | Joe |
| 28 Dec 2026 | Log in with email and password, Google or GitHub | Joe |
| 29 Dec 2026 | Money counts as a number, and footnote marks are a format problem. Scores are now version 2. | Joe |
| 29 Dec 2026 | "Healthy" starts at a score of 95 instead of 90. The score itself does not change. | Joe |
| 29 Dec 2026 | Uploads that never finished are removed after 24 hours, when their owner opens the list | Joe |
| 29 Dec 2026 | Reports saved before charts exist stay as they are. They say to upload the file again to see charts. | Joe |

## Known risks

- **Prisma versions:** npm installs Prisma 8 by default, and Better Auth does not support it yet. Install 7.10.1 explicitly.
- **ESLint 9:** no longer supported by its authors, but the Next.js lint plugins do not accept 10 yet. Check again before launch.
- **npm audit warnings:** Prisma 7.10.1's command-line tool brings in `effect` 3.20.0 and `mysql2` 3.24.4, both with high-severity warnings. The client the app uses does not depend on them. npm's fix is Prisma 8, which Better Auth does not support. Check again before launch.
- **Login limits:** Better Auth counts repeated login tries in memory and trusts the `X-Forwarded-For` header. Before launch, count them in the database and set the header that the host controls.
- **Google login name:** Google's page shows the app name of the Google Cloud project that holds the keys, now `n8n-local`. Create a separate project for TidyRows before launch.
- **Unconfirmed emails:** without an email service, anyone can sign up with an address that is not theirs. Such an account is never joined to a Google or GitHub login with the same address.
- **Unfinished uploads of people who never return:** what a closed tab or a crash leaves behind is removed only when its owner opens the list. Before launch, decide with open question 6 whether a daily job should do this for everyone.
- **Large files:** the whole file is held in memory. One of 104 MB needed 480 MB, and two can run at once, so the host needs more than 1 GB or a lower limit.
- **Quotation marks inside values:** a file with a value such as `5" pipe` without quotes around it is refused, although Excel accepts it.
- **Star ratings:** `5*` looks like a number with a footnote mark, so a column of these is reported as format problems.
- **Polars changes:** its Rust API changes between minor versions. Keep it pinned.
- **Mixed date orders:** a column with both `25/09/2026` and `09/25/2026` is not reported as mixed. Fix this before dates are cleaned (milestone 4).
- **Ambiguous dates:** `03/04/2026` has two readings. Ask the user, never guess.

## Ideas for later

- Splitting a file into related tables (from the brief)
- A better look for the charts: one accent colour such as violet for all bars, a light card with a title and description, and a short opening animation that respects reduced motion. Joe wants this when the whole look and feel is improved.
