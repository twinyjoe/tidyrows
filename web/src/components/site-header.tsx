import Link from "next/link";
import type { ReactNode } from "react";

/** The top of every page except the home page. Links go on the right. */
export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
      <Link href="/" className="font-semibold">
        TidyRows
      </Link>
      <div className="flex min-w-0 items-center gap-4 text-sm">{children}</div>
    </header>
  );
}
