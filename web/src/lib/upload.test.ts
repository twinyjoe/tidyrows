import { expect, test } from "vitest";

import {
  fileProblem,
  MAX_UPLOAD_BYTES,
  noRoomText,
  uploadErrorText,
} from "@/lib/upload";

test("accepts text tables up to the limit", () => {
  for (const name of ["orders.csv", "ORDERS.CSV", "a.tsv", "a.b.txt"]) {
    expect(fileProblem({ name, size: 1 })).toBeNull();
  }
  expect(fileProblem({ name: "a.csv", size: MAX_UPLOAD_BYTES })).toBeNull();
});

test("explains why a file cannot be used", () => {
  const problem = (name: string, size: number) => fileProblem({ name, size });

  expect(problem("orders.xlsx", 1)).toContain("save it as CSV");
  expect(problem("csv", 1)).toContain("not a CSV");
  expect(problem("a.csv", 0)).toBe("This file is empty.");
  expect(problem("a.csv", 120 * 1024 * 1024)).toBe(
    "This file is 120 MB. The limit is 100 MB.",
  );
  expect(problem(`${"a".repeat(252)}.csv`, 1)).toContain("too long");
});

test("says how much room an account has left", () => {
  expect(noRoomText(60 * 1024 * 1024, 40 * 1024 * 1024)).toContain(
    "This file is 60 MB, but your account has 40 MB left of 100 MB.",
  );
});

test("has words for every failure", () => {
  expect(uploadErrorText("EMPTY_FILE")).toBe("This file is empty.");
  expect(uploadErrorText("SOMETHING_NEW")).toContain("try again");
  expect(uploadErrorText(null)).toContain("try again");
});
