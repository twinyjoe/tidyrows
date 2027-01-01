import type { Metadata } from "next";

import { ButtonLink } from "@/components/button-link";
import { ReportView } from "@/components/report/report-view";
import { PageFrame } from "@/components/page-frame";
import { SampleUnavailable } from "@/components/report/sample-unavailable";
import { getSampleReport } from "@/server/engine/report";

export const metadata: Metadata = { title: "Sample report - TidyRows" };

// Without this, a build would need the engine and save its answer forever.
export const dynamic = "force-dynamic";

export default async function DemoPage() {
  const report = await getSampleReport().catch((error: unknown) => {
    console.error("The sample report failed:", error);
    return null;
  });

  return (
    <PageFrame
      links={
        <ButtonLink href="/signup" size="default">
          Sign up
        </ButtonLink>
      }
    >
      {report ? (
        <ReportView
          fileName="orders.csv"
          note="A built-in sample of made-up coffee shop orders."
          report={report}
          actions={<ButtonLink href="/demo/clean">Clean this file</ButtonLink>}
        />
      ) : (
        <SampleUnavailable retry="/demo" />
      )}
    </PageFrame>
  );
}
