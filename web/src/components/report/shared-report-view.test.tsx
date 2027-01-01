import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { SharedReportView } from "@/components/report/shared-report-view";
import { toSharedReport, type SharedReport } from "@/lib/shared-report";
import { reportSchema } from "@/server/engine/report";

import contract from "../../../../contracts/report.json";

const report = toSharedReport(reportSchema.parse(contract));

function render(changes: Partial<SharedReport> = {}) {
  const html = renderToStaticMarkup(
    <SharedReportView report={{ ...report, ...changes }} />,
  );
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  return { html, text };
}

test("shows the score, the problem counts and the column names", () => {
  const { text } = render();
  expect(text).toContain("8 rows, 6 columns");
  expect(text).toContain("85 out of 100");
  expect(text).toContain("Missing values 9 cells");
  expect(text).toContain("Duplicate rows 1 row");
  expect(text).toContain("The same as an earlier row in every column.");
  expect(text).toContain("dates in another format (2)");
  expect(text).toContain("ordered_on Date 0 0 2");
});

test("links every column with a problem to its row in the table", () => {
  const { html } = render();
  const links = [...html.matchAll(/href="#(column-\d+)"/g)];
  expect(links.length).toBeGreaterThan(0);
  const rows = [...html.matchAll(/<tr [^>]*id="(column-\d+)"/g)];
  const ids = rows.map((match) => match[1]);
  for (const [, id] of links) expect(ids).toContain(id);
});

test("draws no chart when fewer than two columns have problems", () => {
  const title = "Problems by column";
  expect(render().text).toContain(title);
  const columns = report.columns.map((column, index) => ({
    ...column,
    missingCount: index === 0 ? 3 : 0,
    outlierCount: 0,
    formatCount: 0,
  }));
  expect(render({ columns }).text).not.toContain(title);
});

test("says when the chart leaves columns out", () => {
  const note = "The 10 columns with the most problems.";
  const many = (length: number) =>
    render({
      columns: Array.from({ length }, (_, index) => ({
        ...report.columns[0]!,
        missingCount: index + 1,
      })),
    }).text;
  expect(many(10)).not.toContain(note);
  expect(many(11)).toContain(note);
});
