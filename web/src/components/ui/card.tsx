import type { ComponentProps } from "react";
import { cn } from "cn";

/** A white sheet with a thin border. It has no padding of its own. */
function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "bg-card text-card-foreground overflow-hidden rounded-xl border",
        className,
      )}
      {...props}
    />
  );
}

export { Card };
