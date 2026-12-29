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
- `currencies` lists every symbol found in a column. With more than one, money cannot be written as plain numbers.
- `encoding` is `utf-8`, `utf-16` or `windows-1252`. The last one is a guess.
- Column names are as written in the file, so they can repeat or be blank.
- Row numbers match a spreadsheet: the header is row 1, so the first data row is 2.
- `examples` and duplicate `rows` list at most 5 entries. The counts next to them are always complete.
- When a column has more than 5 examples, each kind of problem keeps some, so many missing cells cannot hide an outlier.
- `topValues` lists the 10 most common values. Equal counts go in alphabetical order.
- `histogram` groups the numbers of a column. A bin holds the numbers from `from` up to, but not including, `to`. When all numbers are the same decimal, there is one bin with `from` equal to `to`. Outliers are only counted, in `below` and `above`, because one of them would squeeze all other bins into one. `wholeNumbers` says that the bins hold no decimals, so 10 to 12 means 10 and 11.
- `timeline` groups the dates of a column. Each bin starts at `from` and lasts `step` times one `unit`, which is `day`, `week` (from Monday), `month` or `year`. Dates with two readings are left out, so `bins` can be empty.
- In both, bins without any value are listed too.
- `dayFirstCount` and `monthFirstCount` say how many slash dates can be read only that way, such as `25/09/2026` and `09/25/2026`. Dates with two readings are in `ambiguousCount`. A date such as `04/04/2026` is the same day both ways, so it is in none of them.
- `value` in the score, `ratio`, `statistics` and `outlierLimits` are `null` when there is nothing to calculate.
