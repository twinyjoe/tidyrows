# TidyRows

A CSV data health checker. Upload a messy file, see what is wrong with it, fix it, and download a clean copy.

**Status:** in setup. The engine, the database and a plain home page run together.

## How it is built

| Folder | What it holds |
|---|---|
| `web/` | Next.js app: pages, accounts, permissions and the database |
| `engine/` | Rust service: reads, checks and cleans CSV files |
| `contracts/` | Example JSON messages that both services are tested against |
| `fixtures/` | Small messy CSV files with expected results |
| `context/` | Scope, design decisions and progress |

Start with [the project overview](context/project-overview.md) or [the architecture](context/architecture.md). Current work is in [the progress tracker](context/progress-tracker.md).

## What you need

- Node.js 26. The exact version is in `.nvmrc`, so `nvm install` picks it up.
- Rust, installed with rustup
- PostgreSQL 16

## Run the engine

```bash
cd engine
cargo run
```

Then open <http://localhost:8080/health>. It should show `{"status":"ok"}`. To use another port, run `PORT=9000 cargo run`.

The first run downloads the Rust version named in `engine/rust-toolchain.toml`.

## Create the database

The first command asks you to choose a password. Use only letters and numbers, because it goes inside a web address.

```bash
sudo -u postgres createuser --createdb --pwprompt tidyrows
sudo -u postgres createdb --owner=tidyrows tidyrows
cp web/.env.example web/.env
```

Then open `web/.env`, replace `your-password`, and set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 32`. Git ignores this file.

## Run the web app

```bash
nvm install
cd web
npm ci
npm run db:deploy
npm run dev
```

Then open <http://localhost:3000>. With the engine also running, <http://localhost:3000/api/health> should show the database and the engine as `up`.
