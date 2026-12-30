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
  await expect(owner.getByText("The clean file is ready.")).toContainText(
    "It has 7 rows, with 6 cells changed and 1 row removed.",
  );

  // The choices are still there after a reload.
  await owner.reload();
  await expect(owner.getByText("2 fixes on")).toBeVisible();
  await owner.getByText("ordered_on").click();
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
