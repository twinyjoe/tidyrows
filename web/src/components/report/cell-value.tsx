/** Keeps every space and gives it a background, so extra ones can be seen. */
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
      {value}
    </code>
  );
}
