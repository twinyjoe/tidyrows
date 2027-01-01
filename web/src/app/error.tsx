"use client";

import { PageFrame } from "@/components/page-frame";
import { Button } from "@/components/ui/button";

/** Shown when a page fails, for example while the database is down. */
export default function ErrorPage() {
  return (
    <PageFrame>
      <div className="flex max-w-prose flex-col items-start gap-4">
        <h1 className="text-title">This page did not load</h1>
        <p>Something went wrong on our side. Wait a moment, then try again.</p>
        <Button size="lg" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </PageFrame>
  );
}
