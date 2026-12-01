import { describe, expect, it } from "bun:test";

import { createRepeatFilter, toBossError } from "./boss-error";

describe("pg-boss error events", () => {
  it("rebuilds a worker error from pg-boss's plain copy", () => {
    const original = new Error("timeout exceeded when trying to connect");
    original.message += " (Queue: send-email, Worker: 0b9c-42)";
    const emitted = {
      ...original,
      message: original.message,
      stack: original.stack,
      queue: "send-email",
      worker: "0b9c-42",
    };

    const { error, queue, worker } = toBossError(emitted);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("timeout exceeded when trying to connect");
    expect(error.stack).toBe(original.stack);
    expect(queue).toBe("send-email");
    expect(worker).toBe("0b9c-42");
  });

  it("passes pool errors through", () => {
    const original = new Error("Connection terminated unexpectedly");
    expect(toBossError(original)).toEqual({ error: original });
  });

  it("reports a repeated message once per window", () => {
    let time = 0;
    const isFirstReport = createRepeatFilter(60_000, () => time);

    expect(isFirstReport("timeout")).toBe(true);
    time = 59_999;
    expect(isFirstReport("timeout")).toBe(false);
    expect(isFirstReport("other")).toBe(true);
    time = 60_000;
    expect(isFirstReport("timeout")).toBe(true);
  });
});
