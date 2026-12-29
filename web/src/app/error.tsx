"use client";

import { Button } from "@/components/ui/button";

/** Shown when a page fails, for example while the database is down. */
export default function ErrorPage() {
  return (
    <main className="mx-auto flex max-w-prose flex-col items-start gap-4 px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">
        This page did not load
      </h1>
      <p>Something went wrong on our side. Wait a moment, then try again.</p>
      <Button size="lg" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </main>
  );
}
