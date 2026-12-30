import {
  columnId,
  columnName,
  typeNames,
} from "@/components/report/column-name";
import { ProblemChart } from "@/components/report/problem-chart";
import { Problems } from "@/components/report/problems";
import { Score } from "@/components/report/score";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount, plural } from "@/lib/format";
import type { SharedReport } from "@/lib/shared-report";

/** What someone with a share link sees: how healthy a file is, but no values. */
export function SharedReportView({ report }: { report: SharedReport }) {
  return (
    <div className="flex flex-col gap-12">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Shared report</h1>
        <p className="text-muted-foreground mt-1 max-w-prose">
          {plural(report.rowCount, "row")},{" "}
          {plural(report.columnCount, "column")}. The owner shared how healthy
          this CSV file is. Its name and its values stay private.
        </p>
      </header>
      <Score score={report.score} />
      <Problems report={report} />
      <ProblemChart columns={report.columns} />
      <section aria-labelledby="columns">
        <h2 id="columns" className="mb-2 text-xl font-semibold">
          Columns
        </h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Missing</TableHead>
              <TableHead className="text-right">Unusual</TableHead>
              <TableHead className="text-right">Format problems</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.columns.map((column, index) => (
              <TableRow
                key={index}
                id={columnId(index)}
                className="target:bg-muted"
              >
                <TableHead scope="row">
                  {columnName(column.name, index)}
                </TableHead>
                <TableCell>{typeNames[column.type]}</TableCell>
                {[
                  column.missingCount,
                  column.outlierCount,
                  column.formatCount,
                ].map((count, position) => (
                  <TableCell key={position} className="text-right tabular-nums">
                    {formatCount(count)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
