import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SharedReportView } from "@/components/report/shared-report-view";
import { PageFrame } from "@/components/page-frame";
import { HeaderLink } from "@/components/site-header";
import { getSharedReport } from "@/server/data/share-links";

export const metadata: Metadata = {
  title: "Shared report - TidyRows",
  robots: { index: false, follow: false },
};

// A link that was turned off must stop working at once, so nothing is kept.
export const dynamic = "force-dynamic";

export default async function SharedReportPage({
  params,
}: PageProps<"/s/[token]">) {
  const report = await getSharedReport((await params).token);
  // The same answer for a link that was turned off and one that never existed.
  if (!report) notFound();

  return (
    <PageFrame links={<HeaderLink href="/demo">Try the sample</HeaderLink>}>
      <SharedReportView report={report} />
    </PageFrame>
  );
}
