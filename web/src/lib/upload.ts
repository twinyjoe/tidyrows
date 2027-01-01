import { formatBytes } from "@/lib/format";

/**
 * The engine enforces this too, through the upload token. Larger files can need
 * more memory than its free host has.
 */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** All files of one account together, without their clean copies. */
export const MAX_STORED_BYTES = 100 * 1024 * 1024;

/** After this, the daily cleanup deletes a file and keeps its report. */
export const KEEP_FILES_DAYS = 30;

export const FILE_ENDINGS = [".csv", ".tsv", ".txt"];

/** Says why a file cannot be uploaded, or gives null if it can. */
export function fileProblem(file: { name: string; size: number }) {
  const name = file.name.toLowerCase();
  if (!FILE_ENDINGS.some((ending) => name.endsWith(ending))) {
    return "This is not a CSV file. In a spreadsheet app, save it as CSV first.";
  }
  if (file.name.length > 255) {
    return "The file name is too long. Shorten it, then try again.";
  }
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) {
    return `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`;
  }
  return null;
}

/** For a file that is fine by itself, but too large for what is left. */
export function noRoomText(size: number, freeBytes: number) {
  return `This file is ${formatBytes(size)}, but your account has ${formatBytes(freeBytes)} left of ${formatBytes(MAX_STORED_BYTES)}. Delete a report you no longer need, or wait an hour if an upload was interrupted. Then try again.`;
}

/** Turns the engine's error code into words that say what to do next. */
export function uploadErrorText(code: string | null) {
  switch (code) {
    case "EMPTY_FILE":
      return "This file is empty.";
    case "FILE_TOO_LARGE":
      return "The file is larger than when you chose it. Choose it again.";
    case "ENGINE_ASLEEP":
      return "The checker did not wake up. Wait a moment, then try again.";
    default:
      return "The upload stopped before the end. Check your connection, then try again.";
  }
}

/**
 * Sends a file straight to the engine. `fetch` cannot report how much has been
 * sent, so this uses the older XMLHttpRequest.
 *
 * Fails with the engine's error code, or null if there was no proper answer.
 */
export function sendFile(options: {
  file: File;
  url: string;
  token: string;
  onProgress: (sentBytes: number) => void;
  signal: AbortSignal;
}) {
  const { file, url, token, onProgress, signal } = options;

  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = () => reject(new UploadError(errorCode(request.responseText)));

    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () => (request.status === 201 ? resolve() : fail());
    request.onerror = fail;
    request.onabort = fail;
    signal.addEventListener("abort", () => request.abort());

    request.open("PUT", url);
    request.setRequestHeader("authorization", `Bearer ${token}`);
    request.send(file);
  });
}

export class UploadError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? "no answer");
  }
}

function errorCode(body: string): string | null {
  try {
    const code: unknown = JSON.parse(body)?.error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}
