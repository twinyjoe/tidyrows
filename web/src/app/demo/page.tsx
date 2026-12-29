import type { Metadata } from "next";
import Link from "next/link";

import { ButtonLink } from "@/components/button-link";
import { ReportView } from "@/components/report/report-view";
import { SiteHeader } from "@/components/site-header";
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
          />
        ) : (
          <Unavailable />
        )}
      </main>
    </div>
  );
}

function Unavailable() {
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">
        The sample report is not available
      </h1>
      <p>
        The part of TidyRows that checks files did not answer. Wait a moment,
        then try again.
      </p>
      <ButtonLink href="/demo" prefetch={false}>
        Try again
      </ButtonLink>
    </div>
  );
}
