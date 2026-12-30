import { FILE_ENDINGS } from "@/lib/upload";

/** `cleanFileName("orders.csv")` gives "orders-clean.csv". */
export function cleanFileName(original: string) {
  const ending = FILE_ENDINGS.find((end) =>
    original.toLowerCase().endsWith(end),
  );
  const length = ending?.length ?? 0;
  const [name, end] = [
    original.slice(0, original.length - length),
    original.slice(original.length - length),
  ];
  return `${name}-clean${end}`;
}

/**
 * Gets a file straight from the engine and saves it. A plain link cannot send
 * the token, and a token in the address would end up in the browser's history.
 */
export async function downloadFile(
  { url, token }: { url: string; token: string },
  fileName: string,
) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`The engine answered ${response.status}`);

  saveFile(await response.blob(), fileName);
}

/** Lets the browser save something that is already here. */
export function saveFile(content: Blob, fileName: string) {
  const address = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = address;
  link.download = fileName;
  link.click();
  // Some browsers start saving a moment later.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
