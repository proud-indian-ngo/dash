import { refusalStatus } from "@pi-dash/observability";
import { getCurrentTraceId } from "@pi-dash/observability/trace-store";
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { log } from "evlog";

import {
  captureThrownError,
  isServerFnRequest,
  routeTemplate,
  runWithErrorScope,
  validationRefusal,
} from "@/lib/server/error-tracking";

// Start's default when no start instance exists; defining one replaces it.
const csrf = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

/** Reports what API routes and page requests throw; Start still answers. */
const reportRequestErrors = createMiddleware().server(
  ({ handlerType, next, pathname }) =>
    runWithErrorScope(handlerType, async () => {
      try {
        return await next();
      } catch (error) {
        captureThrownError(error, {
          route: routeTemplate(pathname),
          traceId: getCurrentTraceId(),
        });
        throw error;
      }
    })
);

/**
 * Reports what server functions throw, and answers an RPC call that threw a
 * refusal (`refusalStatus`: an HttpError or another error of ours carrying a
 * 4xx) with that status; input the validator refused is a 400. An upstream
 * API's status is not ours to answer with. A server function called while
 * rendering a page keeps the page's status. Either way
 * Start serializes the error's name, message and own properties (the
 * status) to the client.
 */
const reportFunctionErrors = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    try {
      return await next();
    } catch (thrown) {
      const invalid = validationRefusal(thrown);
      if (invalid) {
        // Counted to spot client and server schemas drifting apart, such as
        // a stale bundle after a deploy; the values are never logged.
        log.warn({
          action: "inputValidationRefused",
          function: serverFnMeta.name,
          issues: invalid.issues,
        });
      }
      const error = invalid?.refusal ?? thrown;
      const status = refusalStatus(error);
      if (status !== undefined && status < 500 && isServerFnRequest()) {
        setResponseStatus(status);
      }
      captureThrownError(error, {
        route: serverFnMeta.name,
        traceId: getCurrentTraceId(),
      });
      throw error;
    }
  }
);

export const startInstance = createStart(() => ({
  functionMiddleware: [reportFunctionErrors],
  requestMiddleware: [csrf, reportRequestErrors],
}));
