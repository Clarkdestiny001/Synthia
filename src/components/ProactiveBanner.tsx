import { useEffect, useState } from "react";
import { proactiveRepository, type Schedule } from "../proactive/proactive.repository";
import { useT } from "../i18n";

interface ProactiveBannerProps {
  /** Opens the conversation the character wrote in, which may not be the one used last. */
  onOpenChat: (characterId: string, sessionId: string) => void;
}

/**
 * Home screen strip: "Ella sent you a message". Checks when the app opens, when it comes back to the
 * front, and once a minute while it is open. Also nudges the server to send anything already due.
 */
export function ProactiveBanner({ onOpenChat }: ProactiveBannerProps) {
  const { t } = useT();
  const [unseen, setUnseen] = useState<Schedule[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (document.visibilityState !== "visible") return;
      await proactiveRepository.runDueNow();
      try {
        const list = await proactiveRepository.listUnseen();
        if (!cancelled) setUnseen(list);
      } catch {
        /* the banner is a convenience, the messages are already in the chats */
      }
    }
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  if (unseen.length === 0) return null;
  // The name is set in bold, wherever the language puts it in the sentence.
  const [before, after] = t("proactive.banner.sent", { name: "\u0001" }).split("\u0001");
  // One line per character, newest first.
  const seen = new Set<string>();
  const rows = unseen.filter((item) => (seen.has(item.characterId) ? false : (seen.add(item.characterId), true)));

  return (
    <div className="mx-4 mt-3 flex flex-col gap-2">
      {rows.map((item) => (
        <button
          key={item.characterId}
          type="button"
          onClick={() => onOpenChat(item.characterId, item.sessionId)}
          className="flex items-center gap-3 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3 text-start active:scale-[0.99]"
        >
          <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent-strong" />
          <span className="min-w-0 flex-1 text-caption text-text-primary">
            {before}
            <bdi className="font-semibold">{item.characterName}</bdi>
            {after}
          </span>
          <span className="shrink-0 text-caption font-semibold text-accent">{t("proactive.banner.open")}</span>
        </button>
      ))}
    </div>
  );
}
