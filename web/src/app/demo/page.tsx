import type { Metadata } from "next";
import Link from "next/link";

import { ButtonLink } from "@/components/button-link";
import { ReportView } from "@/components/report/report-view";
import { SiteHeader } from "@/components/site-header";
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
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader>
        <Link href="/signup" className="underline underline-offset-4">
          Sign up
        </Link>
      </SiteHeader>
      <main>
        {report ? (
          <ReportView
            fileName="orders.csv"
            note="A built-in sample of made-up coffee shop orders."
            report={report}
            actions={
              <ButtonLink href="/demo/clean">Clean this file</ButtonLink>
            }
          />
        ) : (
          <SampleUnavailable retry="/demo" />
        )}
      </main>
    </div>
  );
}
