import type { ReactNode } from "react";

import { ColumnDetails } from "@/components/report/column-details";
import { ColumnTable } from "@/components/report/column-table";
import { Problems } from "@/components/report/problems";
import { Score } from "@/components/report/score";
import { UploadedAt } from "@/components/report/uploaded-at";
import { plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

/** The whole report for one file, from the score down to single columns. */
export function ReportView({
  fileName,
  note,
  uploadedAt,
  fileNote,
  report,
  actions,
}: {
  fileName: string;
  note?: string;
  uploadedAt?: Date;
  /** How long the uploaded file is kept, or that it is gone. */
  fileNote?: string;
  report: Report;
  /** What the owner can do with this report. */
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-12">
      <header>
        <h1 className="text-title break-words">{fileName}</h1>
        <p className="text-muted-foreground mt-1">
          {plural(report.rowCount, "row")},{" "}
          {plural(report.columnCount, "column")}
          {note && `. ${note}`}
          {uploadedAt && (
            <>
              . Uploaded <UploadedAt date={uploadedAt} />
            </>
          )}
        </p>
        {fileNote && (
          <p className="text-muted-foreground mt-1 max-w-prose text-sm">
            {fileNote}
          </p>
        )}
        {report.encoding === "windows-1252" && (
          <p className="text-muted-foreground mt-1 max-w-prose text-sm">
            This file uses an older kind of text, read as Windows-1252. If
            letters such as é look wrong below, save the file as CSV with UTF-8
            and upload it again.
          </p>
        )}
        {actions && <div className="mt-4 flex flex-wrap gap-3">{actions}</div>}
      </header>
      <Score score={report.score} />
      <Problems report={report} />
      <ColumnTable columns={report.columns} />
      <ColumnDetails columns={report.columns} />
    </div>
  );
}
