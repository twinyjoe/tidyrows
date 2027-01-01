import { Clock, LoaderCircle, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { DeleteButton } from "@/components/report/delete-button";
import { scoreBand } from "@/components/report/score";
import { UploadedAt } from "@/components/report/uploaded-at";
import {
  TableBody,
  TableCard,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes, formatCount } from "@/lib/format";
import type { loadReportList } from "@/server/analysis";

type Item = Awaited<ReturnType<typeof loadReportList>>[number];

/** One row for each file. A phone shows only the columns that matter most. */
export function ReportList({ items }: { items: Item[] }) {
  return (
    <TableCard>
      <TableHeader>
        <TableRow>
          <TableHead>File</TableHead>
          <TableHead>Result</TableHead>
          <TableHead className="hidden text-right md:table-cell">
            Rows
          </TableHead>
          <TableHead className="hidden text-right md:table-cell">
            Size
          </TableHead>
          <TableHead className="hidden text-right sm:table-cell">
            Uploaded
          </TableHead>
          <TableHead>
            <span className="sr-only">Delete</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id}>
            <TableHead scope="row" className="h-auto py-3 whitespace-normal">
              {item.status === "deleting" ? (
                <span className="break-all">{item.originalName}</span>
              ) : (
                <Link
                  href={`/reports/${item.id}`}
                  className="break-all underline underline-offset-4"
                >
                  {item.originalName}
                </Link>
              )}
              <span className="text-muted-foreground mt-1 block text-xs font-normal sm:hidden">
                <UploadedAt date={item.createdAt} />
              </span>
            </TableHead>
            <TableCell className="whitespace-normal">
              <Result item={item} />
            </TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">
              {item.report && formatCount(item.report.rowCount)}
            </TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">
              <Size item={item} />
            </TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">
              <UploadedAt date={item.createdAt} />
            </TableCell>
            <TableCell className="text-right">
              {item.status !== "deleting" && (
                <DeleteButton
                  datasetId={item.id}
                  fileName={item.originalName}
                  iconOnly
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </TableCard>
  );
}

function Size({ item }: { item: Item }) {
  switch (item.fileState) {
    case "stored":
      return formatBytes(item.sizeBytes);
    case "deleting":
      return "File being deleted";
    case "deleted":
      return "File deleted";
  }
}

function Result({ item }: { item: Item }) {
  if (item.status === "deleting") {
    return (
      <WithIcon icon={<Trash2 aria-hidden className="size-4 shrink-0" />}>
        Being deleted
      </WithIcon>
    );
  }
  if (item.report) {
    const { score } = item.report;
    if (score === null) return "No score, because the file has no rows";
    const { label, Icon } = scoreBand(score);
    return (
      <WithIcon icon={<Icon aria-hidden className="size-4 shrink-0" />}>
        <span className="font-medium tabular-nums">{score}</span> {label}
      </WithIcon>
    );
  }

  switch (item.status) {
    case "analyzing":
      return (
        <WithIcon
          icon={<LoaderCircle aria-hidden className="size-4 shrink-0" />}
        >
          Checking the file
        </WithIcon>
      );
    case "failed":
      return (
        <WithIcon
          icon={<TriangleAlert aria-hidden className="size-4 shrink-0" />}
        >
          Could not be checked
        </WithIcon>
      );
    default:
      return (
        <WithIcon icon={<Clock aria-hidden className="size-4 shrink-0" />}>
          Not checked yet
        </WithIcon>
      );
  }
}

function WithIcon({
  icon,
  children,
}: {
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="flex items-center gap-2">
      {icon}
      <span>{children}</span>
    </span>
  );
}
