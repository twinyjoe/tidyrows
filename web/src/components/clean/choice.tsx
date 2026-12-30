import { useId, type ComponentProps, type ReactNode } from "react";

/** A checkbox or radio button with its label and an optional explanation. */
export function Choice({
  label,
  hint,
  ...props
}: Omit<ComponentProps<"input">, "id"> & {
  type: "checkbox" | "radio";
  label: ReactNode;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="accent-primary focus-visible:ring-ring/50 mt-0.5 size-4 shrink-0 rounded-sm outline-none focus-visible:ring-3"
        {...props}
      />
      <div className="min-w-0 text-sm">
        <label htmlFor={id} className="break-words">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-muted-foreground mt-0.5">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
