import { showExtraSpaces } from "@/lib/chart";

/** Shows extra spaces as dots. Say so nearby with `ExtraSpacesNote`. */
export function CellValue({ value }: { value: string }) {
  if (value.trim() === "") {
    return (
      <span className="text-muted-foreground">
        {value === "" ? "Blank" : "Only spaces"}
      </span>
    );
  }
  return (
    <code className="bg-muted rounded-sm py-0.5 font-mono break-all whitespace-pre-wrap">
      {showExtraSpaces(value)}
    </code>
  );
}

/** Explains the dots, if any of the values has one. */
export function ExtraSpacesNote({ values }: { values: string[] }) {
  const hasDots = values.some(
    (value) => value.trim() !== "" && showExtraSpaces(value) !== value,
  );
  return hasDots && "A dot (·) stands for an extra space.";
}
