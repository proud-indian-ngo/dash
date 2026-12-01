// pg-boss appends this to a worker error's message before emitting it.
const WORKER_SUFFIX_RE = / \(Queue: ([^,]+), Worker: ([^)]+)\)$/;

export interface BossError {
  error: Error;
  queue?: string;
  worker?: string;
}

/**
 * pg-boss emits pool errors as Errors but worker errors as plain copies,
 * `{ ...error, message, stack, queue, worker }`. Returns an Error either way,
 * with the queue and worker split out of the message.
 */
export function toBossError(value: unknown): BossError {
  if (value instanceof Error) {
    return { error: value };
  }
  if (
    typeof value !== "object" ||
    value === null ||
    !("message" in value) ||
    typeof value.message !== "string"
  ) {
    return { error: new Error(String(value)) };
  }
  const match = WORKER_SUFFIX_RE.exec(value.message);
  const error = new Error(
    match ? value.message.slice(0, match.index) : value.message
  );
  if ("stack" in value && typeof value.stack === "string") {
    error.stack = value.stack;
  }
  return { error, queue: match?.[1], worker: match?.[2] };
}

/**
 * Returns a check that is true for the first occurrence of a key in each
 * window, so an outage that fails every worker poll reports once a minute.
 */
export function createRepeatFilter(windowMs: number, now = Date.now) {
  const lastReported = new Map<string, number>();
  return (key: string): boolean => {
    const time = now();
    for (const [seen, at] of lastReported) {
      if (time - at >= windowMs) {
        lastReported.delete(seen);
      }
    }
    if (lastReported.has(key)) {
      return false;
    }
    lastReported.set(key, time);
    return true;
  };
}
