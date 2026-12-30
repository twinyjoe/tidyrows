import type { Metadata } from "next";
import Link from "next/link";

import { CleanSample } from "@/components/clean/clean-sample";
import { SampleUnavailable } from "@/components/report/sample-unavailable";
import { SiteHeader } from "@/components/site-header";
import { plural } from "@/lib/format";
import { getSampleReport } from "@/server/engine/report";

export const metadata: Metadata = { title: "Clean the sample - TidyRows" };

// Without this, a build would need the engine and save its answer forever.
export const dynamic = "force-dynamic";

export default async function CleanSamplePage() {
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
      <main className="flex flex-col gap-10">
        {report ? (
          <>
            <header>
              <h1 className="text-3xl font-semibold tracking-tight">
                Clean orders.csv
              </h1>
              <p className="text-muted-foreground mt-1">
                {plural(report.rowCount, "row")},{" "}
                {plural(report.columnCount, "column")}. A built-in sample of
                made-up coffee shop orders.{" "}
                <Link
                  href="/demo"
                  className="text-foreground underline underline-offset-4"
                >
                  Back to the report
                </Link>
              </p>
            </header>
            <CleanSample fileName="orders.csv" report={report} />
          </>
        ) : (
          <SampleUnavailable retry="/demo/clean" />
        )}
      </main>
    </div>
  );
}
