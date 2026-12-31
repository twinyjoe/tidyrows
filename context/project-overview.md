# Project overview

TidyRows is a CSV data health checker. You upload a messy file, see what is wrong with it, fix it, and download a clean copy. It is Joe's portfolio project, so the finished app should be easy for a stranger to try and the code should be easy to read.

**How to read these files.** Anything labelled **Proposed** is a default filled in while writing these files. It was not in Joe's brief and can be changed freely. **Open** means nobody has decided. Everything else comes from the brief or follows directly from it.

## The main flow

1. Sign up and log in, or open the sample demo without an account.
2. Upload a CSV and watch the progress.
3. Read the report: quality score, column summary, and the problems found.
4. Choose the fixes to apply.
5. Preview the result, then download the clean file.
6. Come back to past reports, or share one with a link.

## First version

| Feature | Done when |
|---|---|
| Accounts | A visitor can sign up, log in and log out. The live site offers only Google and GitHub, because it sends no emails. Private pages redirect to login. |
| Upload | A CSV uploads with a real progress bar, and bad files get a clear error. |
| Column summary | Each column shows its type, missing count, distinct count and basic statistics. |
| Quality score | The report shows a score from 0 to 100 and what lowered it. |
| Problem detection | Missing values, duplicate rows and outliers are counted and located. |
| Format cleaning | Dates, extra spaces and names can be made consistent. |
| Scaling | Chosen numeric columns can be scaled with min-max or z-score. |
| Preview and download | The preview shows the same output the user then downloads. |
| History | A user sees a list of their own reports and can reopen or delete them. Files are deleted after 30 days, and the report stays. |
| Sharing | The owner can create a link to a report and turn it off again. |
| Sample demo | A visitor can check and clean a built-in dataset without signing up. |

## Later, not now

- Splitting a file into related tables.

**Proposed** exclusions from the first version: Excel files, teams, scheduled checks, editing individual cells, a public API, and payments.

## Rules that never bend

1. Users see only their own files and reports, unless a report is shared.
2. The Rust service accepts an upload only with a short-lived token issued by Next.js. The demo uses a built-in sample and never accepts a file.
3. The original file is never changed. Every fix writes a new file.
4. Large files are processed in chunks where possible.

## Column types

A column is a number or a date when at least 80% of its filled cells fit. Otherwise it is text. A column with no filled cells is empty.

- A column with codes such as `00123` is text, even if every value looks like a number.
- Money such as `$4.50`, `$1,200`, `5 €` or `($5)` is a number. The symbols are `$`, `€`, `£`, `¥` and `₹`. `1 cup` is not a number.
- A number in English words, such as `forty` or `one hundred and five`, counts toward the 80% when more cells have digits than words. It is a format problem and stays out of the statistics. The highest is 999.
- `1,200` without a currency and `€1.200` can each be read two ways, so they are not numbers.
- A column has one main number format: plain, or one currency. Only cells in that format count in its statistics and outliers.
- A footnote mark at the end, such as `7[2]` or `12*`, does not change the type.
- Month names can be short or full: `Sep 1, 2026`, `1 September 2026`. Both count as the same format, because `May` is both.
- A date needs a year with four digits, because `Sep 1, 26` could be guessed wrongly.
- Dates in digits can use `/`, `-` or `.`. With the year first, as in `2026/09/01` or `2026.09.01`, there is one reading.
- With the year last, a date such as `03/04/2026` or `03-04-2026` can be read two ways. The report counts these and leaves them out of the earliest and latest date.

## How problems are defined (Proposed)

- **Missing:** an empty cell, a cell with only spaces, or one of `NA`, `N/A`, `NULL`, `NaN`, `None`, `ERROR`, `UNKNOWN` in any letter case. The report lists which markers it matched, because a value such as `NA` or `ERROR` can be real data.
- **Duplicate:** a row identical to an earlier row in every column. The first one is kept. The report uses the raw values. Cleaning removes duplicates after format fixes, so it can find more than the report did, and the preview says so.
- **Outlier:** a numeric value below Q1 − 1.5 × IQR or above Q3 + 1.5 × IQR. Quartiles use linear interpolation, like Excel's `QUARTILE.INC`. If the IQR is 0 the check is skipped and the report says so. An outlier is a value to look at, not proof of an error.
- **Format problem:** leading, trailing or repeated spaces, a value that does not match its column's detected type, a date or number in a different format from most of its column, a date in the less common order when a column has both `25/09/2026` and `09/25/2026` (a tie reports the month-first ones), or a footnote mark at the end: `[2]`, `[b]`, `†`, `‡` or `*`. A cell that is only a mark, such as `[2]`, is not a problem. A cell with several of these counts once.

### Quality score

Each part is a ratio from 0 to 1.

| Part | Weight | Ratio |
|---|---|---|
| Completeness | 40 | non-missing cells ÷ all cells |
| Uniqueness | 25 | non-duplicate rows ÷ all rows |
| Consistency | 25 | non-missing cells with no format problem ÷ non-missing cells |
| Outliers | 10 | numeric values that are not outliers ÷ numeric values checked |

Score = the sum of weight × ratio, rounded to a whole number. If a part has nothing to check, drop it and rescale the other weights to total 100. A file with no data rows gets no score. A file with any problem scores at most 99, so 100 always means nothing was found.

Example: 95% complete, 98% unique, 90% consistent and 99% free of outliers gives 38 + 24.5 + 22.5 + 9.9 = 94.9, shown as **95**.

Store a `scoreVersion` with each report, so old scores still make sense if the formula or a definition changes. Version 2 (29 December 2026) reads money as numbers and reports footnote marks. Version 3 (29 December 2026) reports mixed day and month orders, counts `ERROR` and `UNKNOWN` as missing, and no longer reads dates with a two-digit year. Version 4 (30 December 2026) reads dates such as `2026/09/01`, `2026.09.01` and `09-25-2026`, and counts numbers in words.

## Cleaning options

Spaces and duplicates apply to the whole file. All other fixes are chosen per column.

| Fix | Choices | Default |
|---|---|---|
| Spaces | trim the ends, collapse repeated spaces | on |
| Dates | convert to `YYYY-MM-DD` | off |
| Names | title-case people's names that are all upper or all lower case | off |
| Footnote marks | remove marks such as `[2]` or `*` at the end | off |
| Number words | write `forty` as `40`, offered when a number column has such words | off |
| Money | write as plain numbers, not offered when a column mixes currencies | off |
| Duplicates | remove exact repeats | on |
| Missing values | leave, drop the row, fill with median, mean, most common value or custom text | leave |
| Outliers | leave, cap to the limits, blank out, remove the row | leave |
| Scaling | none, min-max to 0–1, z-score | none |

- Never guess an ambiguous date. The user chooses day first, month first or unchanged, once per column. Nothing is preselected, and there is no preview before the choice. Clear dates convert without a question.
- When cleaning, the user can untick a missing-value marker, because a value such as `NA` can be real data.
- Mixed-case names such as `McDonald` stay as they are. `MCDONALD` becomes `Mcdonald`, because the app cannot know better. Missing-value markers such as `NULL` are never treated as names.
- Each fix changes only its own part of a cell. Fixing the date in `25/09/2026 [1]` keeps the footnote mark, unless that fix is on too.
- Cells that cannot be converted keep their value and are counted in the preview.

## Success for a portfolio piece (Proposed)

- A visitor reaches a finished demo report in two clicks from the home page.
- The README explains the design, shows a screenshot and links to the live app.
- Tests cover the ownership rule, the upload token and the cleaning calculations.

## Open questions

These are tracked in [progress-tracker.md](progress-tracker.md#open-questions).
