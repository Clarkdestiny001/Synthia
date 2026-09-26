import { useState, type FormEvent } from "react";
import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import { useAuth } from "./AuthProvider";

interface SignInScreenProps {
  onBack: () => void;
}

type Mode = "signin" | "signup";

const inputClass =
  "rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none";

export function SignInScreen({ onBack }: SignInScreenProps) {
  const { signInWithEmail, signInWithPassword, signUpWithPassword } = useAuth();

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [confirmationRequired, setConfirmationRequired] = useState(false);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setPassword("");
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) return;

    setError(null);
    setSubmitting(true);

    if (mode === "signin") {
      const { error: signInError } = await signInWithPassword(trimmedEmail, password);
      if (signInError) setError(signInError);
      // On success, the auth session updates and the app navigates away from this screen.
    } else {
      const { error: signUpError, needsConfirmation } = await signUpWithPassword(trimmedEmail, password);
      if (signUpError) setError(signUpError);
      else if (needsConfirmation) setConfirmationRequired(true);
    }

    setSubmitting(false);
  }

  async function handleMagicLink() {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email first.");
      return;
    }

    setError(null);
    setSubmitting(true);
    const { error: magicLinkError } = await signInWithEmail(trimmedEmail);
    if (magicLinkError) setError(magicLinkError);
    else setMagicLinkSent(true);
    setSubmitting(false);
  }

  const showConfirmationMessage = magicLinkSent || confirmationRequired;

  return (
    <div className="atmosphere flex min-h-dvh items-center justify-center px-4">
      <GlassPanel level={2} className="enter-rise flex w-full max-w-sm flex-col gap-4 p-6 text-center">
        <div className="flex flex-col gap-1">
          <p className="text-heading text-text-primary">
            {showConfirmationMessage
              ? "Almost there"
              : mode === "signin"
              ? "Sign in to create a character"
              : "Create your account"}
          </p>
          {!showConfirmationMessage && (
            <p className="text-body text-text-secondary">
              {mode === "signin" ? "Use your email and password, or a sign-in link." : "Just an email and a password."}
            </p>
          )}
        </div>

        {magicLinkSent ? (
          <p className="text-body text-text-secondary">
            Check <span className="font-medium text-text-primary">{email}</span> for a sign-in link.
          </p>
        ) : confirmationRequired ? (
          <p className="text-body text-text-secondary">
            We sent a confirmation link to{" "}
            <span className="font-medium text-text-primary">{email}</span>. Click it to finish creating your account.
          </p>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-3">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
            <input
              type="password"
              required
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Password"
              className={inputClass}
            />
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting
                ? mode === "signin"
                  ? "Signing in..."
                  : "Creating account..."
                : mode === "signin"
                ? "Sign in"
                : "Create account"}
            </Button>

            {mode === "signin" && (
              <button
                type="button"
                onClick={handleMagicLink}
                disabled={submitting}
                className="text-caption font-medium text-accent-strong"
              >
                Use email link instead
              </button>
            )}

            {error && <p className="text-caption text-coral">{error}</p>}

            <button
              type="button"
              onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
              className="text-caption text-text-tertiary"
            >
              {mode === "signin" ? "Don't have an account? " : "Already have an account? "}
              <span className="font-medium text-accent-strong">
                {mode === "signin" ? "Create one" : "Sign in"}
              </span>
            </button>
          </form>
        )}

        <button type="button" onClick={onBack} className="text-caption font-medium text-accent-strong">
          Back
        </button>
      </GlassPanel>
    </div>
  );
}
