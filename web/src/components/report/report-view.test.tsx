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
  expect(withScore(90)).toContain("Healthy");
  expect(withScore(89)).toContain("Needs some cleaning");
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
  const note = "Some cells have two of these.";

  expect(render().text).not.toContain(note);
  expect(render({ problems: { ...problems, format } }).text).toContain(note);
});

test("says so when there are no problems", () => {
  const { text } = render({
    problems: {
      missing: { cellCount: 0, markers: [] },
      duplicates: { rowCount: 0, rows: [] },
      outliers: { cellCount: 0, skippedColumns: [] },
      format: { cellCount: 0, spaces: 0, wrongType: 0, mixedDates: 0 },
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

test("a report saved before encodings were noted still opens", () => {
  const old = { ...contract, encoding: undefined };
  expect(reportSchema.parse(old).encoding).toBe("utf-8");
});
