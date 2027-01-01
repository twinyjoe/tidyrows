# Progress tracker

**Status:** milestone 0 is done and merged. Milestone 1 is done and merged. Milestone 2 is done and merged. Milestone 3 is done and merged. Milestone 4 is done and merged.
**Last updated:** 1 January 2027
**Now:** Joe reviews and merges the pull request of milestone 5.
**Next:** milestone 5, step 11, after the merge.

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

- [x] 1. Create and revoke share links in a dialog on the report page
- [x] 2. Public shared page at `/s/[token]`, hidden from search engines, without cell values or the file name
- [x] 3. Login on the live site with Google and GitHub only. Email and password stay available for development.
- [x] 4. Limits: login tries counted in the database, cleaning the sample per visitor, and stored files per account
- [x] Extra: new look, part A. Joe added `context/design.md` and asked for this before step 5. All existing screens use it.
- [x] Extra: new look, part B. A fuller home page, with the real score of the sample.
- [x] 5. Daily job: delete files after 30 days, keep the report, and remove abandoned uploads
- [x] 6. Engine stores files in Backblaze B2. Local disk stays the default for development.
- [x] 7. A sleeping engine: pages wake it, say that it can take a minute, and continue by themselves
- [x] 8. Measure an optimised build with 512 MB of memory and a tenth of a processor, for checking and for cleaning, and with 300 columns. Uploads may now be up to 25 MB, 10 million cells and 2 million rows, and the engine works on one file at a time.
- [x] 9. Dockerfile for the engine, built in CI. It sets `MALLOC_MMAP_THRESHOLD_=131072` and `MALLOC_ARENA_MAX=2` and uses a Debian image, because step 8 showed that the engine otherwise keeps memory it no longer needs.
- [x] 10. Browser tests, CI and pull request. The Prisma, ESLint and npm audit warnings are still there, see the known risks.
- [ ] 11. After the merge, deploy: Neon on PostgreSQL 16, B2, Render, Vercel, and login keys for the live address, with a Google project for TidyRows. Set `EMAIL_LOGIN` to `off` and a `CRON_SECRET`, and check after a day that the daily job ran. Test a real upload at the limit. Add a rule to the bucket that cancels unfinished uploads after a day, which the test bucket does not have yet. Make the image public on GitHub, set `/health` as Render's health check, and start a deploy there after each release.
- [ ] 12. README with screenshots, a live link and a note about the wait on a first visit, in a second pull request

Steps 1 and 2 include tests that only the owner can share a report and that a revoked link stops working.

Done when a stranger can use the live demo and open a shared report.

## Open questions

- **How can the engine handle larger files?** It now refuses more than 25 MB, 10 million cells or 2 million rows, because the free host has 512 MB of memory and a tenth of a processor. Ideas, none chosen yet:
  - Cleaning keeps the original table and the clean copy in memory together. Cleaning in parts, column by column or in blocks of rows, would need less.
  - Every cell takes 16 bytes as text, even a blank one. Columns with few different values could be stored once per value.
  - Finding duplicates needs memory for every row. Comparing short fingerprints that are written to disk would need less.
  - Filling, capping and scaling many columns is slow. A hard file at the limit needed about 45 seconds of a full processor, which is many minutes on the free host. Find out where that time goes first.
  - A paid host with more memory would be the simplest way, but TidyRows should cost nothing.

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
| 30 Dec 2026 | The engine runs on Railway. Test a real 100 MB upload there, and move to Fly.io only if it fails. | Joe |
| 30 Dec 2026 | Password reset by email before launch, and new email accounts must confirm their address. This needs an email service and a domain that Joe owns. | Joe |
| 30 Dec 2026 | A daily job deletes files after 30 days and keeps the report. It also removes unfinished uploads of people who never return. | Joe |
| 30 Dec 2026 | A shared report shows the score, problem counts, charts of those counts and column names, but no cell values | Joe |
| 30 Dec 2026 | Each account can store up to 500 MB of uploaded files | Joe |
| 31 Dec 2026 | Running TidyRows costs nothing, and no service gets a payment card. The engine runs on Render's free plan instead of Railway. | Joe |
| 31 Dec 2026 | Files go to Backblaze B2 instead of Cloudflare R2, because it should not need a card | Joe |
| 31 Dec 2026 | The live site offers only Google and GitHub logins. No emails, so no password reset and no domain. This replaces the decision of 30 December. | Joe |
| 31 Dec 2026 | Each account can store up to 100 MB instead of 500 MB, because the free storage holds 10 GB in total | Joe |
| 1 Jan 2027 | `design.md` decides the general look, and `ui-context.md` wins a conflict. No gradients. Problem colours, score bands, dark mode and accessibility rules stay. | Joe |
| 1 Jan 2027 | The home page becomes a fuller landing page. Charts get a box with a title and description, and their bars stay grey instead of violet. | Joe |
| 1 Jan 2027 | Uploads may be up to 25 MB, and the engine works on one file at a time. This replaces the 100 MB of 28 December. | Joe |
| 1 Jan 2027 | A file may have at most 10 million cells and 2 million rows, because those fill the memory and not the size alone | Joe |

