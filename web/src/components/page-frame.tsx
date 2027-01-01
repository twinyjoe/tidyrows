import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";
import { cn } from "@/lib/utils";

/** The bar at the top and the page below it, in the same width everywhere. */
export function PageFrame({
  links,
  className,
  children,
}: {
  /** For the right side of the bar. */
  links?: ReactNode;
  /** For the page below the bar. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader>{links}</SiteHeader>
      <main
        className={cn("mx-auto max-w-[1200px] px-4 py-10 sm:px-6", className)}
      >
        {children}
      </main>
    </>
  );
}
