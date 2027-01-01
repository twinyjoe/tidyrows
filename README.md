# TidyRows

[![CI](https://github.com/twinyjoe/tidyrows/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/twinyjoe/tidyrows/actions/workflows/ci.yml)

A CSV data health checker. Upload a messy file, see what is wrong with it, fix it, and download a clean copy.

**Status:** early development. You can open the report for a built-in sample file at `/demo` and clean it without an account. You can also create an account or log in with Google or GitHub, upload a file and see its report with charts. Your reports are listed, and you can reopen or delete them. You can fix a file, preview the result and download a clean copy. You can also share a report with a link that shows no values from the file, and turn the link off again.

## How it is built

A Next.js web app handles pages, accounts and permissions. A separate Rust service, the engine, does the work on the files.

| Folder | What it holds |
|---|---|
| `web/` | Next.js app, with PostgreSQL through Prisma |
| `engine/` | Rust service built with Axum |
| `contracts/` | Example JSON messages that both services are tested against |
| `fixtures/` | Small messy CSV files for tests |
| `context/` | Scope, design decisions and progress |

To learn more, read [the project overview](context/project-overview.md), [the architecture](context/architecture.md) or [the progress tracker](context/progress-tracker.md).

## Run it on your computer

These steps were tested on Linux. You need:

- [nvm](https://github.com/nvm-sh/nvm), which installs the right Node.js version
- [rustup](https://rustup.rs), which installs the right Rust version, and a C compiler (`build-essential` on Ubuntu)
- PostgreSQL 16, running on port 5432

### 1. Get the code

```bash
git clone https://github.com/twinyjoe/tidyrows.git
cd tidyrows
```

### 2. Create the database

The first command asks you to choose a password. Use only letters and numbers, because it becomes part of a web address.

```bash
sudo -u postgres createuser --createdb --pwprompt tidyrows
sudo -u postgres createdb --owner=tidyrows tidyrows
```

### 3. Add your settings

```bash
cp web/.env.example web/.env
cp engine/.env.example engine/.env
openssl rand -base64 32
```

Open `web/.env`. Replace `your-password` with your database password, and set `BETTER_AUTH_SECRET` to the text the last command printed.

The web app signs its requests to the engine with a private key, and the engine checks them with the matching public key. Run these commands once. They create both keys and add them to the two files:

```bash
key=$(openssl genpkey -algorithm ed25519)
echo "ENGINE_TOKEN_PRIVATE_KEY=$(openssl pkey -outform DER <<< "$key" | base64 -w0)" >> web/.env
echo "ENGINE_TOKEN_PUBLIC_KEY=$(openssl pkey -pubout -outform DER <<< "$key" | base64 -w0)" >> engine/.env
```

To make new keys later, delete the old lines from both files first. Git ignores both files.

### 4. Start the engine

```bash
cd engine
cargo run
```

Leave it running. The first start takes longer, because it downloads and builds everything.

### 5. Start the web app

In a second terminal, from the `tidyrows` folder:

```bash
nvm install
cd web
npm ci
npm run db:deploy
npm run dev
```

`npm ci` reports some security warnings from Prisma's command-line tool. Do not run `npm audit fix --force`: it installs Prisma 8, which Better Auth does not support yet.

Open <http://localhost:3000> and choose **Try the sample** to see a report. To check that all the parts are connected, open <http://localhost:3000/api/health>. It should show:

```json
{ "status": "ok", "database": "up", "engine": "up" }
```

### 6. Optional: log in with Google and GitHub

Each button appears once its two keys are in `web/.env`. Without them, people log in with an email and password. The live site sends no emails, so it sets `EMAIL_LOGIN="off"` and offers only these two buttons.

| | Where to create the keys | Callback address |
|---|---|---|
| Google | Google Cloud Console, **Google Auth Platform**, **Clients**, type **Web application** | `http://localhost:3000/api/auth/callback/google` |
| GitHub | **Settings**, **Developer settings**, **OAuth Apps** | `http://localhost:3000/api/auth/callback/github` |

Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, then restart the web app. While the Google app is in testing, add your own address under **Audience**, **Test users**.

### 7. Optional: store files in a bucket

The engine keeps files in `engine/data`. The live site uses Backblaze B2 instead, because its host wipes the disk. Any service with the S3 API should work.

1. Create a private bucket. Under **Lifecycle Settings**, choose **Keep only the last version of the file**, or deleted files stay forever.
2. Create an application key for only this bucket, with read and write access. The master key does not work.
3. Set `STORAGE_BACKEND="s3"` and the `S3_` lines in `engine/.env`, then restart the engine. Its log says whether the storage answers.

This test stores a few files in the bucket, checks them and deletes them again. Run it in `engine/`:

```bash
cargo test real_bucket -- --ignored
```

### 8. Only on the live site: the daily cleanup

Once a day, the live site deletes files uploaded more than 30 days ago and keeps their reports. `web/vercel.json` sets the time, and the request needs the secret `CRON_SECRET`. On your computer nothing starts it, so your files stay.

## Run the checks

| In `engine/` | In `web/` |
|---|---|
| `cargo fmt --check` | `npm run format:check` |
| `cargo clippy --all-targets -- -D warnings` | `npm run lint` |
| `cargo test` | `npm run typecheck` |
| | `npm test` |
| | `npm run build` |

The browser tests open the demo, sign up, and upload and clean files. They start both services on ports 3100 and 8180, so your own can keep running. They use the same database and remove the accounts and files they create. In `web/`:

```bash
npx playwright install chromium
npm run test:e2e
```

The first command downloads a test browser and is needed only once.

GitHub runs the same checks on every push.
