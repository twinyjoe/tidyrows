# UI context

The brief sets the tools: Tailwind, shadcn/ui and Recharts. It sets no visual style. Joe chose the general look in [design.md](design.md). Everything else about look and wording here is **Proposed**. If the two files conflict, this one wins.

## Direction

TidyRows should feel like a clear lab report: calm, neutral and easy to scan. The page is black, white and grey. Colour is kept for data and status, so a problem stands out when there is one.

- The user should know within a few seconds how healthy the file is and what to fix first.
- Say what was found, where it is, and what can be done about it.
- Numbers matter more than decoration. No gradients, no illustrations of robots or sparkles.

## Pages

| Route | Who | Purpose |
|---|---|---|
| `/` | Everyone | What it does, with "Try the sample" and "Sign up" |
| `/demo` | Everyone | The report for the built-in sample |
| `/demo/clean` | Everyone | Choose fixes for the sample, preview, download. A reload starts again, because nothing is stored. |
| `/login`, `/signup` | Signed out | Accounts |
| `/reports` | Owner | Report history and the upload button |
| `/reports/[id]` | Owner | Score, problems and column summary |
| `/reports/[id]/clean` | Owner | Choose fixes, preview, download |
| `/s/[token]` | Anyone with the link | Shared read-only report |

## Home page, top to bottom

1. The top bar with "Log in" and "Sign up".
2. A headline, one sentence, and the round buttons "Try the sample" and "Sign up". Next to them, the main results of the sample.
3. Three cards: check, fix, download.
4. A closing line with "Try the sample", and a footer with a link to the code.

- The results of the sample are written into the page, so it opens at once while the engine sleeps. A browser test compares them with `/demo`.
- No invented customers, logos or numbers.

## Report page, top to bottom

1. File name, row and column counts, date, and the actions "Clean this file" and "Share".
2. The score, with the four parts that produced it.
3. Problems, most affected cells first. Each links to its columns.
4. Column table: name, type, missing, distinct, and a small distribution.
5. Column details, opened from the table: statistics, chart and examples.

## Share dialog

- "Share" on the report page opens it. Opening it shares nothing.
- It says what others will see and asks the owner to check the column names first. "Create link" then shows the address with "Copy link" and "Turn off link".
- Turning a link off takes effect at once, without a second question, because a new link can be created at any time.

## Shared page

- The heading is "Shared report", because the file name stays private.
- It shows the score, the problems, a chart and the columns. A link in the problems leads to the column's row in the table.
- The chart "Problems by column" stacks missing, unusual and format problems for the 10 columns with the most. It uses the problem colours in their fixed order, with a legend and a tooltip. The column table has the same numbers.
- It is left out when fewer than two columns have problems.

## Report list

- One row for each file, newest first: name, result, rows, size and upload time in the reader's own time zone. A phone shows the name, result and time.
- The result is the score with its label and icon, or words such as "Checking the file".
- An upload that never finished is left out.
- When the file was deleted after 30 days, its size becomes "File deleted". The report still opens, says so, and offers "Upload it again" in place of "Clean this file".
- Each row has a delete button, and so has the report page. A dialog asks first and says that it cannot be undone. While the stored files cannot be deleted, the row stays and says "Being deleted".

## Clean page

- Options on the left and preview on the right. They stack on small screens. On a wide screen, the button and the preview stay in view while the options scroll.
- The options come in three parts: the whole file, what counts as missing, and the columns. A column opens to show its fixes, and only those that fit its type and what the report found.
- Ticking the date fix asks how to read dates with two readings, with the number of clear dates in each order as a hint. Nothing is preselected. While a question is open, the button leads to it and starts nothing.
- The first button says "Preview the result", later ones "Update preview". A reload brings back the choices of the newest run.
- Changing an option marks the preview as out of date.
- The preview shows the first 100 rows. Changed cells have a tinted background and a small marker, and show the old value on hover, tap or Enter. Row numbers are those of the original file.
- A table shows 20 columns at a time, with buttons for the others, because a file can have 1,000.
- Above the table, show totals for the whole file, such as "312 rows removed" and "1,204 cells changed".
- Below the totals, list what each fix did and what stayed as it was, such as values that cannot be read as a date.
- "Download clean file" is available only when the preview is up to date. The file is named after the original, such as `orders-clean.csv`.
- Keep this line visible: "Your original file stays unchanged."

## Theme

The look follows [design.md](design.md): near-black on near-white, thin borders and almost no shadow. The colours are in `web/src/app/globals.css`, under the names of shadcn/ui's CSS variables. Add components with `npx shadcn@latest add <name>`. The `shadcn` and `tw-animate-css` packages are left out, because no component needs them yet. Do not put raw colours in components. Support light and dark mode, following the system setting.

