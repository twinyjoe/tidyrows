import type { Metadata } from "next";

import { ButtonLink } from "@/components/button-link";
import { LogoutButton } from "@/components/account/logout-button";
import { LIST_HEADING_ID } from "@/components/report/delete-button";
import { RefreshWhileWaiting } from "@/components/report/refresh-while-waiting";
import { ReportList } from "@/components/report/report-list";
import { SiteHeader } from "@/components/site-header";
import { UploadArea } from "@/components/upload/upload-area";
import { loadReportList } from "@/server/analysis";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your reports - TidyRows" };

export default async function ReportsPage() {
  const user = await requireUser();
  const items = await loadReportList(user.id);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader>
        <span className="text-muted-foreground truncate">{user.email}</span>
        <LogoutButton />
      </SiteHeader>
      <main className="flex flex-col items-start gap-4">
        <h1
          id={LIST_HEADING_ID}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight outline-none"
        >
          Your reports
        </h1>
        {items.length === 0 && (
          <p>
            You have no reports yet. Upload a file to see what is wrong with it,
            or look at the sample.
          </p>
        )}
        <UploadArea />
        {items.length === 0 ? (
          <ButtonLink href="/demo" variant="outline">
            See the sample report
          </ButtonLink>
        ) : (
          <ReportList items={items} />
        )}
        {items.some(({ status }) => status === "analyzing") && (
          <RefreshWhileWaiting />
        )}
      </main>
    </div>
  );
}
