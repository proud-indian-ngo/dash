import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import {
  EVENT_REDIRECT_HEADER,
  eventPagePath,
  formatEventRedirect,
  parseEventRedirect,
} from "@pi-dash/shared/event-redirect";
import { TURNSTILE_ACTIONS } from "@pi-dash/shared/turnstile";
import { useForm } from "@tanstack/react-form";
import {
  Link,
  useNavigate,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { log } from "evlog";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { TwoFactorChallenge } from "@/components/login/two-factor-challenge";
import { useTurnstile } from "@/hooks/use-turnstile";
import { authClient } from "@/lib/auth-client";
import { registerLinkSearch } from "@/lib/auth-route-policy";

const loginSchema = z.object({
  email: z.email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const STATUS_MESSAGES: Record<string, string> = {
  "email-verified": "Email verified successfully",
  "password-reset": "Password reset successfully",
};

/**
 * Where to go after login. Event redirects keep their ?occDate= (hence href),
 * minus the verification-only interest marker.
 */
function postLoginPath(redirect: string | undefined): string {
  const eventRedirect = parseEventRedirect(redirect);
  if (eventRedirect) {
    return eventPagePath(eventRedirect);
  }
  return redirect?.startsWith("/") && !redirect.startsWith("//")
    ? redirect
    : "/";
}

export function LoginForm() {
  const router = useRouter();
  const navigate = useNavigate({
    from: "/login",
  });
  const { status, redirect } = useSearch({ from: "/_auth/login" });
  const eventRedirect = parseEventRedirect(redirect);
  const handledStatusRef = useRef<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const turnstile = useTurnstile(TURNSTILE_ACTIONS["/sign-in/email"]);

  const warmAuthenticatedCode = useEventCallback(() => {
    // Load code only: protected loaders and Zero still wait for authentication.
    const pathname = new URL(postLoginPath(redirect), window.location.origin)
      .pathname;
    const [routes] = router.getMatchedRoutes(pathname);
    void Promise.all(routes.map((route) => router.loadRouteChunk(route))).catch(
      (error) => {
        log.error({
          action: "warmAuthenticatedCode",
          component: "LoginForm",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    );
  });

  const finishLogin = useEventCallback(
    (data: { redirect?: boolean } | null | undefined) => {
      // An assistant's connect flow continues to consent; Better Auth's
      // client follows that redirect itself.
      if (data?.redirect) {
        return;
      }
      navigate({
        href: postLoginPath(redirect),
      });
      toast.success("Welcome back!");
    }
  );

  useEffect(() => {
    if (!status || handledStatusRef.current === status) {
      return;
    }

    const message = STATUS_MESSAGES[status];
    if (message) {
      handledStatusRef.current = status;
      toast.success(message, { id: status });
      navigate({ replace: true, search: { redirect }, to: "/login" });
    }
  }, [navigate, redirect, status]);

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setFormError(null);
      setUnverifiedEmail(null);
      await authClient.signIn.email(
        {
          email: value.email,
          password: value.password,
        },
        {
          // An unverified sign-in re-sends the verification email; keep the
          // website event (and interest request) in it.
          headers: {
            ...turnstile.takeHeaders(),
            ...(eventRedirect
              ? { [EVENT_REDIRECT_HEADER]: formatEventRedirect(eventRedirect) }
              : {}),
          },
          onError: (error) => {
            const message = error.error.message || error.error.statusText;
            log.error({
              action: "signIn",
              component: "LoginForm",
              email: value.email,
              error: message,
            });

            if (
              message.toLowerCase().includes("not verified") ||
              message.toLowerCase().includes("verify your email")
            ) {
              setUnverifiedEmail(value.email);
              setFormError(
                "Your email address has not been verified. Please check your inbox."
              );
            } else {
              setFormError(message);
            }
          },
          onSuccess: (context) => {
            if (context.data?.twoFactorRedirect) {
              setTwoFactorStep(true);
              return;
            }
            finishLogin(context.data);
          },
        }
      );
    },
    validators: {
      onChange: loginSchema,
      onSubmit: loginSchema,
    },
  });

  const handleResendVerification = useEventCallback(async () => {
    if (!unverifiedEmail || resending) {
      return;
    }
    setResending(true);
    // Website sign-ups keep their event (and interest request) on resend.
    const callbackURL = eventRedirect
      ? formatEventRedirect(eventRedirect)
      : "/login";
    await authClient
      .sendVerificationEmail({ callbackURL, email: unverifiedEmail })
      .then(({ error }) => {
        if (error) {
          log.error({
            action: "resendVerification",
            component: "LoginForm",
            email: unverifiedEmail,
            error: error.message ?? error.statusText,
          });
          toast.error("Couldn't resend verification email");
          return;
        }
        toast.success("Verification email sent — check your inbox");
      })
      .catch((error: unknown) => {
        log.error({
          action: "resendVerification",
          component: "LoginForm",
          email: unverifiedEmail,
          error: error instanceof Error ? error.message : String(error),
        });
        toast.error("Couldn't resend verification email");
      })
      .finally(() => setResending(false));
  });

  if (twoFactorStep) {
    return (
      <TwoFactorChallenge
        onCancel={() => setTwoFactorStep(false)}
        onVerified={finishLogin}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          Log in
        </h2>
        <p className="text-muted-foreground text-sm">
          Welcome back to the volunteer dashboard.
        </p>
      </div>
      <FormLayout
        className="space-y-4"
        form={form}
        onFocusCapture={warmAuthenticatedCode}
      >
        {formError ? (
          <div
            className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
            role="alert"
          >
            <p>{formError}</p>
            {unverifiedEmail ? (
              <button
                className="mt-1 font-medium underline underline-offset-4 hover:no-underline"
                disabled={resending}
                onClick={handleResendVerification}
                type="button"
              >
                {resending ? "Sending..." : "Resend verification email"}
              </button>
            ) : null}
          </div>
        ) : null}
        <InputField
          autoComplete="email"
          isRequired
          label="Email"
          name="email"
          placeholder="you@example.com"
          type="email"
        />
        <div className="space-y-1">
          <InputField
            autoComplete="current-password"
            isRequired
            label="Password"
            name="password"
            placeholder="Enter your password"
            type="password"
          />
          <div className="text-right">
            <Link
              className="text-muted-foreground hover:text-foreground text-sm"
              to="/forgot-password"
            >
              Forgot password?
            </Link>
          </div>
        </div>
        {turnstile.widget}
        <FormActions
          className="w-full"
          form={form}
          submitClassName="w-full"
          submitLabel="Log in"
          submittingLabel="Logging in..."
        />
      </FormLayout>
      <p className="text-muted-foreground text-center text-sm">
        New here?{" "}
        <Link
          className="text-foreground hover:underline"
          search={registerLinkSearch(eventRedirect)}
          to="/register"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
