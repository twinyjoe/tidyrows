import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

import { CleanForm } from "@/components/clean/clean-form";
import { CleanStatus } from "@/components/clean/clean-status";
import { ColumnFixes } from "@/components/clean/column-fixes";
import { noFixes, type ColumnForm } from "@/lib/clean-form";
import { cleanOptionsSchema } from "@/lib/cleaning";
import { reportSchema } from "@/server/engine/report";

import options from "../../../../contracts/clean-options.json";
import states from "../../../../contracts/clean-run.json";
import contract from "../../../../contracts/report.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/app/reports/actions", () => ({ cleanFile: vi.fn() }));

const report = reportSchema.parse(contract);

function textOf(element: React.ReactElement) {
  const html = renderToStaticMarkup(element);
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  return { html, text };
}

test("lists the fixes for the whole file and what each column has", () => {
  const { html, text } = textOf(
    <CleanForm datasetId="a" report={report}>
      Status
    </CleanForm>,
  );
  expect(text).toContain("Remove extra spaces");
  expect(text).toContain("2 cells found.");
  expect(text).toContain("N/A (1)");
  expect(text).toContain("ordered_on Date · 2 format problems");
  expect(text).toContain("amount Number · 1 unusual · 1 format problem");
  expect(text).toContain("Your original file stays unchanged.");
  // Only what applies to the whole file starts turned on.
  expect(html.match(/checked=""/g)).toHaveLength(3);
  expect(text).toContain("Preview the result");
});

test("shows the choices of the newest run after a reload", () => {
  const { text } = textOf(
    <CleanForm
      datasetId="a"
      report={report}
      earlierOptions={cleanOptionsSchema.parse(options)}
    >
      Status
    </CleanForm>,
  );
  expect(text).toContain(
    "amount Number · 1 unusual · 1 format problem 3 fixes on",
  );
  expect(text).toContain("Update preview");
});

function dateFixes(form: Partial<ColumnForm>, showOpenQuestions = false) {
  return textOf(
    <ColumnFixes
      column={report.columns[1]!}
      index={1}
      form={{ ...noFixes, ...form }}
      onChange={() => {}}
      showOpenQuestions={showOpenQuestions}
    />,
  );
}

test("asks about unclear dates with a hint and without an answer", () => {
  const question = "How should a date such as 03/04/2026 be read?";
  expect(dateFixes({}).text).not.toContain(question);

  const { html, text } = dateFixes({ dates: true });
  expect(text).toContain(question);
  expect(text).toContain("1 date here has two readings.");
  expect(text).toContain("1 with the day first, such as 25/09/2026, and 0");
  // The fix itself is ticked, but none of the three answers.
  expect(html.match(/type="radio"/g)).toHaveLength(3);
  expect(html.match(/checked=""/g)).toHaveLength(1);
  expect(text).not.toContain("Choose how to read these dates.");

  const open = dateFixes({ dates: true }, true);
  expect(open.text).toContain("Choose how to read these dates.");
});

type Run = ComponentProps<typeof CleanStatus>["newestRun"];

function status(run: object | null, others = {}) {
  const props = {
    report,
    newestRun: run as Run,
    finishedRun: null,
    engineAnswers: true,
    ...others,
  };
  // It asks for news with the router, which only runs in a browser.
  return textOf(<CleanStatus {...props} />).text;
}

test("says how the cleaning goes", () => {
  expect(status(null)).toContain("Choose the fixes");
  expect(status({ status: "running" })).toContain("Cleaning a copy");
  expect(status({ status: "running" }, { engineAnswers: false })).toContain(
    "does not answer",
  );
  const done = { status: "done", changes: states.done.changes };
  expect(status(done)).toContain(
    "It has 7 rows, with 12 cells changed and 1 row removed.",
  );
});

test("explains a failure and what is still there", () => {
  const failed = {
    status: "failed",
    errorCode: "MIXED_CURRENCIES",
    errorDetails: { column: 3 },
  };
  expect(status(failed)).toContain("&quot;amount&quot; has more than one");
  expect(status(failed)).not.toContain("still here");
  expect(status(failed, { finishedRun: {} })).toContain(
    "The clean file from your earlier choices is still here.",
  );
  expect(status({ status: "failed", errorCode: "NEW" })).toContain(
    "went wrong on our side",
  );
});
