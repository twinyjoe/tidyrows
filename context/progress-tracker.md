# Progress tracker

**Status:** milestone 0 is done and merged. Milestone 1 is done and merged. Milestone 2 is done and merged. Milestone 3 is done and merged. Milestone 4 is done on the `cleaning` branch and waits to be merged.
**Last updated:** 30 December 2026
**Now:** Joe reviews and merges the pull request of milestone 4.
**Next:** milestone 5.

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

- [x] 1. Report columns that mix day-first and month-first dates, and count `ERROR` and `UNKNOWN` as missing. Scores become version 3. Reports saved earlier still open.
- [x] 2. Engine cleans a table and writes it as a new CSV: spaces and duplicate rows, with counts of what changed
- [x] 3. Fix dates, names, footnote marks and money, per column. Dates with two readings follow the user's choice.
- [x] 4. Handle missing values and outliers, per column. Only the markers the user left ticked count as missing.
- [x] 5. Min-max and z-score scaling, per column
- [x] 6. Engine runs cleaning as a job, with preview and download. Both read the same stored file, and only the newest clean file is kept.
- [x] 7. Cleaning runs in the database, with permission checks. Deleting a report also removes its clean files.
- [x] 8. Clean page: choose the fixes and answer the question about unclear dates
- [x] 9. Clean page: preview with the changed cells marked, totals and download
- [x] 10. Clean the built-in sample in the demo, without an upload
- [x] 11. Browser tests, CI and pull request
- [x] Extra: read dates such as `2020/02/20`, `2019.12.01` and `03-25-2019`, and write number words such as `forty` as `40`. Joe asked for this after cleaning a real file. Scores become version 4.

Steps 2 to 6 include tests that the original file stays the same, byte for byte. Step 6 tests deleting a file while its cleaning is still running. Steps 6 and 7 test that nobody can preview, clean or download someone else's file.

Done when the downloaded file matches the preview and the original is untouched.

### 5. Share and launch (about 1 week)

- [ ] Create and revoke share links
- [ ] Move files to Cloudflare R2
- [ ] Test memory and speed with a large file, for checking and for cleaning, then set the upload limit
- [ ] Limit how often one visitor can log in or clean the sample
- [ ] Add a Dockerfile for the engine
- [ ] Create the Neon database on PostgreSQL 16
- [ ] Deploy the web app, engine and database
- [ ] Finish the README with screenshots and a live link

Done when a stranger can use the live demo and open a shared report.

## Open questions

| # | Question | Suggestion | Needed by |
|---|---|---|---|
| 2 | Railway or Fly.io for the engine? | Test both with a 100 MB file | Milestone 5 |
| 5 | Is password reset in the first version? It needs an email service. | Add it before the public launch | Milestone 5 |
| 6 | How long are files kept? | Delete files after 30 days and keep the report | Milestone 5 |
| 7 | What may a shared report show? | Score, problem counts, charts of those counts and column names, but no cell values | Milestone 5 |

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
| 29 Dec 2026 | The "names" fix changes people's names in cells, not column names | Joe |
| 29 Dec 2026 | `ERROR` and `UNKNOWN` count as missing values. When cleaning, any marker can be unticked. Scores become version 3. | Joe |
| 29 Dec 2026 | Dates with two readings: the user chooses day first, month first or unchanged, once per column. Nothing is preselected. | Joe |
| 29 Dec 2026 | Two more fixes, off by default: remove footnote marks, and write money as plain numbers unless a column mixes currencies | Joe |
| 29 Dec 2026 | Spaces and duplicates are on by default and apply to the whole file. All other fixes are off and chosen per column. | Joe |
| 29 Dec 2026 | Only the newest clean file is kept for each upload. A new preview replaces it once it is finished. | Joe |
| 29 Dec 2026 | The limit on demo cleaning per visitor waits for milestone 5, with the login limits | Joe |
| 30 Dec 2026 | Read dates with `/`, `-` or `.`, and offer to write English number words as digits, off by default. Scores become version 4. | Joe |

## Known risks

- **Prisma versions:** npm installs Prisma 8 by default, and Better Auth does not support it yet. Install 7.10.1 explicitly.
- **ESLint 9:** no longer supported by its authors, but the Next.js lint plugins do not accept 10 yet. Check again before launch.
- **npm audit warnings:** Prisma 7.10.1's command-line tool brings in `effect` 3.20.0 and `mysql2` 3.24.4, both with high-severity warnings. The client the app uses does not depend on them. npm's fix is Prisma 8, which Better Auth does not support. Check again before launch.
- **Login limits:** Better Auth counts repeated login tries in memory and trusts the `X-Forwarded-For` header. Before launch, count them in the database and set the header that the host controls.
- **Google login name:** Google's page shows the app name of the Google Cloud project that holds the keys, now `n8n-local`. Create a separate project for TidyRows before launch.
- **Unconfirmed emails:** without an email service, anyone can sign up with an address that is not theirs. Such an account is never joined to a Google or GitHub login with the same address.
- **Unfinished uploads of people who never return:** what a closed tab or a crash leaves behind is removed only when its owner opens the list. Before launch, decide with open question 6 whether a daily job should do this for everyone.
- **Large files:** the whole file is held in memory. One of 104 MB needed 480 MB, and two can run at once, so the host needs more than 1 GB or a lower limit.
- **Files with hundreds of columns:** the report page of a file with 300 columns is about 3 MB, and took 2.5 seconds on this computer in a production build. The development server takes much longer. Test this with the large files in milestone 5.
- **Quotation marks inside values:** a file with a value such as `5" pipe` without quotes around it is refused, although Excel accepts it.
- **Star ratings:** `5*` looks like a number with a footnote mark, so a column of these is reported as format problems.
- **Polars changes:** its Rust API changes between minor versions. Keep it pinned.
- **`ERROR` and `UNKNOWN` as real data:** in a log file, `ERROR` can be a real value, but the report and the score count it as missing. It can be unticked when cleaning.
- **Ambiguous dates:** `03/04/2026` has two readings. Ask the user, never guess.

## Ideas for later

- Splitting a file into related tables (from the brief)
- A better look for the charts: one accent colour such as violet for all bars, a light card with a title and description, and a short opening animation that respects reduced motion. Joe wants this when the whole look and feel is improved.
