const loadPostHog = () => import("@/lib/posthog");

// One promise for every caller, so consent changes and captures run in the
// order they were asked for: separate imports can settle in any order, and
// a later "off" overtaking an "on" would silently stop analytics.
let loaded: ReturnType<typeof loadPostHog> | undefined;

/** Keep routine analytics downloads behind the page's initial resources. */
export function loadPostHogAfterLoad() {
  if (typeof window === "undefined") {
    return loadPostHog();
  }
  if (!loaded) {
    loaded =
      document.readyState === "complete"
        ? loadPostHog()
        : new Promise<void>((resolve) => {
            window.addEventListener("load", () => resolve(), { once: true });
          }).then(loadPostHog);
    // A chunk that failed to load, as across a deploy, is tried again.
    loaded.catch(() => {
      loaded = undefined;
    });
  }
  return loaded;
}
