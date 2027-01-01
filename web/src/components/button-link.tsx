import type { VariantProps } from "class-variance-authority";
import Link from "next/link";
import type { ComponentProps } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A link that looks like a button. `cn` drops styles that clash, such as the
 * two border colours of the outline variant.
 */
export function ButtonLink({
  className,
  variant,
  size = "lg",
  ...props
}: ComponentProps<typeof Link> &
  Pick<VariantProps<typeof buttonVariants>, "variant" | "size">) {
  return (
    <Link
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
