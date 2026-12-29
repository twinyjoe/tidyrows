import { ColumnDetails } from "@/components/report/column-details";
import { ColumnTable } from "@/components/report/column-table";
import { Problems } from "@/components/report/problems";
import { Score } from "@/components/report/score";
import { plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

/** The whole report for one file, from the score down to single columns. */
export function ReportView({
  fileName,
  note,
  report,
}: {
  fileName: string;
  note?: string;
  report: Report;
}) {
  return (
    <div className="flex flex-col gap-12">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight break-words">
          {fileName}
        </h1>
        <p className="text-muted-foreground mt-1">
          {plural(report.rowCount, "row")},{" "}
          {plural(report.columnCount, "column")}
          {note && `. ${note}`}
        </p>
        {report.encoding === "windows-1252" && (
          <p className="text-muted-foreground mt-1 max-w-prose text-sm">
            This file uses an older kind of text, read as Windows-1252. If
            letters such as é look wrong below, save the file as CSV with UTF-8
            and upload it again.
          </p>
        )}
      </header>
      <Score score={report.score} />
      <Problems report={report} />
      <ColumnTable columns={report.columns} />
      <ColumnDetails columns={report.columns} />
    </div>
  );
}
