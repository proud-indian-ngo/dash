import { describe, expect, it } from "vitest";

import {
  revealErrorMessage,
  unreadableValueMessage,
  visibleTail,
} from "./encrypted-values";

describe("revealErrorMessage", () => {
  it("passes the key-mismatch message through and hides anything else", () => {
    expect(
      revealErrorMessage(
        new Error(unreadableValueMessage("account number")),
        "account number",
        "fallback"
      )
    ).toContain("different encryption key");
    expect(revealErrorMessage(new Error("boom"), "ID number", "fallback")).toBe(
      "fallback"
    );
    expect(revealErrorMessage("boom", "ID number", "fallback")).toBe(
      "fallback"
    );
  });
});

describe("visibleTail", () => {
  it("shows a tail only for values long enough to stay masked", () => {
    expect(visibleTail("ABCDE1234F")).toBe("234F");
    expect(visibleTail("1234567")).toBeNull();
  });
});
