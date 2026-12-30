import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";

import { choose, smallOrders, test } from "./fixtures";

test("the owner chooses fixes and answers the question about dates", async ({
  newUser,
}) => {
  const owner = await newUser();
  await choose(owner, smallOrders);
  await owner.getByRole("link", { name: "Clean this file" }).click();
  await expect(
    owner.getByRole("heading", { name: "Clean small-orders.csv" }),
  ).toBeVisible();

  await owner.getByText("ordered_on").click();
  await owner.getByLabel("Write dates as YYYY-MM-DD").check();
  const question = owner.getByRole("group", {
    name: "How should a date such as 03/04/2026 be read?",
  });
  await expect(question.getByRole("radio", { checked: true })).toHaveCount(0);

  // Nothing starts before the answer, also with the column closed again.
  await owner.getByText("ordered_on").click();
  await expect(question).toBeHidden();
  await owner.getByRole("button", { name: "Preview the result" }).click();
  await expect(question).toBeFocused();
  await expect(owner.getByText("One question is still open")).toBeVisible();
  await question.getByLabel("Day first").check();

  await owner.getByText("amount").click();
  await owner.getByLabel("Write money as plain numbers").check();
  await owner.getByLabel("Unusual values").selectOption("cap");
  await owner.getByRole("button", { name: "Preview the result" }).click();
  await expect(
    owner.getByText("6 cells changed and 1 row removed."),
  ).toBeVisible();

  // A changed cell shows its old value.
  const preview = owner.getByRole("region", { name: "Rows of the clean file" });
  await preview.getByRole("button", { name: "2026-04-03 (changed)" }).click();
  await expect(owner.getByText("Before: 03/04/2026")).toBeVisible();
  await owner.keyboard.press("Escape");
  await expect(owner.getByText("Before: 03/04/2026")).toBeHidden();

  // The file is exactly what the preview shows.
  const downloading = owner.waitForEvent("download");
  const download = owner.getByRole("button", { name: "Download clean file" });
  await download.click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("small-orders-clean.csv");
  const lines = (await readFile(await file.path(), "utf8")).trim().split("\n");
  const rows = preview.getByRole("row");
  await expect(rows).toHaveCount(lines.length);
  const table = await rows.evaluateAll((rows) =>
    rows.map((row) =>
      [...row.children]
        .slice(1)
        .map((cell) => cell.textContent.replace(/ \(changed\)$/, ""))
        .join(","),
    ),
  );
  expect(table).toEqual(lines);
  expect(lines[3]).toBe("003,2026-04-03,11,20,Riverside,");

  // Another choice makes the preview old, and turning it back does not.
  await owner.getByLabel("Remove duplicate rows").uncheck();
  await expect(download).toBeDisabled();
  await expect(owner.getByText("This preview is out of date")).toBeVisible();
  await owner.getByLabel("Remove duplicate rows").check();
  await expect(download).toBeEnabled();

  // The choices are still there after a reload.
  await owner.reload();
  await expect(owner.getByText("2 fixes on")).toBeVisible();
  await expect(download).toBeEnabled();
  const fixes = owner.getByRole("group", { name: "Fixes" });
  await fixes.getByText("ordered_on").click();
  await expect(question.getByLabel("Day first")).toBeChecked();
});

test("a stranger cannot open the page for cleaning a file", async ({
  newUser,
}) => {
  const owner = await newUser();
  await choose(owner, smallOrders);
  await owner.getByRole("link", { name: "Clean this file" }).click();
  await expect(owner).toHaveURL(/\/clean$/);

  const stranger = await newUser();
  const response = await stranger.goto(owner.url());
  expect(response?.status()).toBe(404);
  await expect(stranger.getByText("small-orders.csv")).toHaveCount(0);
});
