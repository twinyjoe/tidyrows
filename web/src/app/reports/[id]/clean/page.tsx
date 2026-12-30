import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { LogoutButton } from "@/components/account/logout-button";
import { ChangesSummary } from "@/components/clean/changes-summary";
import { CleanStatus } from "@/components/clean/clean-status";
import { CleanUpload } from "@/components/clean/clean-upload";
import { PreviewTable } from "@/components/clean/preview-table";
import { SiteHeader } from "@/components/site-header";
import { plural } from "@/lib/format";
import { loadCleaning, loadPreview } from "@/server/cleaning";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Clean a file - TidyRows" };

export default async function CleanPage({
  params,
}: PageProps<"/reports/[id]/clean">) {
  const user = await requireUser();
  const id = z.uuid().safeParse((await params).id);
  const cleaning = id.success ? await loadCleaning(user.id, id.data) : null;
  // The same answer for a missing file and for someone else's.
  if (!cleaning) notFound();
  const { dataset, report, newestRun, finishedRun } = cleaning;
  const preview =
    finishedRun &&
    (await loadPreview(user.id, dataset.id, finishedRun.id).catch(
      (error: unknown) => {
        console.error("A preview could not be loaded:", error);
        return "unavailable" as const;
      },
    ));

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader>
        <Link href="/reports" className="underline underline-offset-4">
          Your reports
        </Link>
        <LogoutButton />
      </SiteHeader>
      <main className="flex flex-col gap-10">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight break-words">
            Clean {dataset.originalName}
          </h1>
          <p className="text-muted-foreground mt-1">
            {plural(report.rowCount, "row")},{" "}
            {plural(report.columnCount, "column")}.{" "}
            <Link
              href={`/reports/${dataset.id}`}
              className="text-foreground underline underline-offset-4"
            >
              Back to the report
            </Link>
          </p>
        </header>
        <CleanUpload
          datasetId={dataset.id}
          report={report}
          fileName={dataset.originalName}
          earlierOptions={newestRun?.options}
          // Without a preview, the clean file is no longer there.
          finished={(preview && finishedRun) || undefined}
          status={<CleanStatus {...cleaning} />}
        >
          {preview && finishedRun?.changes && (
            <ChangesSummary changes={finishedRun.changes} report={report} />
          )}
          {preview === "unavailable" && (
            <p>The preview could not be loaded. Load this page again.</p>
          )}
          {preview === null && finishedRun && newestRun?.status === "done" && (
            <p>This clean file is no longer there. Update the preview.</p>
          )}
          {preview && preview !== "unavailable" && finishedRun?.changes && (
            <PreviewTable
              key={finishedRun.id}
              preview={preview}
              report={report}
              rowCount={finishedRun.changes.rowCount}
            />
          )}
        </CleanUpload>
      </main>
    </div>
  );
}
