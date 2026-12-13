import { useState, type FormEvent } from "react";
import { SendIcon } from "../../components/icons";
import { useT } from "../../i18n";
import { supabase } from "../../lib/supabase";

/** Sends the person's note to the feedback table, exactly as before the redesign. */
export function FeedbackPage({ onSent }: { onSent: () => void }) {
  const { t } = useT();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    setSending(true);
    setError(null);
    const { error: insertError } = await supabase.from("feedback").insert({ message });
    setSending(false);
    if (insertError) {
      setError(t("profile.feedback.error"));
      return;
    }
    setDone(true);
    setText("");
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-6 text-center">
        <p className="text-body font-semibold text-text-primary">{t("profile.feedback.thanks")}</p>
        <p className="text-caption text-text-secondary">{t("profile.feedback.read")}</p>
        <button type="button" onClick={onSent} className="mt-1 rounded-full bg-accent-strong px-5 py-2.5 text-body font-semibold text-white active:scale-95">
          {t("common.done")}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="fb-text" className="px-2 text-[0.75rem] font-semibold text-text-tertiary">
        {t("profile.feedback.label")}
      </label>
      <textarea
        id="fb-text"
        rows={6}
        maxLength={2000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={t("profile.feedback.placeholder")}
        className="w-full resize-none rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-4 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent/40"
      />
      {error && <p className="px-1 text-caption text-coral">{error}</p>}
      <button
        type="submit"
        disabled={sending || !text.trim()}
        className="flex items-center justify-center gap-2 rounded-full bg-accent-strong px-5 py-3.5 text-body font-semibold text-white transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40"
      >
        <SendIcon className="h-4 w-4" />
        {sending ? t("profile.feedback.sending") : t("profile.page.feedback")}
      </button>
    </form>
  );
}
