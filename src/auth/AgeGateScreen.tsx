import { useState, type FormEvent } from "react";
import { useT } from "../i18n";
import { useAuth } from "./AuthProvider";
import { AuthShell, LogoTile } from "./AuthParts";
import { ConsentChecks, CountryField, DobFields, useDobFields } from "./AgeFields";
import { PRIVACY_VERSION, TERMS_VERSION, isPlausibleDob, type PolicyKind } from "../lib/agePolicy";

const cardButton =
  "flex h-11 w-full items-center justify-center rounded-[0.9rem] bg-gradient-to-r from-[#7b4dff] to-[#4f27d6] px-6 text-[0.95rem] font-semibold text-white shadow-[0_6px_16px_rgba(90,46,224,0.4)] transition active:scale-[0.98] disabled:opacity-60";
const quietButton = "h-11 w-full rounded-[0.9rem] text-[0.92rem] font-semibold text-[#6a3df0] transition active:scale-[0.98] disabled:opacity-60";

/**
 * Shown to a signed in person the server will not let in yet: missing date of birth or country (Apple and Google
 * accounts, older accounts), not eligible, not available in their country, or waiting for a review.
 * The app behind it is not shown, and the server refuses the same person on every route anyway.
 */
export function AgeGateScreen({ kind }: { kind: Exclude<PolicyKind, "ready"> }) {
  const { t } = useT();
  const { policy, policyStatus, refreshPolicy, submitAgeGate, requestReview, signOut } = useAuth();
  const dobFields = useDobFields();
  const [country, setCountry] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [asked, setAsked] = useState(false);

  const missing = policy?.missing ?? [];
  const needDob = missing.includes("dob");
  const needCountry = missing.includes("country");
  const needTerms = missing.includes("terms") || needDob || needCountry;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (needDob && (!dobFields.dob || !isPlausibleDob(dobFields.dob))) return setError(t("age.val.dob"));
    if (needCountry && !country) return setError(t("age.val.country"));
    if (needTerms && (!acceptTerms || !acceptPrivacy)) return setError(t("age.val.terms"));
    setBusy(true);
    const outcome = await submitAgeGate({
      dateOfBirth: needDob ? dobFields.dob : null,
      country: needCountry ? country : null,
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
    });
    setBusy(false);
    if (outcome.error) setError(outcome.error);
    else if (outcome.ended) setEnded(true);
  }

  async function handleReview() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: reviewError } = await requestReview(t("age.review.reason"));
    setBusy(false);
    if (reviewError) setError(reviewError);
    else setAsked(true);
  }

  // After an account is removed for age the person is signed out and this page stays until they leave it.
  const effective: PolicyKind = ended ? "age" : kind;
  const title =
    effective === "form"
      ? t("age.gate.title")
      : effective === "age"
        ? t("age.blocked.age.title")
        : effective === "region"
          ? t("age.blocked.region.title")
          : effective === "review"
            ? t("age.review.title")
            : t("age.err.unavailableTitle");
  const body =
    effective === "form"
      ? t("age.gate.sub")
      : effective === "age"
        ? t("age.blocked.age.body")
        : effective === "region"
          ? t("age.blocked.region.body")
          : effective === "review"
            ? t("age.review.body")
            : t("age.err.unavailable");
  const underReview = policy?.decision === "under_review" || asked;

  return (
    <AuthShell>
      <div className="flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]">
        <header className="auth-rise flex items-center justify-center gap-2.5">
          <LogoTile />
          <h1 className="text-[1.75rem] font-extrabold leading-none tracking-tight">Synthia</h1>
        </header>

        <section className="auth-rise flex flex-col gap-3 rounded-[1.6rem] bg-white p-5 text-[#15153f] shadow-[0_18px_50px_rgba(40,25,130,0.3)]" style={{ animationDelay: "0.1s" }}>
          <div className="flex flex-col gap-1 text-center">
            <h2 className="text-[1.35rem] font-extrabold leading-tight tracking-tight">{title}</h2>
            <p className="text-[0.9rem] leading-snug text-[#5c5a85]">{body}</p>
          </div>

          {effective === "form" && (
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              {needDob && <DobFields fields={dobFields} />}
              {needCountry && <CountryField value={country} onChange={setCountry} />}
              {needTerms && <ConsentChecks terms={acceptTerms} privacy={acceptPrivacy} onTerms={setAcceptTerms} onPrivacy={setAcceptPrivacy} />}
              <button type="submit" disabled={busy} className={cardButton}>
                {busy ? t("common.saving") : t("age.gate.continue")}
              </button>
            </form>
          )}

          {effective === "unavailable" && (
            <button type="button" disabled={busy || policyStatus === "loading"} onClick={() => void refreshPolicy()} className={cardButton}>
              {t("age.err.retry")}
            </button>
          )}

          {(effective === "age" || effective === "region") && !ended && !underReview && (
            <button type="button" disabled={busy} onClick={() => void handleReview()} className={quietButton}>
              {t("age.review.ask")}
            </button>
          )}
          {underReview && effective !== "review" && !ended && <p className="text-center text-[0.85rem] text-[#5c5a85]">{t("age.review.sent")}</p>}

          <div aria-live="polite">
            {error && (
              <p role="alert" className="px-1 text-center text-[0.85rem] leading-snug text-[#c92f1c]">
                {error}
              </p>
            )}
          </div>

          {!ended && (
            <button type="button" onClick={() => void signOut()} className="text-[0.85rem] font-semibold text-[#6b6990] underline underline-offset-4">
              {t("profile.signOut")}
            </button>
          )}
        </section>
      </div>
    </AuthShell>
  );
}

