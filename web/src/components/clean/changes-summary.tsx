import { columnName } from "@/components/report/column-details";
import { describeChanges } from "@/lib/changes";
import { formatCount } from "@/lib/format";
import type { Changes } from "@/server/engine/cleaning";
import type { Report } from "@/server/engine/report";

/** What changed in the whole file, not only in the rows of the preview. */
export function ChangesSummary({
  changes,
  report,
}: {
  changes: Changes;
  report: Report;
}) {
  const names = report.columns.map(({ name }, index) =>
    columnName(name, index),
  );
  const { summary, fixes, notes } = describeChanges(changes, report, names);
  return (
    <section aria-labelledby="changes" className="w-full">
      <h2 id="changes" className="text-xl font-semibold">
        What changed in the whole file
      </h2>
      <p className="mt-2">{summary}</p>
      {fixes.length > 0 && (
        <dl className="mt-3 grid gap-x-8 text-sm sm:grid-cols-2">
          {fixes.map(([name, count]) => (
            <div
              key={name}
              className="flex justify-between gap-4 border-b py-1.5"
            >
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="tabular-nums">{formatCount(count)}</dd>
            </div>
          ))}
        </dl>
      )}
      {notes.length > 0 && (
        <ul className="text-muted-foreground mt-3 flex list-disc flex-col gap-1 pl-5 text-sm">
          {notes.map((note) => (
            <li key={note} className="break-words">
              {note}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
