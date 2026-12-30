"use client";

import { useState } from "react";

import { CellValue, ExtraSpacesNote } from "@/components/report/cell-value";
import { columnName } from "@/components/report/column-details";
import { Button } from "@/components/ui/button";
import {
  createPopoverHandle,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { showExtraSpaces } from "@/lib/chart";
import { formatCount, plural } from "@/lib/format";
import type { Preview } from "@/server/engine/cleaning";
import type { Report } from "@/server/engine/report";

/** A file can have 1,000 columns, which is too much for one table. */
const COLUMNS_AT_ONCE = 20;

type Change = { place: string; before: string };

/** The first rows of the clean file. Changed cells open to show the old value. */
export function PreviewTable({
  preview,
  report,
  rowCount,
}: {
  preview: Preview;
  report: Report;
  /** Rows in the whole clean file. */
  rowCount: number;
}) {
  // One box for the whole table, because there can be thousands of changes.
  const [popover] = useState(() => createPopoverHandle<Change>());
  const [start, setStart] = useState(0);
  const { rows } = preview;
  const names = preview.columns.map((name, index) => columnName(name, index));
  const end = Math.min(start + COLUMNS_AT_ONCE, names.length);
  const shown = names.slice(start, end);

  return (
    <section aria-labelledby="preview" className="w-full min-w-0">
      <h2 id="preview" className="text-xl font-semibold">
        Preview
      </h2>
      <p className="text-muted-foreground mt-1 mb-3 text-sm">
        {rows.length < rowCount
          ? `The first ${formatCount(rows.length)} of ${plural(rowCount, "row")}. `
          : `${rowCount === 1 ? "The only row" : `All ${plural(rowCount, "row")}`}. `}
        Changed cells are tinted. Point at one, or select it, to see the old
        value. Row numbers are those of the original file.{" "}
        <ExtraSpacesNote values={rows.flatMap((row) => row.cells)} />
      </p>
      {names.length > COLUMNS_AT_ONCE && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
          <Button
            type="button"
            variant="outline"
            disabled={start === 0}
            onClick={() => setStart(start - COLUMNS_AT_ONCE)}
          >
            Previous columns
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={end === names.length}
            onClick={() => setStart(start + COLUMNS_AT_ONCE)}
          >
            Next columns
          </Button>
          <span role="status">
            Columns {formatCount(start + 1)} to {formatCount(end)} of{" "}
            {formatCount(names.length)}
          </span>
        </div>
      )}
      <div
        role="region"
        aria-label="Rows of the clean file"
        tabIndex={0}
        className="focus-visible:ring-ring/50 max-h-[60vh] overflow-auto rounded-lg border outline-none focus-visible:ring-3"
      >
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                scope="col"
                className="bg-background sticky top-0 left-0 z-20 border-r border-b px-3 py-2 text-right font-medium"
              >
                Row
              </th>
              {shown.map((name, index) => (
                <th
                  key={start + index}
                  scope="col"
                  className={`bg-background sticky top-0 z-10 border-b px-3 py-2 font-medium ${alignment(report, start + index)}`}
                >
                  <div className="max-w-64 break-words">{name}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.row} className="[&:last-child>*]:border-b-0">
                <th
                  scope="row"
                  className="bg-background text-muted-foreground sticky left-0 z-10 border-r border-b px-3 py-1.5 text-right font-normal tabular-nums"
                >
                  {formatCount(row.row)}
                </th>
                {shown.map((name, offset) => {
                  const index = start + offset;
                  const value = row.cells[index] ?? "";
                  const before = row.before[index];
                  return (
                    <td
                      key={index}
                      className={`relative border-b p-0 font-mono ${alignment(report, index)} ${before === undefined ? "" : "bg-changed after:bg-changed-mark after:absolute after:top-0 after:right-0 after:size-1.5"}`}
                    >
                      {before === undefined ? (
                        <div className="max-w-64 px-3 py-1.5 break-words whitespace-pre-wrap">
                          {showExtraSpaces(value)}
                        </div>
                      ) : (
                        <PopoverTrigger
                          handle={popover}
                          openOnHover
                          delay={100}
                          payload={{
                            place: `Row ${formatCount(row.row)}, ${name}`,
                            before,
                          }}
                          className="focus-visible:ring-ring block w-full max-w-64 min-w-14 cursor-help px-3 py-1.5 [text-align:inherit] break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-inset"
                        >
                          {value === "" ? (
                            <span className="text-muted-foreground font-sans">
                              Blank
                            </span>
                          ) : (
                            showExtraSpaces(value)
                          )}
                          <span className="sr-only"> (changed)</span>
                        </PopoverTrigger>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rowCount === 0 && (
        <p className="mt-3">
          No rows are left. The clean file has only the column names.
        </p>
      )}
      <Popover handle={popover}>
        {({ payload }) => (
          <PopoverContent>
            {payload && (
              <>
                <p className="text-muted-foreground break-words">
                  {payload.place}
                </p>
                <p className="mt-1">
                  Before: <CellValue value={payload.before} />
                </p>
                <p className="text-muted-foreground mt-1 empty:hidden">
                  <ExtraSpacesNote values={[payload.before]} />
                </p>
              </>
            )}
          </PopoverContent>
        )}
      </Popover>
    </section>
  );
}

function alignment(report: Report, index: number) {
  return report.columns[index]?.type === "number"
    ? "text-right tabular-nums"
    : "text-left";
}
