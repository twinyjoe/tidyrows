import type { Metadata } from "next";

import { ButtonLink } from "@/components/button-link";
import { LogoutButton } from "@/components/account/logout-button";
import { SiteHeader } from "@/components/site-header";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your reports - TidyRows" };

export default async function ReportsPage() {
  const user = await requireUser();

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader>
        <span className="text-muted-foreground truncate">{user.email}</span>
        <LogoutButton />
      </SiteHeader>
      <main className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Your reports</h1>
        <p>You have no reports yet. Uploading a file comes soon.</p>
        <ButtonLink href="/demo" variant="outline">
          See the sample report
        </ButtonLink>
      </main>
    </div>
  );
}
