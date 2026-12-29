# Contracts

One example JSON file for each message between the web app and the engine.

Tests on both sides read the same file. If one side changes a message and the other does not, a test fails.

- Change the example here first, then the code on both sides.
- Field names are `camelCase`, except in tokens, where names such as `dataset_id` follow the usual style for JWT claims. Dates are ISO 8601 in UTC.
- Use made-up values only.

| File | What it is |
|---|---|
| `health.json` | The engine's answer to `GET /health` |
| `report.json` | The full report for `fixtures/small-orders.csv`. `GET /datasets/sample/report` answers in this shape. |
| `analysis.json` | How an analysis is going. When it is done, the answer is `{"status":"done","report":…}` with the shape of `report.json`. |
| `error.json` | The shape of every error. `details` holds numbers that say where the problem is, never cell values. It is left out when there is nothing to add. |
| `token.json` | The claims inside a token from the web app |
| `upload-token.json` | The claims that let a browser upload one file |

A browser uploads with `PUT /datasets/{id}/original`. The file is the whole body, and the answer is `201` without a body.

The web app starts an analysis with `POST /datasets/{id}/analysis`, which answers `202` without a body, and follows it with `GET` on the same address.

The web app deletes everything stored for a dataset with `DELETE /datasets/{id}`, which answers `204` without a body, also when nothing was there. After that, an upload or analysis for this dataset gets `404` with the code `FILE_NOT_FOUND`.

In a report:

- `currency` is the symbol most numbers in a column have, or `null` for plain numbers. Numbers with another symbol count as `mixedNumbers` and are left out of the statistics.
- `encoding` is `utf-8`, `utf-16` or `windows-1252`. The last one is a guess.
- Column names are as written in the file, so they can repeat or be blank.
- Row numbers match a spreadsheet: the header is row 1, so the first data row is 2.
- `examples` and duplicate `rows` list at most 5 entries. The counts next to them are always complete.
- When a column has more than 5 examples, each kind of problem keeps some, so many missing cells cannot hide an outlier.
- `topValues` lists the 3 most common values. Equal counts go in alphabetical order.
- `value` in the score, `ratio`, `statistics` and `outlierLimits` are `null` when there is nothing to calculate.
