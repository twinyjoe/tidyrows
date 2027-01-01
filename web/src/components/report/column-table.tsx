import {
  columnId,
  columnName,
  typeNames,
} from "@/components/report/column-name";
import { SmallChart } from "@/components/report/small-chart";
import {
  TableBody,
  TableCard,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount } from "@/lib/format";
import type { Report } from "@/server/engine/report";

export function ColumnTable({ columns }: { columns: Report["columns"] }) {
  return (
    <section aria-labelledby="columns">
      <h2 id="columns" className="text-heading mb-4">
        Columns
      </h2>
      <TableCard>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Missing</TableHead>
            <TableHead className="text-right">Distinct values</TableHead>
            <TableHead className="text-right">Unusual</TableHead>
            <TableHead className="text-right">Format problems</TableHead>
            <TableHead>Distribution</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {columns.map((column, index) => (
            <TableRow key={index}>
              <TableHead scope="row">
                <a
                  href={`#${columnId(index)}`}
                  className="underline underline-offset-4"
                >
                  {columnName(column.name, index)}
                </a>
              </TableHead>
              <TableCell>{typeNames[column.type]}</TableCell>
              {[
                column.missingCount,
                column.distinctCount,
                column.outlierCount,
                column.formatCount,
              ].map((count, position) => (
                <TableCell key={position} className="text-right tabular-nums">
                  {formatCount(count)}
                </TableCell>
              ))}
              <TableCell>
                <SmallChart column={column} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableCard>
    </section>
  );
}
