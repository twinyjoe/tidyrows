import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";

import { LogoutButton } from "@/components/account/logout-button";
import { ButtonLink } from "@/components/button-link";
import { DeleteButton } from "@/components/report/delete-button";
import { RefreshWhileWaiting } from "@/components/report/refresh-while-waiting";
import { ReportView } from "@/components/report/report-view";
import { RetryButton } from "@/components/report/retry-button";
import { ShareButton } from "@/components/report/share-button";
import { PageFrame } from "@/components/page-frame";
import { HeaderLink } from "@/components/site-header";
import { WakingUp } from "@/components/waking-up";
import { analysisProblem, errorDetailsSchema } from "@/lib/analysis";
import { KEEP_FILES_DAYS } from "@/lib/upload";
import { loadReport } from "@/server/analysis";
import { getShareToken } from "@/server/data/share-links";
import { env } from "@/server/env";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Report - TidyRows" };

export default async function ReportPage({
  params,
}: PageProps<"/reports/[id]">) {
  const user = await requireUser();
  const id = z.uuid().safeParse((await params).id);
  const loaded = id.success ? await loadReport(user.id, id.data) : null;
  // The same answer for a missing report and for someone else's.
  if (!loaded) notFound();
  const shareToken =
    loaded.report && (await getShareToken(user.id, loaded.dataset.id));

  return (
    <PageFrame
      links={
        <>
          <HeaderLink href="/reports">Your reports</HeaderLink>
          <LogoutButton />
        </>
      }
    >
      <Content
        {...loaded}
        shareAddress={
          shareToken && new URL(`/s/${shareToken}`, env.BETTER_AUTH_URL).href
        }
      />
    </PageFrame>
  );
}

function Content({
  dataset,
  report,
  engineAnswers,
  shareAddress,
}: NonNullable<Awaited<ReturnType<typeof loadReport>>> & {
  shareAddress: string | null;
}) {
  const fileName = dataset.originalName;
  const deleteButton = (
    <DeleteButton datasetId={dataset.id} fileName={fileName} />
  );
  if (report) {
    const isStored = dataset.fileState === "stored";
    return (
      <ReportView
        fileName={fileName}
        uploadedAt={dataset.createdAt}
        fileNote={
          isStored
            ? `The file is deleted ${KEEP_FILES_DAYS} days after the upload. This report stays.`
            : `The file is no longer here, because files are deleted ${KEEP_FILES_DAYS} days after the upload. To clean it, upload it again.`
        }
        report={report}
        actions={
          <>
            {isStored ? (
              <ButtonLink href={`/reports/${dataset.id}/clean`}>
                Clean this file
              </ButtonLink>
            ) : (
              <ButtonLink href="/reports">Upload it again</ButtonLink>
            )}
            <ShareButton datasetId={dataset.id} address={shareAddress} />
            {deleteButton}
          </>
        }
      />
    );
  }

  if (dataset.status === "analyzing") {
    return (
      <Message title={fileName}>
        <p role="status">
          {engineAnswers ? (
            "Checking the file for problems. The report appears here when it is ready."
          ) : (
            <WakingUp />
          )}
        </p>
        <RefreshWhileWaiting />
      </Message>
    );
  }

  if (dataset.status === "awaiting_upload") {
    return (
      <Message title={fileName}>
        <p>This file did not arrive completely. Upload it again.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/reports">Upload a file</ButtonLink>
          {deleteButton}
        </div>
      </Message>
    );
  }

  // "uploaded" means that the check could not even start.
  const { text, canRetry } = analysisProblem(
    dataset.errorCode,
    errorDetailsSchema.safeParse(dataset.errorDetails).data,
  );
  return (
    <Message title={fileName}>
      <p>{text}</p>
      <div className="flex flex-wrap gap-3">
        {canRetry ? (
          <RetryButton datasetId={dataset.id} />
        ) : (
          <ButtonLink href="/reports">Upload another file</ButtonLink>
        )}
        {deleteButton}
      </div>
    </Message>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <h1 className="text-title break-all">{title}</h1>
      {children}
    </div>
  );
}
