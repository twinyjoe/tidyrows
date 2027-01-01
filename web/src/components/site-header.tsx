import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** The bar at the top of a page. Links go on the right. */
export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b">
      <div className="mx-auto flex min-h-14 max-w-[1200px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        <Link href="/" className="font-semibold tracking-tight">
          TidyRows
        </Link>
        <div className="flex min-w-0 items-center gap-4 text-sm">
          {children}
        </div>
      </div>
    </header>
  );
}

/** A link in the bar. It needs no line, because everything there is a link. */
export function HeaderLink(props: ComponentProps<typeof Link>) {
  return (
    <Link className="text-muted-foreground hover:text-foreground" {...props} />
  );
}
