# Architecture

## The parts

| Part | Built with | Owns |
|---|---|---|
| Web app | Next.js, TypeScript, Tailwind, shadcn/ui, Recharts | Pages, accounts, permissions, the database, issuing tokens |
| Data service ("engine") | Rust, Axum, Tokio, Polars, Serde | Receiving files, analysing them, cleaning them, writing output |
| Database | PostgreSQL 16 through Prisma 7 (installed locally, Neon when deployed) | Users, file records, reports, cleaning runs, share links |
| File storage | Local disk first, then Backblaze B2 | Original files, clean files, job results |

**Proposed:** only the web app talks to PostgreSQL. The engine knows about files and jobs, never about users. This keeps every permission check in one codebase.

## How a file moves through the system

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Next.js
    participant E as Rust engine
    participant S as Storage
    B->>W: Ask to upload (name, size)
    W->>W: Check session, create Dataset
    W-->>B: datasetId + short-lived upload token
    B->>E: Send the file with the token
    E->>S: Stream to a temporary key, then finalise
    E-->>B: Stored
    B->>W: Upload finished
    W->>E: Start analysis (service token)
    loop Until done
        B->>W: Job status?
        W->>E: Job status? (service token)
    end
    W->>W: Save the report in PostgreSQL
    W-->>B: Show the report
