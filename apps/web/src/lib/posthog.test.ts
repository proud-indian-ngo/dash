import { describe, expect, it, mock } from "bun:test";

import type { CaptureResult } from "posthog-js";

mock.module("@pi-dash/env/web", () => ({
  env: {
    VITE_APP_ENV: "production",
    VITE_APP_RELEASE: "abc123",
    VITE_POSTHOG_KEY: "phc_test",
  },
}));

/** What our module asks of posthog-js, in order, and the `before_send` it installs. */
const sdk = {
  beforeSend: undefined as
    | ((event: CaptureResult | null) => CaptureResult | null)
    | undefined,
  calls: [] as string[],
};
mock.module("posthog-js", () => ({
  default: {
    capture: (name: string) => sdk.calls.push(`capture ${name}`),
    captureException: () => sdk.calls.push("captureException"),
    identify: () => sdk.calls.push("identify"),
    init: (
      _key: string,
      config: { before_send: (event: CaptureResult | null) => unknown }
    ) => {
      sdk.beforeSend = config.before_send as typeof sdk.beforeSend;
      sdk.calls.push("init");
    },
    opt_in_capturing: () => sdk.calls.push("opt_in_capturing"),
    opt_out_capturing: () => sdk.calls.push("opt_out_capturing"),
    reset: () => sdk.calls.push("reset"),
  },
}));

// initPostHog runs only in a browser.
(globalThis as { window?: unknown }).window ??= globalThis;

const { capturePageview, routeIdToTemplate, scrubEvent, setAnalyticsConsent } =
  await import("./posthog");

describe("routeIdToTemplate", () => {
  it("drops pathless layouts and keeps params as placeholders", () => {
    expect(routeIdToTemplate("/_app/teams/$id")).toBe("/teams/$id");
    expect(routeIdToTemplate("/_app/settings/_layout/roles/")).toBe(
      "/settings/roles"
    );
    expect(routeIdToTemplate("/_auth/login")).toBe("/login");
    expect(routeIdToTemplate("/_app/")).toBe("/");
  });
});

describe("scrubEvent", () => {
  const event = {
    $set: { $current_url: "https://dash.test/teams/42?tab=x", role: "admin" },
    $set_once: {
      $initial_current_url: "https://dash.test/teams/42",
      $initial_referrer: "https://mail.test/",
    },
    event: "$pageview",
    properties: {
      $current_url: "https://dash.test/teams/42?tab=x",
      $ip: "203.0.113.7",
      $pathname: "/teams/42",
      $referrer: "https://mail.test/",
      $referring_domain: "mail.test",
      $session_entry_url: "https://dash.test/teams/42",
      ip: "203.0.113.7",
      route_template: "/teams/$id",
      token: "phc_test",
    },
    uuid: "1",
  };

  it("replaces raw URLs with the route template and strips IPs and referrers", () => {
    const scrubbed = scrubEvent(event, "/teams/$id");

    expect(scrubbed.properties).toEqual({
      $current_url: "/teams/$id",
      $geoip_disable: true,
      $pathname: "/teams/$id",
      environment: "production",
      release: "abc123",
      route_template: "/teams/$id",
      token: "phc_test",
    });
    expect(scrubbed.$set).toEqual({ role: "admin" });
    expect(scrubbed.$set_once).toEqual({});
  });

  it("drops the URL entirely before the first pageview", () => {
    const scrubbed = scrubEvent(event, undefined);

    expect(scrubbed.properties.$current_url).toBeUndefined();
    expect(scrubbed.properties.$pathname).toBeUndefined();
  });

  it("strips query strings from exception frames", () => {
    const scrubbed = scrubEvent(
      {
        event: "$exception",
        properties: {
          $exception_list: [
            {
              stacktrace: {
                frames: [
                  {
                    abs_path: "https://dash.test/assets/app.js?v=1#x",
                    filename: "https://dash.test/assets/app.js?v=1",
                    lineno: 3,
                  },
                ],
              },
              type: "TypeError",
            },
          ],
        },
        uuid: "2",
      },
      "/teams/$id"
    );

    expect(scrubbed.properties.$exception_list).toEqual([
      {
        stacktrace: {
          frames: [
            {
              abs_path: "https://dash.test/assets/app.js",
              filename: "https://dash.test/assets/app.js",
              lineno: 3,
            },
          ],
        },
        type: "TypeError",
      },
    ]);
  });

  it("keys heatmap data by route template and drops pages it can't place", () => {
    const scrubbed = scrubEvent(
      {
        event: "$$heatmap",
        properties: {
          $heatmap_data: {
            "https://dash.test/somewhere-else": [{ x: 5, y: 6 }],
            "https://dash.test/teams/42?tab=x": [{ x: 1, y: 2 }],
            "https://dash.test/teams/7": [{ x: 3, y: 4 }],
          },
        },
        uuid: "3",
      },
      "/teams/$id",
      new Map([
        ["/teams/42", "/teams/$id"],
        ["/teams/7", "/teams/$id"],
      ])
    );

    expect(scrubbed.properties.$heatmap_data).toEqual({
      "/teams/$id": [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
    });
  });
});

/**
 * The consent gate. Ways it could fail: posthog-js keeps sending what it
 * captures on its own (window errors) after a withdrawal; `reset()` after
 * `opt_out_capturing()` clears the opt-out; nothing loads before consent is
 * known, so the landing page view is lost; or a second yes re-captures it.
 */
describe("analytics consent", () => {
  const exception = {
    event: "$exception",
    properties: { $exception_list: [] },
  } as unknown as CaptureResult;

  it("loads nothing without consent, sends with it, and drops everything after withdrawal", () => {
    capturePageview("/teams");
    expect(sdk.calls).toEqual([]);

    // Consent arrives after the landing page view: it is sent then.
    setAnalyticsConsent(true);
    expect(sdk.calls).toEqual(["init", "capture $pageview"]);
    expect(sdk.beforeSend?.(exception)).not.toBeNull();

    // A repeated yes doesn't capture the page again.
    setAnalyticsConsent(true);
    expect(sdk.calls).toEqual(["init", "capture $pageview"]);

    sdk.calls.length = 0;
    setAnalyticsConsent(false);
    // reset() clears posthog-js's opt-out, so it has to come first.
    expect(sdk.calls).toEqual(["reset", "opt_out_capturing"]);
    // What posthog-js captures on its own still passes before_send.
    expect(sdk.beforeSend?.(exception)).toBeNull();
    capturePageview("/events");
    expect(sdk.calls).toEqual(["reset", "opt_out_capturing"]);

    sdk.calls.length = 0;
    setAnalyticsConsent(true);
    expect(sdk.calls).toEqual(["opt_in_capturing", "capture $pageview"]);
    expect(sdk.beforeSend?.(exception)).not.toBeNull();
  });
});
