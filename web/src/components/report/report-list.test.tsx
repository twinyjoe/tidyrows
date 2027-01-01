import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { ReportList } from "@/components/report/report-list";

type Item = ComponentProps<typeof ReportList>["items"][number];

const ready: Item = {
  id: "3f0c2a52-7f0e-4c1b-9a53-0d1f6f0a8b11",
  originalName: "orders.csv",
  sizeBytes: 1536,
  status: "ready",
  fileState: "stored",
  createdAt: new Date("2026-12-29T15:04:00Z"),
  report: { score: 85, rowCount: 1200 },
};

/** The visible text, with one space between elements. */
function render(changes: Partial<Item> = {}) {
  const html = renderToStaticMarkup(
    <ReportList items={[{ ...ready, ...changes }]} />,
  );
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  return { html, text };
}

test("shows each file with its result and a link to its report", () => {
  const { html, text } = render();
  expect(html).toContain(`href="/reports/${ready.id}"`);
  expect(text).toContain("orders.csv");
  expect(text).toContain("85 Needs some cleaning");
  expect(text).toContain("1,200 1.5 KB Dec 29, 2026, 15:04");
});

test("says so when a file has no score or no report", () => {
  const status = (value: Item["status"]) =>
    render({ status: value, report: null }).text;

  expect(render({ report: { score: null, rowCount: 0 } }).text).toContain(
    "No score",
  );
  expect(status("analyzing")).toContain("Checking the file");
  expect(status("failed")).toContain("Could not be checked");
  expect(status("uploaded")).toContain("Not checked yet");
});

test("says when the file behind a report is gone, and still links to it", () => {
  const { html, text } = render({ fileState: "deleted" });
  expect(text).toContain("85 Needs some cleaning 1,200 File deleted");
  expect(html).toContain(`href="/reports/${ready.id}"`);
  expect(render({ fileState: "deleting" }).text).toContain(
    "File being deleted",
  );
});

test("a file that is being deleted cannot be opened or deleted again", () => {
  const { html, text } = render({ status: "deleting" });
  expect(text).toContain("Being deleted");
  expect(html).not.toContain("href=");
  expect(html).not.toContain("Delete orders.csv");
  expect(render().html).toContain("Delete orders.csv");
});

test("shows a file name as text, never as HTML", () => {
  const { html } = render({ originalName: "<script>alert(1)</script>.csv" });
  expect(html).not.toContain("<script>");
});
