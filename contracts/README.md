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
| `run-token.json` | The claims inside a token for one cleaning run |
| `clean-options.json` | The fixes to apply. The web app sends this to start a cleaning run. |
| `clean-run.json` | How a cleaning run is going. `done` is the result for `fixtures/small-orders.csv` with the options above. |
| `clean-sample.json` | The clean demo file with its counts and preview, here for the same rows as in `preview.json` |
| `preview.json` | The first rows of a clean file, here for ` x,1`, `x,1` and `y,2` below the names `a,b` |

A browser uploads with `PUT /datasets/{id}/original`. The file is the whole body, and the answer is `201` without a body.

The web app starts an analysis with `POST /datasets/{id}/analysis`, which answers `202` without a body, and follows it with `GET` on the same address.

The web app deletes everything stored for a dataset with `DELETE /datasets/{id}`, which answers `204` without a body, also when nothing was there. After that, an upload, analysis or cleaning run for this dataset gets `404` with the code `FILE_NOT_FOUND`.

Cleaning uses an id that the web app makes up for each run:

| Request | Token scope | Answer |
|---|---|---|
| `POST /datasets/{id}/runs/{run}` with the options | `clean` | `202` without a body |
| `GET /datasets/{id}/runs/{run}` | `status` | The shape of `clean-run.json` |
| `GET /datasets/{id}/runs/{run}/preview` | `preview` | The shape of `preview.json` |
| `GET /datasets/{id}/runs/{run}/file` | `download` | The clean file. The browser asks for it directly. |

The demo needs no run: `POST /datasets/sample/clean` with the options and a `clean` token answers at once in the shape of `clean-sample.json`, and stores nothing.

Only the newest run of a dataset is kept, so an older one answers `none` or `404`.

In the options:

- `markers` lists what counts as missing besides blank cells. The names are those in the report.
- `columns` goes by the position of a column, from 0, because names can repeat. A fix that is left out is off.
- `dates` is `dayFirst`, `monthFirst` or `keep`, for dates with two readings.
- `outliers` is `cap`, `blank` or `dropRow`. `scaling` is `minMax` or `zScore`.
- `missing` has an `action`: `dropRow`, `median`, `mean`, `mostCommon`, or `text` with the `text` to fill in.
- An unknown field or value gets `422` with the code `INVALID_OPTIONS`.

In a cleaning run and its preview:

- `rowCount` and `changedCells` describe the clean file. The counts of single fixes include rows that were removed afterwards.
- `outliersNotChecked` and `scaledToZero` list positions of columns, from 0.
- A preview has up to 100 rows. `row` is the row number in the original, as a spreadsheet shows it.
- `before` holds the old values of the changed cells, by the position of the column.
- Values longer than 200 characters are cut and end with `…`. The clean file has all of them.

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
- `dayFirstCount` and `monthFirstCount` say how many dates in digits can be read only that way, such as `25/09/2026` and `09/25/2026`. Dates with two readings are in `ambiguousCount`. A date such as `04/04/2026` is the same day both ways, so it is in none of them.
- `wordCount` says how many numbers of a column are in words, such as `forty`. They are not in its statistics.
- `value` in the score, `ratio`, `statistics` and `outlierLimits` are `null` when there is nothing to calculate.