## Known risks

- **Prisma versions:** npm installs Prisma 8 by default, and Better Auth does not support it yet. Install 7.10.1 explicitly. On 1 January 2027 it was still the newest finished version 7.
- **ESLint 9:** no longer supported by its authors, but the Next.js lint plugins do not accept 10 yet. Checked again on 1 January 2027: the React, import and accessibility plugins still stop at 9.
- **npm audit warnings:** Prisma 7.10.1's command-line tool brings in `effect` 3.20.0 and `mysql2` 3.24.4, both with high-severity warnings. The client the app uses does not depend on them. npm's fix is Prisma 8, which Better Auth does not support. Checked again on 1 January 2027: the same two warnings, and no Prisma 7 without them.
- **Visitor addresses:** the limits trust `X-Forwarded-For`, which Vercel replaces. On the live site, check once that a made-up address does not get around the login limit.
- **Clean copies:** they do not count towards the 100 MB per account, so one account can take up to about twice that. The free storage holds 10 GB.
- **Google login name:** Google's page shows the app name of the Google Cloud project that holds the keys, now `n8n-local`. Create a separate project for TidyRows before launch.
- **Unconfirmed emails:** where the email login is on, anyone can sign up with an address that is not theirs. The live site must set `EMAIL_LOGIN` to `off`. Such an account is never joined to a Google or GitHub login with the same address.
- **Daily job:** it runs only on the live site. It uses Vercel Schedules, which is still a beta version. Vercel does not promise that every run happens, so a file can stay a little longer than 30 days.
- **Sleeping engine:** on Render's free plan, the first visitor after 15 quiet minutes waits about a minute. This was tested with an engine that was stopped and started on this computer. Check it on Render after the launch. A very busy engine could take longer than 3 seconds to answer and look asleep. In step 8 it took at most 2.3.
- **Free plans:** Render has 512 MB of memory and a tenth of a processor, B2 holds 10 GB and Neon 1 GB. They can change, so check them again just before the launch. Whether B2 asks for a card shows only at sign-up.
- **Deleted files in B2:** they stay hidden in the bucket for one to two days before they are really gone. They still count towards the 10 GB until then.
- **Large files:** the whole file is held in memory, and the number of cells and rows matters more than the size. With 512 MB, a typical 25 MB file needed up to 164 MB. The hardest files that the limits allow needed 416 MB, with the memory settings from step 9. Each upload that arrives meanwhile needs about 15 MB more, so many at the same moment could still stop the engine.
- **Speed:** with a tenth of this computer's processor, a typical 25 MB file took about a minute to check and a minute to clean. Hard files take longer: one at the limit needed 3 minutes to check, and filling and scaling ten columns of another needs 45 seconds of a full processor, so many minutes. Everyone else waits meanwhile. Render's processor may be faster or slower. The engine always said that it was awake within 2.3 seconds, and pages wait 3.
- **Files with hundreds of columns:** the report page of a 10 MB file with 300 columns is 5.2 MB and took 2.3 seconds on this computer in a production build. Vercel limits answers to 4.5 MB, but not pages that arrive in pieces, as these do. Open one on the live site to be sure.
- **Quotation marks inside values:** a file with a value such as `5" pipe` without quotes around it is refused, although Excel accepts it.
- **Star ratings:** `5*` looks like a number with a footnote mark, so a column of these is reported as format problems.
- **Polars changes:** its Rust API changes between minor versions. Keep it pinned.
- **`ERROR` and `UNKNOWN` as real data:** in a log file, `ERROR` can be a real value, but the report and the score count it as missing. It can be unticked when cleaning.
- **Ambiguous dates:** `03/04/2026` has two readings. Ask the user, never guess.

## Ideas for later

- Splitting a file into related tables (from the brief)