```

The browser sends the file straight to the engine. It does not pass through Next.js, because Vercel Functions reject request bodies over 4.5 MB by default. A 20 MiB limit exists in beta on paid plans, which is still small for this app.

Cleaning works the same way: Next.js checks ownership, then starts a job on the engine with the chosen options. The job writes a new file. The preview is read from the very bytes that start that file, and the download returns the same file, so the two cannot disagree.

## Tokens

**Proposed:** every engine route except `GET /health` needs a signed JWT. Next.js holds an Ed25519 private key and the engine holds only the public key, so the engine cannot create tokens.

| Claim | Meaning |
|---|---|
| `iss`, `aud` | `tidyrows-web` and `tidyrows-engine`, always checked |
| `exp` | 5 minutes for uploads, 1 minute for everything else |
| `scope` | One of `upload`, `analyze`, `clean`, `status`, `preview`, `download`, `delete` |
| `dataset_id` | The only dataset this token works for |
| `run_id` | The only cleaning run this token works for. Set for `clean`, `preview` and `download`, and for the `status` of a run. |
| `max_bytes` | Upload tokens only: the size of the file that may be sent |

- The engine fixes the accepted algorithm and never reads it from the token header.
- The engine accepts a token up to 5 seconds after `exp`, because two servers never agree exactly on the time.
- Expiry is checked when the request starts, so a slow upload is not cut off.
- An upload that sends nothing for 30 seconds is given up.
- A dataset accepts one upload. If the original already exists, the engine returns 409. This also stops a token from being reused.
- Only `upload` and `download` tokens reach the browser. The rest stay between servers.
- CORS on the engine allows only the web app's origin. CORS is not a permission check.
- Tokens and file contents are never logged.

## Demo

Next.js issues tokens for a reserved `dataset_id` of `sample`, whose file ships with the engine. The engine refuses the `upload` and `delete` scopes for it. The sample never changes, so the engine analyses it once and keeps the report in memory, with no job and no database record. Next.js reads it from `GET /datasets/sample/report` with an `analyze` token.

Cleaning the sample takes one request, without a job, and stores nothing. The answer holds the counts, the preview and the whole clean file, about 12 KB. All visitors share this dataset, so stored runs would replace each other. The browser saves the file from the answer it already has, so the download cannot differ from the preview. One visitor can clean it 10 times a minute.

## Data model (Proposed)

Better Auth generates `User`, `Session`, `Account` and `Verification`. The tokens that Google and GitHub send at login are not kept, because nothing needs them later. The app adds:

| Model | Main fields |
|---|---|
| `Dataset` | `id`, `userId`, `originalName`, `sizeBytes`, `status`, `fileState`, `errorCode`, `errorDetails` (JSON), `createdAt` |
| `Report` | `id`, `datasetId`, `score`, `scoreVersion`, `rowCount`, `columnCount`, `summary` (JSON), `createdAt` |
| `CleanRun` | `id`, `datasetId`, `options` (JSON), `status`, `changes` (JSON), `errorCode`, `errorDetails` (JSON), `createdAt` |
| `ShareLink` | `id`, `reportId`, `token` (unique), `revokedAt`, `createdAt` |

`Dataset.status` moves through `awaiting_upload → uploaded → analyzing → ready`, or to `failed`. Deleting a dataset deletes its report, runs, links and stored files. It first gets the status `deleting`, which nothing can change back, then its files go, then the record. If the engine does not answer, the record stays, and the next visit to the list or the daily cleanup tries again. A cancelled or failed upload is deleted the same way at once. One that never finished for another reason, such as a closed tab or a crash, goes more than 24 hours after it started, when its owner opens the list or at the next daily cleanup. The database refuses to delete a user who still has datasets, because their stored files would be left behind.

`Dataset.fileState` says whether the file of a report is still there: `stored → deleting → deleted`. Only the daily cleanup changes it. From `deleting` on nobody can clean the file, and its runs are gone. The report and its share link stay.

`CleanRun.status` moves from `running` to `done` or `failed`. The `id` is also the engine's `run_id`.

- The database keeps the same runs as the engine: the last finished one, and at most one newer run that is still going or failed.
- A run is saved before the engine is asked to start it, so a crash in between cannot lose track of it. If the engine answers `none` more than 20 seconds later, the run counts as interrupted.
- Before a new run starts, Next.js asks how the one before went. It may have finished unseen and replaced the older clean file.
- The fixes must fit the report: only its columns, and only markers it lists. Older reports did not look for `ERROR` and `UNKNOWN`, so those words are left alone there.
- A preview or download token is made only for a finished run of the user's own file.

## Storage

Use the Rust `object_store` crate. It has one interface for local disk and S3-compatible storage such as Backblaze B2, so switching is a configuration change.

```
datasets/{datasetId}/original.csv        written once, never changed
datasets/{datasetId}/analysis.json       result of the analysis, once it has ended
datasets/{datasetId}/runs/{runId}.csv    clean file, only the newest is kept
datasets/{datasetId}/runs/{runId}.json   what changed, or why the run failed
datasets/{datasetId}/runs/{runId}.preview.json   the first 100 rows with the old values
```

- `STORAGE_BACKEND` chooses the place: `local` is a folder and the default, `s3` is a bucket with the `S3_` settings. At startup the engine checks that the storage answers and writes the result to its log.
- An upload is written straight to `original.csv`, but nobody can see it before it is complete. Just before that, the engine checks under a lock that no original exists yet, and throws the upload away otherwise. This is safe with one engine. B2's documentation does not say that it can refuse to replace a file.
- A file below 5 MB is written in one request, a larger one in parts of 5 MB.
- Deleting a dataset removes its whole folder. The store does not list the half-written files that stay when the engine is killed, so listing and deleting them one by one would miss some.
- The engine remembers in memory which datasets it deleted. An upload that is still arriving stops, a running analysis or cleaning stores nothing, and an unused upload token no longer works. A restart also ends uploads and analyses, but an unused upload token then works again until its 5 minutes are over.
- A clean file is written in pieces and appears only when it is complete. The earlier run is deleted after that, and stays if the new one fails.
- An engine that is killed while it writes a clean file leaves a half-written one, which goes when the report is deleted.
- B2 only hides a deleted file at first. With the setting "Keep only the last version", it is really gone one to two days later, and no rule is faster. Without that setting, deleted files would stay. Nobody can reach a hidden file through TidyRows.
- An engine that is stopped during a large upload leaves parts in the bucket. They need a rule that cancels unfinished uploads after a day.
- Keys use generated ids. The user's file name is stored in the database for display and never used in a path.
- The engine reads a file from B2 straight into memory, as it does from a disk, so it needs no temporary copy.
- Container disks are usually wiped on redeploy. The public deployment needs B2.

## A sleeping engine

On its free host, the engine sleeps when nobody uses it. Any request wakes it, which takes about a minute.

- `GET /api/health` asks the engine whether it is awake, for at most 3 seconds, and so wakes it too.
- The home page, the list of reports and the page for cleaning a file call it once when they open, so that the engine is often awake before it is needed.
- Pages that need the engine ask it first. If it is asleep, they say so and load their data again every few seconds. That includes the list while a file is being deleted.
- Buttons that need the engine wait in the browser, for up to 3 minutes, and then go on. Only after that does the web app make a token or a record, so nothing runs out or stays behind during the wait.
- Deleting a report does not wait. The report is marked at once, and the list finishes the deletion when the engine is awake.

## Daily cleanup

Once a day, Vercel sends `POST /api/daily-cleanup` with the secret `CRON_SECRET`. `web/vercel.json` holds the time, 03:00 UTC. Without a secret in the settings, nobody can start it.

| What it finds | What it does |
|---|---|
| A report whose file was uploaded over 30 days ago | Deletes the file and its clean copy, keeps the report |
| A file that old without a report | Deletes the file and its record, because there is nothing to keep |
| A file that old whose check was never looked at | Asks the engine for the result first, then does one of the two above |
| An upload that did not finish within 24 hours | Deletes it |
| A deletion that did not work earlier | Tries again |

- It wakes the engine only when there is something to do, and waits up to 2 minutes for it. If the engine stays silent, nothing changes.
- It finds work by what the database says, not by what an earlier run did. So a run that is missed, repeated or cut off does no harm, and the next one goes on.
- It looks at every account, so one function without a `userId` exists for it: `listLeftovers` in `web/src/server/data/cleanup.ts`. It gives only ids and statuses.
- An answer of 503 means that something is left. The log holds only numbers.
- Never run it in a test against the local database, which also holds real files. The unit tests let it see only their own accounts.

## Jobs

**Proposed:** the engine runs jobs inside its own process, with no separate queue.

- Polars work runs through `tokio::task::spawn_blocking`, so it does not block web requests.
- A semaphore lets one job run at a time, because the free host has memory for one file. Others wait their turn.
- The engine keeps the list of running jobs in memory and writes only results to storage. After a restart it answers `none` for a job it lost, so Next.js marks that job failed at once and offers a retry.
- If the engine does not answer, the job may still be running, so Next.js keeps the status and asks again.
- Starting a job that is running or done changes nothing. A failed one starts again.
- Starting a new cleaning run while an older one for the same file is going makes the older one give up. A deletion does the same.
- Next.js saves a finished result the next time its status is read, including when the user returns later. Saving twice must be harmless.
- This assumes one engine instance. More than one needs a shared queue.

## Reading CSV files

1. Turn the file into UTF-8 text. The engine reads UTF-8, UTF-16 with a byte order mark, and Windows-1252. The original stays as uploaded. For now the text is converted in memory, not in a temporary file.
2. Windows-1252 is a guess, because almost any bytes fit it. The report says so, and the engine refuses files that look like damaged UTF-8 or are not text.
3. Find the separator (comma, semicolon or tab) and the line ends (Windows, Unix or old Mac) from the header.
4. Check every row before Polars reads the file, because Polars quietly fills short rows with blanks. Reject an empty file, a blank first row, a misplaced quotation mark, a row with the wrong number of values, more than 1,000 columns (**Proposed**), 2 million rows or 10 million cells. Name the first bad row.
5. Read every column as text, then detect types. Otherwise values such as `00123` lose their zeros. If Polars finds another size than the check did, stop instead of reporting something wrong.

A blank line between two rows counts as a blank row, as in a spreadsheet. Blank lines at the end are ignored.

**What can be chunked**

| Work | Memory use |
|---|---|
| Upload, encoding conversion, trimming, dates, names | Small and steady |
| Counts, minimum, maximum, mean, standard deviation | Small and steady |
| Duplicate detection | Grows with the number of distinct rows |
| Exact quartiles, medians and distinct counts | Can grow with the column size |

Use the Polars lazy API with its streaming engine. Polars quietly falls back to in-memory work for operations that cannot stream, so measure peak memory on a large file. The upload limit of 25 MB comes from such a measurement on 1 January 2027, with the 512 MB of the free host. The tracker lists the numbers under its known risks.

## Order of cleaning steps

1. Mark missing values
2. Fix spaces, then per column: footnote marks, dates, money and names
3. Remove duplicate rows
4. Handle outliers
5. Fill or drop missing values
6. Scale numbers

Statistics for each step come from the output of the step before it, and never depend on the order of the columns.

- A blanked outlier counts as missing in step 5, so it can be filled with an average that leaves it out.
- Averages, medians, outliers and scaling need a column that the report calls a number. Only numbers in the column's main format are compared.
- A calculated value gets at most three decimals more than the numbers in its column. Money gets two, because `$1.234` can be read two ways.
- The most common value follows the report: equal counts go in alphabetical order.
- Filling can make two rows the same. They stay, because the filled value is a guess and no proof of a repeat.
- Filling with an average or median puts more numbers in the middle, which narrows the limits. Checking a clean file again can therefore report a few new outliers.
- Filling may add at most 100 MB to a file. Otherwise one long value in millions of cells would fill the memory.

About scaling:

- Z-score uses the population standard deviation.
- A column where every value is equal scales to 0, with a warning.
- Missing values stay as they are. Other cells that are not a number in the main format keep their value and are counted, such as `two`, or `$5` in a column of plain numbers.
- Scaled numbers have up to six decimals, and more only when two different numbers would become the same. They have no currency symbol.

## The clean file

- It keeps the separator and the column names of the original. Text is UTF-8 and every line ends with `\n`.
- It starts with a byte order mark when the original had one or was not UTF-8. Without it, Excel shows `é` wrongly.
- Only values that need quotation marks get them.
- "Extra spaces" means the same as in the report: at the ends, or repeated inside. Line breaks and tabs inside a value stay. A cell with only spaces becomes empty.

## Limits

| What | Limit | Counted by |
|---|---|---|
| Login and sign-up tries | 3 in 10 seconds, off in development | address of the visitor |
| Cleaning the sample | 10 in a minute | address of the visitor |
| Stored files | 100 MB per account, without the clean copies | records in the database |

- Tries are counted in the table `rate_limit`, because the live site runs in several processes. Better Auth uses it for logins, and `web/src/server/data/tries.ts` for the sample. Rows older than a minute are deleted at the next try, because they hold addresses.
- The address comes from `X-Forwarded-For`. Vercel replaces that header, so a visitor cannot make one up. Another host must do the same.
- Every record takes room until its file is gone, also for an upload that has not finished, because its file may already be stored. Uploads that start together wait for each other, so they cannot take the same room.
- A full account first loses its uploads that stopped over an hour ago, then the new file gets another try.

## Sharing

- A share link holds a random token of 256 bits, not the report id.
- A report has at most one link that works. Its owner can see it again later, so the database keeps the token itself. A link that was turned off never works again, and a new one gets another token.
- It opens a read-only page without login. Revoking it takes effect on the next request.
- Shared pages show the score, the number of rows, problem counts, a chart of those counts, and the names and types of the columns. The share dialog says so.
- They leave out rows and row numbers, example values, the words that count as missing, distinct counts, minimum and maximum values, value distributions, the original file name and all downloads, because those can contain or hint at personal data.
- The server picks the shared fields one by one (`web/src/lib/shared-report.ts`), so a new field in the report stays private until it is added there. The browser never receives the rest.
- A link that was turned off, a deleted report and a made-up link all give the same 404.
- Shared pages are marked `noindex` and are never cached.

## Repository layout (Proposed)

```
web/          Next.js app, including prisma/
engine/       Rust service
contracts/    Example JSON messages, tested by both sides
fixtures/     Small messy CSV files with expected results
context/      These files
CLAUDE.md     Loaded by Claude Code, points to context/
```

## Local development

No Docker. Each part runs directly on the machine:

| Part | How it runs | Address |
|---|---|---|
| Web app | `npm run dev` in `web/` | `localhost:3000` |
| Engine | `cargo run` in `engine/` | `localhost:8080` |
| Database | The installed PostgreSQL 16, database `tidyrows` | `localhost:5432` |

The app connects as its own database role, also called `tidyrows`. The role needs `CREATEDB`, because `prisma migrate dev` creates a temporary shadow database. CI uses PostgreSQL 16 too.

## Deployment

| Part | Host | State |
|---|---|---|
| Web app | Vercel | From the brief |
| Database | Neon, created on PostgreSQL 16 to match local and CI (Neon's default is 18) | Host from the brief, version from Joe |
| Files | Backblaze B2, 10 GB free | From Joe. Cloudflare R2 seems to need a payment card. |
| Engine | Render's free plan. GitHub Actions builds its Docker image from `engine/Dockerfile`, because compiling takes long. | From Joe |

Everything runs on free plans, and no service gets a payment card. If one asks for it, ask Joe.

- Render's free plan has 512 MB of memory and a tenth of a processor. The limits of 25 MB, 2 million rows and 10 million cells come from measurements under them.
- Every push builds the image, starts it with 512 MB and checks it with `engine/check-image.sh`. Only `main` publishes it, as `ghcr.io/twinyjoe/tidyrows-engine`, with the tags `latest` and the commit. Render does not notice a new image by itself, so each release needs a deploy there.
- The image listens on all addresses, runs without special rights and refuses to start without the settings of a bucket. Render sets `PORT`.
- When the host stops the engine, requests that are still going may finish. A running job is lost, and the web app offers another try.
- The image sets `MALLOC_MMAP_THRESHOLD_=131072` and `MALLOC_ARENA_MAX=2`. Without them the engine keeps the memory of a finished job, and a second large job can then stop it. They work only with glibc, so not on Alpine Linux.
- The engine sleeps after 15 minutes without a request and needs about a minute to wake up. See [A sleeping engine](#a-sleeping-engine).
- Render does not say whether it limits the size or time of an upload. Test a real one at the limit before launch.
- The daily cleanup uses Vercel Schedules, which replaces Cron Jobs. It is a beta version, and free accounts can use it. One run may take up to 5 minutes.

## Versions

Checked against the npm, crates.io, Node.js and Rust release lists on 28 December 2026.

| Package | Use | Why |
|---|---|---|
| `prisma`, `@prisma/client`, `@prisma/adapter-pg` | 7.10.1, exact | npm's latest `prisma` is 8.0.1, which Better Auth's adapter does not support |
| `better-auth` | 1.7.32 | Supports Prisma 5 to 7. Includes its Prisma adapter, so import that from `better-auth/adapters/prisma`. |
| `auth` | 1.7.32 | Better Auth's generator. The older `@better-auth/cli` stopped at 1.4.21. |
| `typescript` | 6.0.3 | TypeScript 7 is out, but the lint packages accept only versions below 6.1 |
| `eslint` | 9.39.5 | Version 10 is out, but the React, import and accessibility plugins inside `eslint-config-next` accept only up to 9. ESLint no longer supports version 9, so move to 10 once those plugins accept it. |
| `next` | 16.5.3 | Current |
| `@base-ui/react` / `lucide-react` | 1.10.0 / 1.96.0 | Behind the shadcn/ui components, and icons |
| `class-variance-authority` / `cn` | 0.7.1 / 0.5.2 | Class names in shadcn/ui components. `cn` is made by shadcn. |
| `@playwright/test` | 1.66.1 | Browser test of the demo, with both services running |
| `tailwindcss` / `recharts` | 4.3.5 / 3.11.3 | Current |
| PostgreSQL | 16 | Joe's installed version, used everywhere |
| Node.js | 26 LTS | Meets the Prisma and Next.js minimums |
| Rust | 1.101 | Current stable |
| `axum` / `tokio` / `serde` | 0.8.9 / 1.55.1 / 1.0.230 | Current |
| `polars` | 0.55.2, exact | Minor releases before 1.0 can break code |
| `chrono` / `thiserror` | 0.4.46 / 2.0.27 | Dates and error types |
| `jose` / `jsonwebtoken` | 6.3.1 / 12.0.0 | Create tokens in the web app and check them in the engine |
| `dotenvy` | 0.15.7 | Loads `engine/.env` |
| `object_store` | 0.14.3 | Needs Rust 1.95 or later |
| `tower-http` | 0.6.11 | CORS. Kept at the version other packages already use. |

**Prisma 7 setup**

- Install with explicit versions. A plain `npm install prisma` brings in version 8.
- The generator is `prisma-client` and needs an `output` path.
- The database URL lives in the Prisma config file, not in `schema.prisma`. From 7.10, `prisma init` names that file `prisma7.config.ts`.
- The client needs a driver adapter, here `PrismaPg`.
- Prisma does not read `.env` by itself, so `prisma7.config.ts` loads it. `npm ci` generates the client.
- `DIRECT_URL` is only for Neon. Without it, migrations use `DATABASE_URL`.
- With Neon, use the direct URL for migrations and the pooled URL in the app.
- Better Auth can generate its models but cannot migrate them. Use `prisma migrate`.

## Settings

| Name | Used by |
|---|---|
| `DATABASE_URL`, `DIRECT_URL` | Web |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Web |
| `ENGINE_URL`, which browsers must reach too, because they upload there | Web |
| `ENGINE_TOKEN_PRIVATE_KEY` (one line of base64) | Web |
| `EMAIL_LOGIN` (default `on`). The live site uses `off`, and then Google or GitHub is required. | Web |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, optional | Web |
| `HOST` (default `127.0.0.1`, so only this computer can connect), `PORT` (default 8080) | Engine |
| `ENGINE_TOKEN_PUBLIC_KEY` (one line of base64) | Engine |
| `WEB_ORIGIN` (default `http://localhost:3000`) | Engine |
| `STORAGE_LOCAL_PATH` (default `data`, below `engine/`) | Engine |
| `STORAGE_BACKEND`, added with B2 | Engine |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, added with B2. The names fit any S3-compatible store. | Engine |

## Sources

- [Better Auth: Prisma adapter](https://better-auth.com/docs/adapters/prisma)
- [Prisma 7 setup](https://www.prisma.io/docs/ai/prompts/prisma-7)
- [Vercel: 20 MiB request bodies](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib)
- [Vercel: request headers](https://vercel.com/docs/headers/request-headers)
- [Render: free plan](https://render.com/docs/free)
- [Backblaze B2: prices](https://www.backblaze.com/cloud-storage/pricing)
- [Vercel: limits of schedules](https://vercel.com/docs/schedules/limits)
- [Vercel: from Cron Jobs to Schedules](https://vercel.com/docs/schedules/migrate-from-cron-jobs)
- [Next.js 16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [Polars streaming](https://docs.polars.io/user-guide/concepts/streaming/)
