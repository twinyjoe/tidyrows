/** Where links to a column lead. */
export function columnId(index: number) {
  return `column-${index + 1}`;
}

/** A link without words cannot be seen or read out. */
export function columnName(name: string, index: number) {
  return name.trim() === "" ? `Column ${index + 1} (no name)` : name;
}

export const typeNames = {
  number: "Number",
  date: "Date",
  text: "Text",
  empty: "Empty",
} as const;
