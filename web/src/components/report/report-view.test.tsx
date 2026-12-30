import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { ReportView } from "@/components/report/report-view";
import { reportSchema, type Report } from "@/server/engine/report";

import contract from "../../../../contracts/report.json";

const report = reportSchema.parse(contract);

/** The visible text, with one space between elements. */
function render(changes: Partial<Report> = {}) {
  const html = renderToStaticMarkup(
    <ReportView fileName="orders.csv" report={{ ...report, ...changes }} />,
  );
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  return { html, text };
}

function withScore(value: number | null) {
  return render({ score: { ...report.score, value } }).text;
}

test("shows the size, the score and its parts", () => {
  const { text } = render();
  expect(text).toContain("8 rows, 6 columns");
  expect(text).toContain("85 out of 100");
  expect(text).toContain("Needs some cleaning");
  expect(text).toContain("81.2% 40%");
});

test("names each score band at its limits", () => {
  expect(withScore(95)).toContain("Healthy");
  expect(withScore(94)).toContain("Needs some cleaning");
  expect(withScore(70)).toContain("Needs some cleaning");
  expect(withScore(69)).toContain("Needs a lot of cleaning");
});

test("lists the most affected cells first", () => {
  const { html } = render();
  const titles = [...html.matchAll(/<h3 class="flex.*?<\/span>([^<]+)/g)];
  expect(titles.map((match) => match[1])).toEqual([
    "Missing values",
    "Duplicate rows",
    "Format problems",
    "Unusual values worth checking",
  ]);
});

test("links every column to details that exist", () => {
  const { html } = render();
  const ids = [...html.matchAll(/id="(column-\d+)"/g)].map((match) => match[1]);
  const links = [...html.matchAll(/href="#(column-\d+)"/g)];

  expect(ids).toHaveLength(6);
  expect(new Set(links.map((match) => match[1]))).toEqual(new Set(ids));
});

test("explains format counts that add up to more than the total", () => {
  const { problems } = report;
  const format = { ...problems.format, spaces: problems.format.spaces + 1 };
  const note = "Some cells have more than one of these.";

  expect(render().text).not.toContain(note);
  expect(render({ problems: { ...problems, format } }).text).toContain(note);
});

test("says so when there are no problems", () => {
  const { text } = render({
    problems: {
      missing: { cellCount: 0, markers: [] },
      duplicates: { rowCount: 0, rows: [] },
      outliers: { cellCount: 0, skippedColumns: [] },
      format: {
        cellCount: 0,
        spaces: 0,
        wrongType: 0,
        mixedDates: 0,
        mixedNumbers: 0,
        footnotes: 0,
      },
    },
  });
  expect(text).toContain("No problems found.");
  expect(text).toContain("Distinct values");
});

test("explains a missing score and parts with nothing to check", () => {
  const parts = report.score.parts.map((part) => ({ ...part, ratio: null }));
  const { text } = render({ score: { version: 1, value: null, parts } });
  expect(text).toContain("No score, because the file has no rows");
  expect(text).toContain("Nothing to check None");
});

test("shows cell values as text, never as HTML", () => {
  const [column, ...others] = report.columns;
  const { html } = render({
    columns: [{ ...column!, name: "<script>alert(1)</script>" }, ...others],
  });
  expect(html).not.toContain("<script>");
});

test("gives a column without a name something to show", () => {
  const columns = report.columns.map((column) => ({ ...column, name: "" }));
  const { html, text } = render({ columns });
  expect(text).toContain("Column 1 (no name)");
  expect(html).not.toMatch(/<a [^>]*><\/a>/);
});

test("warns only about the encoding that is a guess", () => {
  expect(render().text).not.toContain("Windows-1252");
  expect(render({ encoding: "utf-16" }).text).not.toContain("Windows-1252");
  expect(render({ encoding: "windows-1252" }).text).toContain("Windows-1252");
});

test("names only the kinds of format problem that were found", () => {
  const { text } = render();
  expect(text).toContain(
    "Found extra spaces (2), dates in another format (2), numbers in another format (1).",
  );
  expect(text).not.toContain("footnote");
  expect(text).toContain("Another number format");
});

test("shows extra spaces in examples as dots, and says so", () => {
  // Only this column, because the chart of another one can have dots too.
  const taxRate = report.columns[3]!;
  const withExample = (value: string) =>
    render({
      columns: [
        { ...taxRate, examples: [{ problem: "spaces", row: 2, value }] },
      ],
    }).text;
  const note = "A dot (·) stands for an extra space.";
  expect(withExample(" john  doe ")).toContain("·john··doe·");
  expect(withExample(" john  doe ")).toContain(note);
  expect(withExample("john doe")).toContain("john doe");
  expect(withExample("john doe")).not.toContain(note);
});

test("shows the currency of a column", () => {
  const columns = report.columns.map((column) =>
    column.type === "number"
      ? { ...column, statistics: { ...column.statistics, currency: "$" } }
      : column,
  );
  expect(render().text).toContain("Highest 900");
  expect(render({ columns }).text).toContain("Highest $900");
});

test("a report saved by an older version still opens", () => {
  const { spaces, wrongType, mixedDates, cellCount } = contract.problems.format;
  const old = reportSchema.parse({
    ...contract,
    encoding: undefined,
    problems: {
      ...contract.problems,
      format: { spaces, wrongType, mixedDates, cellCount },
    },
    columns: contract.columns.map((column) => ({
      ...column,
      statistics: column.statistics && {
        ...column.statistics,
        currency: undefined,
        currencies: undefined,
        histogram: undefined,
        timeline: undefined,
        dayFirstCount: undefined,
        monthFirstCount: undefined,
      },
    })),
  });
  expect(old.encoding).toBe("utf-8");
  expect(old.problems.format).toMatchObject({ mixedNumbers: 0, footnotes: 0 });
  expect(old.columns[1]?.statistics).toMatchObject({
    timeline: null,
    dayFirstCount: null,
    monthFirstCount: null,
  });
  expect(old.columns[2]?.statistics).toMatchObject({
    histogram: null,
    currencies: null,
  });
  const { text } = render(old);
  expect(text).toContain("85 out of 100");
  expect(text.match(/Upload the file again to see them/g)).toHaveLength(3);
});

test("says when a column mixes two ways to write a date", () => {
  const withOrders = (dayFirstCount: number, monthFirstCount: number) =>
    render({
      columns: report.columns.map((column) =>
        column.type === "date"
          ? {
              ...column,
              statistics: {
                ...column.statistics,
                dayFirstCount,
                monthFirstCount,
              },
            }
          : column,
      ),
    }).text;

  expect(withOrders(3, 1)).toContain("3 dates with the day first");
  expect(withOrders(3, 1)).toContain("and 1 with the month first");
  expect(withOrders(3, 0)).not.toContain("mixes two ways");
  expect(withOrders(0, 1)).not.toContain("mixes two ways");
});

test("every chart has a table with the same numbers", () => {
  const { text } = render();
  expect(text).toContain("Cells per day");
  expect(text).toContain("Sep 7, 2026 2");
  expect(text).toContain("1 date with two readings is not in the chart.");
  expect(text).toContain("Riverside 4");

  // Unusual values have no bar, but they are never left out silently.
  expect(text).toContain("Unusual values are not in the chart: 1 above 14.");
  expect(text).toContain("10 1 11 1 12 3 13 1 Unusual, above 14 1");
});

test("says so when a chart would have only one bar", () => {
  expect(render().text).toContain("Every number here is 20.");

  const columns = report.columns.map((column) =>
    column.type === "text"
      ? { ...column, statistics: { topValues: [{ value: "a", count: 1 }] } }
      : column,
  );
  expect(render({ columns }).text).toContain("Every value appears only once");
});

test("shows when an uploaded file arrived", () => {
  const html = renderToStaticMarkup(
    <ReportView
      fileName="orders.csv"
      uploadedAt={new Date("2026-12-29T15:04:00Z")}
      report={report}
    />,
  );
  expect(html).toContain("Dec 29, 2026, 15:04");
  expect(render().html).not.toContain("<time");
});
