# TidyRows

A CSV data health checker. Upload a messy file, see what is wrong with it, fix it, and download a clean copy.

**Status:** in setup. There is nothing to run yet.

## How it is built

| Folder | What it holds |
|---|---|
| `web/` | Next.js app: pages, accounts, permissions and the database (added in setup step 3) |
| `engine/` | Rust service: reads, checks and cleans CSV files (added in setup step 2) |
| `contracts/` | Example JSON messages that both services are tested against |
| `fixtures/` | Small messy CSV files with expected results |
| `context/` | Scope, design decisions and progress |

Start with [the project overview](context/project-overview.md) or [the architecture](context/architecture.md). Current work is in [the progress tracker](context/progress-tracker.md).

## What you need

- Node.js 26. The exact version is in `.nvmrc`, so `nvm install` picks it up.
- Rust, installed with rustup
- PostgreSQL 16
