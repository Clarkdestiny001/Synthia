import { useCallback, useEffect, useState, type ReactNode } from "react";
import { formatDate, useT } from "../i18n";
import {
  DEFAULT_SETTINGS,
  noteText,
  proactiveRepository,
  type CharacterToggle,
  type ProactiveSettings,
  type Schedule,
} from "../proactive/proactive.repository";

/** Date and time in the interface language. */
function formatWhen(iso: string): string {
  return formatDate(iso, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function Card({ title, children }: { title: string;children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <p className="px-2 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{title}</p>
      <div className="flex flex-col gap-3 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-4">{children}</div>
    </section>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean;onChange: (value: boolean) => void;label: string;disabled ? : boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition duration-fast ease-out disabled:opacity-50 ${on ? "bg-accent-strong" : "bg-[var(--glass-1-border)]"}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all duration-fast ${on ? "start-[1.4rem]" : "start-0.5"}`} />
    </button>
  );
}

const PAUSES = [
  { key: "profile.notif.pause1h", ms: 3600e3 },
  { key: "profile.notif.pauseTomorrow", ms: 24 * 3600e3 },
  { key: "profile.notif.pause1w", ms: 7 * 24 * 3600e3 },
] as
const;

/** Profile, Notifications. Everything the person controls about messages their characters start. */
export function ProactiveSettingsPage() {
  const { t } = useT();
  const [settings, setSettings] = useState < ProactiveSettings > (DEFAULT_SETTINGS);
  const [toggles, setToggles] = useState < CharacterToggle[] > ([]);
  const [live, setLive] = useState < Schedule[] > ([]);
  const [notSent, setNotSent] = useState < Schedule[] > ([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState < string | null > (null);
  
  const refresh = useCallback(async () => {
    try {
      const [s, tg, l, n] = await Promise.all([
        proactiveRepository.getSettings(),
        proactiveRepository.listCharacterToggles(),
        proactiveRepository.listLive(),
        proactiveRepository.listNotSent(),
      ]);
      setSettings(s);
      setToggles(tg);
      setLive(l);
      setNotSent(n);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoaded(true);
  }, []);
  
  useEffect(() => {
    void refresh();
  }, [refresh]);
  
  async function save(next: ProactiveSettings) {
    const before = settings;
    setSettings(next);
    setMessage(null);
    const result = await proactiveRepository.saveSettings(next);
    if (!result.ok) {
      setSettings(before);
      setMessage(t("profile.notif.saveFailed"));
    } else {
      void refresh();
    }
  }
  
  async function toggleCharacter(item: CharacterToggle, enabled: boolean) {
    setToggles((list) => list.map((row) => (row.characterId === item.characterId ? { ...row, enabled } : row)));
    const result = await proactiveRepository.setCharacter(item.characterId, enabled);
    if (!result.ok) {
      setToggles((list) => list.map((row) => (row.characterId === item.characterId ? { ...row, enabled: !enabled } : row)));
      setMessage(t("profile.notif.saveFailed"));
    }
  }
  
  async function cancel(item: Schedule) {
    setLive((list) => list.filter((row) => row.id !== item.id));
    const result = await proactiveRepository.cancel(item.id);
    if (!result.ok) void refresh();
  }
  
  if (!loaded) return <p className="text-body text-text-secondary">{t("common.loading")}</p>;
  if (failed) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-body text-text-secondary">{t("profile.notif.loadFailed")}</p>
        <button type="button" onClick={() => void refresh()} className="text-caption font-semibold text-accent">
          {t("common.retry")}
        </button>
      </div>
    );
  }
  
  const paused = Boolean(settings.pausedUntil);
  const timeField =
    "rounded-xl border border-[var(--glass-1-border)] bg-transparent px-3 py-2 text-body text-text-primary focus:outline-none";
  
  return (
    <div className="flex flex-col gap-5">
      <p className="px-1 text-caption text-text-secondary">
        {t("profile.notif.intro")}
      </p>

      <Card title={t("profile.notif.messagesTitle")}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-text-primary">{t("profile.notif.allow")}</p>
            <p className="text-[0.75rem] text-text-tertiary">{t("profile.notif.allowSub")}</p>
          </div>
          <Switch on={settings.enabled} onChange={(value) => void save({ ...settings, enabled: value })} label={t("profile.notif.allow")} />
        </div>

        {settings.enabled && (
          <div className="flex flex-col gap-2 border-t border-[var(--glass-1-border)] pt-3">
            {paused ? (
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-caption text-text-secondary">{t("profile.notif.pausedUntil", { when: formatWhen(settings.pausedUntil as string) })}</p>
                <button type="button" onClick={() => void save({ ...settings, pausedUntil: null })} className="rounded-full bg-accent-strong px-4 py-1.5 text-caption font-semibold text-white active:scale-95">
                  {t("profile.notif.resume")}
                </button>
              </div>
            ) : (
              <>
                <p className="text-caption font-medium text-text-primary">{t("profile.notif.pauseAll")}</p>
                <div className="flex flex-wrap gap-2">
                  {PAUSES.map((pause) => (
                    <button
                      key={pause.key}
                      type="button"
                      onClick={() => void save({ ...settings, pausedUntil: new Date(Date.now() + pause.ms).toISOString() })}
                      className="rounded-full border border-[var(--glass-1-border)] px-3.5 py-1.5 text-caption font-semibold text-text-secondary active:scale-95"
                    >
                      {t(pause.key)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      {settings.enabled && (
        <>
          <Card title={t("profile.notif.quietTitle")}>
            <p className="text-caption text-text-secondary">{t("profile.notif.quietBody")}</p>
            <div className="flex items-center gap-3">
              <label className="flex flex-col gap-1 text-[0.75rem] text-text-tertiary">
                {t("profile.notif.from")}
                <input type="time" value={settings.quietStart} onChange={(e) => e.target.value && void save({ ...settings, quietStart: e.target.value })} className={timeField} />
              </label>
              <label className="flex flex-col gap-1 text-[0.75rem] text-text-tertiary">
                {t("profile.notif.until")}
                <input type="time" value={settings.quietEnd} onChange={(e) => e.target.value && void save({ ...settings, quietEnd: e.target.value })} className={timeField} />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-[0.75rem] text-text-tertiary">
              {t("profile.notif.maxPerDay")}
              <select
                value={settings.maxPerDay}
                onChange={(e) => void save({ ...settings, maxPerDay: Number(e.target.value) })}
                className={timeField}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </Card>

          <Card title={t("profile.notif.byCharacter")}>
            {toggles.length === 0 ? (
              <p className="text-caption text-text-secondary">{t("profile.notif.byCharacterEmpty")}</p>
            ) : (
              toggles.map((item) => (
                <div key={item.characterId} className="flex items-center gap-3">
                  <p className="min-w-0 flex-1 truncate text-body text-text-primary">{item.characterName}</p>
                  <Switch on={item.enabled} onChange={(value) => void toggleCharacter(item, value)} label={t("profile.notif.allowName", { name: item.characterName })} />
                </div>
              ))
            )}
          </Card>

          <Card title={t("profile.notif.comingUp")}>
            {live.length === 0 ? (
              <p className="text-caption text-text-secondary">{t("profile.notif.nothing")}</p>
            ) : (
              live.map((item) => (
                <div key={item.id} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body text-text-primary">
                      {t(item.kind === "reminder" ? "profile.notif.lineReminder" : "profile.notif.lineCheckin", { name: item.characterName, title: item.title })}
                    </p>
                    <p className="text-[0.75rem] text-text-tertiary">{formatWhen(item.dueAt)}</p>
                    {noteText(item.note) && <p className="text-[0.75rem] text-text-secondary">{noteText(item.note)}</p>}
                  </div>
                  <button type="button" onClick={() => void cancel(item)} className="rounded-full border border-[var(--glass-1-border)] px-3.5 py-1.5 text-caption font-semibold text-coral active:scale-95">
                    {t("common.cancel")}
                  </button>
                </div>
              ))
            )}
          </Card>
        </>
      )}

      {notSent.length > 0 && (
        <Card title={t("profile.notif.notSent")}>
          {notSent.map((item) => (
            <div key={item.id} className="flex flex-col gap-0.5">
              <p className="truncate text-body text-text-primary">
                {t(item.kind === "reminder" ? "profile.notif.lineReminder" : "profile.notif.lineCheckin", { name: item.characterName, title: item.title })}
              </p>
              <p className="text-[0.75rem] text-text-secondary">{noteText(item.note) ?? t("profile.notif.notSentFallback")}</p>
            </div>
          ))}
        </Card>
      )}

      {message && <p className="px-1 text-caption text-coral">{message}</p>}
      <p className="px-1 text-[0.75rem] text-text-tertiary">
        {t("profile.notif.footer")}
      </p>
    </div>
  );
}