import { useState, type FormEvent } from "react";
import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import { useAuth } from "./AuthProvider";

interface SignInScreenProps {
  onBack: () => void;
}

export function SignInScreen({ onBack }: SignInScreenProps) {
  const { signInWithEmail } = useAuth();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setStatus("sending");
    const { error: signInError } = await signInWithEmail(trimmed);
    if (signInError) {
      setError(signInError);
      setStatus("error");
    } else {
      setStatus("sent");
    }
  }

  return (
    <div className="atmosphere flex min-h-dvh items-center justify-center px-4">
      <GlassPanel level={2} className="enter-rise flex w-full max-w-sm flex-col gap-4 p-6 text-center">
        <div className="flex flex-col gap-1">
          <p className="text-heading text-text-primary">Sign in to create a character</p>
          <p className="text-body text-text-secondary">We'll email you a link — no password needed.</p>
        </div>

        {status === "sent" ? (
          <p className="text-body text-text-secondary">
            Check <span className="font-medium text-text-primary">{email}</span> for a sign-in link.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />
            <Button variant="primary" type="submit" disabled={status === "sending"}>
              {status === "sending" ? "Sending..." : "Send sign-in link"}
            </Button>
            {status === "error" && error && <p className="text-caption text-coral">{error}</p>}
          </form>
        )}

        <button type="button" onClick={onBack} className="text-caption font-medium text-accent-strong">
          Back
        </button>
      </GlassPanel>
    </div>
  );
}
