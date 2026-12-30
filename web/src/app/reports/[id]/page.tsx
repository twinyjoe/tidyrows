import type { Metadata } from "next";
import Link from "next/link";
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
import { SiteHeader } from "@/components/site-header";
import { analysisProblem, errorDetailsSchema } from "@/lib/analysis";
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
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader>
        <Link href="/reports" className="underline underline-offset-4">
          Your reports
        </Link>
        <LogoutButton />
      </SiteHeader>
      <main>
        <Content
          {...loaded}
          shareAddress={
            shareToken && new URL(`/s/${shareToken}`, env.BETTER_AUTH_URL).href
          }
        />
      </main>
    </div>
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
    return (
      <ReportView
        fileName={fileName}
        uploadedAt={dataset.createdAt}
        report={report}
        actions={
          <>
            <ButtonLink href={`/reports/${dataset.id}/clean`}>
              Clean this file
            </ButtonLink>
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
          {engineAnswers
            ? "Checking the file for problems. The report appears here when it is ready."
            : "The part of TidyRows that checks files does not answer. This page keeps trying."}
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
      <h1 className="text-3xl font-semibold tracking-tight break-all">
        {title}
      </h1>
      {children}
    </div>
  );
}
