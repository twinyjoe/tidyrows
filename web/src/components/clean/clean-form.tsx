"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { cleanFile } from "@/app/reports/actions";
import { Choice } from "@/components/clean/choice";
import {
  ColumnFixes,
  columnProblems,
  questionId,
} from "@/components/clean/column-fixes";
import { DownloadButton } from "@/components/clean/download-button";
import { columnName, typeNames } from "@/components/report/column-details";
import { Button } from "@/components/ui/button";
import {
  isSameAs,
  markersIn,
  noFixes,
  readForm,
  startForm,
  type ColumnForm,
} from "@/lib/clean-form";
import type { CleanOptions } from "@/lib/cleaning";
import { formatCount, plural } from "@/lib/format";
import { useIsReady } from "@/lib/use-is-ready";
import type { Report } from "@/server/engine/report";

/** The fixes to choose, next to how the cleaning goes. */
export function CleanForm({
  datasetId,
  fileName,
  report,
  earlierOptions,
  finished,
  status,
  children,
}: {
  datasetId: string;
  fileName: string;
  report: Report;
  /** The choices of the newest run, so that a reload does not lose them. */
  earlierOptions?: CleanOptions;
  /** The run whose clean file is there to download. */
  finished?: { id: string; options: CleanOptions };
  /** How the cleaning goes. */
  status: ReactNode;
  /** The result of the finished run. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const isReady = useIsReady();
  const [form, setForm] = useState(() => startForm(report, earlierOptions));
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const [showOpenQuestions, setShowOpenQuestions] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  const { options, questions } = readForm(form, report);
  const isUpToDate =
    finished !== undefined && isSameAs(finished.options, form, report);
  const markers = markersIn(report);
  const { format, duplicates } = report.problems;

  const nameOf = (index: number) =>
    columnName(report.columns[index]?.name ?? "", index);

  function changeColumn(index: number, changes: Partial<ColumnForm>) {
    setForm((form) => {
      const column = { ...(form.columns[index] ?? noFixes), ...changes };
      return { ...form, columns: { ...form.columns, [index]: column } };
    });
  }

  function setOpen(index: number, open: boolean) {
    setOpened((opened) => {
      const next = new Set(opened);
      if (open) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function start() {
    setFailed(false);
    const first = questions[0];
    if (first) {
      // The column may be closed, and only a visible field can get the focus.
      flushSync(() => {
        setShowOpenQuestions(true);
        setOpen(first.column, true);
      });
      document.getElementById(questionId(first))?.focus();
      return;
    }
    startTransition(async () => {
      try {
        await cleanFile(datasetId, options);
        router.refresh();
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
      className="grid items-start gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
    >
      {/* Until the page's code has loaded, a choice would be lost. */}
      <fieldset
        disabled={!isReady}
        className="flex min-w-0 flex-col gap-8"
        aria-label="Fixes"
      >
        <section aria-labelledby="whole-file">
          <h2 id="whole-file" className="mb-4 text-xl font-semibold">
            Whole file
          </h2>
          <div className="flex flex-col gap-4">
            <Choice
              type="checkbox"
              label="Remove extra spaces"
              hint={`At the ends of a value, or repeated inside it. ${plural(format.spaces, "cell")} found.`}
              checked={form.spaces}
              onChange={(event) =>
                setForm({ ...form, spaces: event.target.checked })
              }
            />
            <Choice
              type="checkbox"
              label="Remove duplicate rows"
              hint={`Keeps the first one. ${plural(duplicates.rowCount, "row")} found. Other fixes can make more rows the same.`}
              checked={form.duplicates}
              onChange={(event) =>
                setForm({ ...form, duplicates: event.target.checked })
              }
            />
          </div>
        </section>

        {markers.length > 0 && (
          <section aria-labelledby="markers">
            <h2 id="markers" className="mb-1 text-xl font-semibold">
              What counts as missing
            </h2>
            <p className="text-muted-foreground mb-4 text-sm">
              Blank cells always do. Untick a word that is real data in this
              file.
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {markers.map(({ marker, count }) => (
                <Choice
                  key={marker}
                  type="checkbox"
                  label={`${marker} (${formatCount(count)})`}
                  checked={form.markers.includes(marker)}
                  onChange={(event) => {
                    const { checked } = event.target;
                    // Always in the order of the report.
                    const kept = markers
                      .map((item) => item.marker)
                      .filter((name) =>
                        name === marker ? checked : form.markers.includes(name),
                      );
                    setForm({ ...form, markers: kept });
                  }}
                />
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="column-fixes">
          <h2 id="column-fixes" className="mb-1 text-xl font-semibold">
            Columns
          </h2>
          <p className="text-muted-foreground mb-4 text-sm">
            Open a column to choose its fixes. All of them start turned off.
          </p>
          <div className="divide-y rounded-lg border">
            {report.columns.map((column, index) => {
              const isOpen = opened.has(index);
              const chosen = Object.keys(options.columns[index] ?? {}).length;
              const isAsked = questions.some((open) => open.column === index);
              return (
                <details
                  key={index}
                  open={isOpen}
                  onToggle={(event) => setOpen(index, event.currentTarget.open)}
                >
                  <summary className="hover:bg-muted/50 cursor-pointer px-4 py-3 break-words">
                    <span className="font-medium">
                      {columnName(column.name, index)}
                    </span>{" "}
                    <span className="text-muted-foreground text-sm">
                      {[typeNames[column.type], ...columnProblems(column)].join(
                        " · ",
                      )}
                    </span>
                    {(chosen > 0 || isAsked) && (
                      <span className="mt-1 block text-sm">
                        {[
                          chosen > 0 && `${plural(chosen, "fix", "fixes")} on`,
                          isAsked && "question still open",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    )}
                  </summary>
                  {/* A file can have hundreds of columns, so only draw some. */}
                  {isOpen && (
                    <div className="px-4 pt-2 pb-6">
                      <ColumnFixes
                        column={column}
                        index={index}
                        form={form.columns[index] ?? noFixes}
                        onChange={(changes) => changeColumn(index, changes)}
                        showOpenQuestions={showOpenQuestions}
                      />
                    </div>
                  )}
                </details>
              );
            })}
          </div>
        </section>
      </fieldset>

      <div className="flex min-w-0 flex-col items-start gap-4 lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-y-auto lg:-mx-1 lg:px-1 lg:py-6 lg:-mt-6">
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" disabled={!isReady || pending}>
            {earlierOptions ? "Update preview" : "Preview the result"}
          </Button>
          <DownloadButton
            datasetId={datasetId}
            runId={finished?.id}
            fileName={fileName}
            disabled={!isReady || pending || !isUpToDate}
          />
        </div>
        {showOpenQuestions && questions.length > 0 && (
          <p role="alert" className="text-destructive text-sm">
            {questions.length === 1
              ? "One question is still open"
              : `${formatCount(questions.length)} questions are still open`}
            . Look at{" "}
            {[...new Set(questions.map(({ column }) => column))]
              .map((index) => `"${nameOf(index)}"`)
              .join(", ")}
            .
          </p>
        )}
        {failed && (
          <p role="alert" className="text-destructive text-sm">
            That did not work. Wait a moment, then try again.
          </p>
        )}
        <p className="text-muted-foreground text-sm">
          Your original file stays unchanged.
        </p>
        {status}
        {isReady && finished && !isUpToDate && (
          <p role="status" className="rounded-lg border px-4 py-3 text-sm">
            This preview is out of date, because the fixes are different now.
            Update it before you download the file.
          </p>
        )}
        {children}
      </div>
    </form>
  );
}