| Item | Choice |
|---|---|
| Page | `#fafafa` with `#171717` text and `#4d4d4d` for secondary text. Dark: `#0a0a0a`, `#ededed` and `#a1a1a1`. |
| Cards | White with a 1px border and 12px corners, and no shadow. Dark: `#171717`. Tables, charts, options and the upload area sit on one. |
| Floating boxes | Dialogs and tooltips have a soft shadow |
| Font | Geist Sans, with Geist Mono for cell values |
| Headings | Weight 600 with tight letter spacing: 48px on the home page and 36px there on a phone, 32px for a page (`text-title`), 20px for a part of it (`text-heading`) |
| Small labels | Geist Mono in capital letters, 12px, only on the home page (`text-eyebrow`) |
| Numbers in tables | Right-aligned with `tabular-nums` |
| Corners | Round buttons on the home page only. 6px for other buttons and fields, 8px for boxes inside a card, 12px for cards |
| Main button | Near-black in light mode, near-white in dark mode |
| Page width | Up to 1200px. Preview tables scroll inside their own area. |

### Where we differ from design.md

- No gradient, and no accent colours. Colour is for data and status.
- Blue means missing values. So links are underlined and the focus ring is grey. Only links in the top bar have no line.
- Its light greys `#8f8f8f` and `#a1a1a1` are too faint for text on a light page. Text needs a contrast of 4.5.
- The border of a field is darker than that of a card, with a contrast of at least 3, so people can see where to type.
- Error text is `#c50000`, because `#ee0000` is too light on `#fafafa`.
- It has no dark mode. Ours is described above.

### Problem colours

Each problem type keeps its colour everywhere.

| Problem | Token | Light | Dark |
|---|---|---|---|
| Missing | `--issue-missing` | `#257de0` | `#338ced` |
| Duplicates | `--issue-duplicate` | `#f47230` | `#e76624` |
| Outliers | `--issue-outlier` | `#00b894` | `#00a888` |
| Format | `--issue-format` | `#f2a600` | `#d28e05` |

Keep this order when problems appear next to each other in a chart. The order keeps neighbours distinct for colour-blind readers. Orange, aqua and yellow are faint on white, so always add a text label, and never use these colours for text.

### Changed cells

In a preview, `--changed` tints a changed cell and `--changed-mark` colours its marker. Both are violet, because no kind of problem has that colour.

### Score bands

| Score | Label | Icon |
|---|---|---|
| 95–100 | Healthy | check |
| 70–94 | Needs some cleaning | alert |
| 0–69 | Needs a lot of cleaning | cross |

Always show the number, label and icon together. Never rely on colour alone.

## Charts

- Use Recharts through shadcn's chart component.
- Numbers get a histogram. Text gets horizontal bars of the top values. Dates get a count over time.
- The engine makes the groups: up to about 16 round ranges for numbers, and days, weeks, months or groups of years for dates. Text shows the 10 most common values.
- Unusual values are not in the histogram, because one of them would squeeze the rest into one bar. The chart says how many are below and above it.
- A report saved before there were charts says to upload the file again to see them.
- A chart sits in a box with a title and a sentence that says what the bars mean.
- One vertical axis per chart. No pie charts, 3D or dual axes.
- A single-series chart has no legend. Its title says what it shows.
- Every chart has a tooltip and a table with the same values.
- Send grouped data to the browser, never the raw column.
- Bars that count values use one grey, `--chart`, because each colour stands for a kind of problem. Only the chart of a shared report uses the problem colours.
- A chart is drawn only when its column is open and in view, because a file can have hundreds of columns.
- When there would be only one bar, or every text value appears once, a sentence says so instead.
- Extra spaces in a label or an example show as dots, so ` Rome` and `Rome` differ. A note explains the dots.
- The small chart in the column table shows only the shape. Its numbers, tooltip and table are in the column's details.

## States every screen needs

| State | What to show |
|---|---|
| Empty history | One sentence, an upload button and the sample link |
| Uploading | File name, percentage, amount sent and a cancel button |
| Analysing | The current step in words. No invented percentage. |
| Engine asleep | "Waking up the checker. This can take a minute. The page then continues by itself." After 2 minutes, that it still does not answer. |
| Failed | What went wrong, what to do next, and a retry when it can help |
| No problems | "No problems found", with the column summary still visible |
| Shared link turned off | "This report is not available", with a link to the sample. Nothing about the owner, and the same for a link that never existed. |

## Wording

- Use plain words: "missing values", not "nulls". Explain z-score and IQR next to where they appear.
- Buttons name the action: "Upload CSV", "Download clean file".
- Errors are specific: "Row 214 has 9 values, but the header has 8 columns."
- Call outliers "unusual values worth checking", never "errors".

## Accessibility

- Aim for WCAG 2.2 AA.
- Everything works with a keyboard, including the upload area and the table.
- Announce upload and analysis changes with a polite live region.
- Respect reduced motion.
