import { useMemo, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { useT } from "../../i18n";
import { describeMemoryError, memoryRepository } from "../../memory/memory.repository";
import { kindLabel, memoryKinds, type ImportCandidate, type Memory, type MemoryKind } from "../../memory/memory.model";
import { MemoryDetailSheet, nameOf, ShareMemorySheet } from "./MemorySheets";
import { useMemoryData } from "./useMemoryData";
import { exportMyData } from "../../account/exportData";
import { InfoCard, PrimaryButton, Section } from "./ui";

/** Memory, Import Memory and Data & Privacy. Everything here reads and writes the signed-in person's own rows. */

const IMPORT_LIMIT = 12000;

function Toggle({ on, onChange, label, busy }: { on: boolean; onChange: () => void; label: string; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={onChange}
      className={`relative h-7 w-12 shrink-0 rounded-full transition duration-fast ease-out disabled:opacity-50 ${on ? "bg-accent-strong" : "bg-[color-mix(in_srgb,var(--text-tertiary,#888)_40%,transparent)]"}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all duration-fast ease-out ${on ? "start-[1.375rem]" : "start-0.5"}`} />
    </button>
  );
}

export function MemoryPage() {
  const { t } = useT();
  const { user } = useAuth();
  const data = useMemoryData();
  const [openId, setOpenId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  const opened = data.memories.find((m) => m.id === openId) ?? null;
  const sharing = data.memories.find((m) => m.id === sharingId) ?? null;

  const groups = useMemo(() => {
    const byCharacter = new Map<string, Memory[]>();
    for (const memory of data.memories) {
      const list = byCharacter.get(memory.characterId) ?? [];
      list.push(memory);
      byCharacter.set(memory.characterId, list);
    }
    return Array.from(byCharacter.entries()).map(([characterId, items]) => ({ characterId, items }));
  }, [data.memories]);

  async function togglePause() {
    if (!user) return;
    setBusy(true);
    setNotice(await data.run(() => memoryRepository.setPaused(user.id, !data.paused)));
    setBusy(false);
  }

  if (data.loading) return <p className="px-2 text-[0.9rem] text-text-tertiary">{t("memory.loading")}</p>;

  return (
    <>
      <InfoCard title={t("memory.how.title")}>
        <p>{t("memory.how.p1")}</p>
        <p>{t("memory.how.p2")}</p>
        <p>{t("memory.how.p3")}</p>
      </InfoCard>

      {data.error && (
        <p role="alert" className="px-2 text-[0.85rem] text-coral">
          {data.error}
        </p>
      )}

      <Section>
        <div className="flex min-h-[3.5rem] items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-body font-medium text-text-primary">{t("memory.collect.title")}</p>
          </div>
          <Toggle on={!data.paused} onChange={() => void togglePause()} label={t("memory.collect.title")} busy={busy} />
        </div>
      </Section>

      {notice && (
        <p role="alert" className="px-2 text-[0.85rem] text-coral">
          {notice}
        </p>
      )}

      {groups.length === 0 ? (<p className="px-2 text-body text-text-secondary">{t("memory.empty.title")}</p>
      ) : (
        groups.map((group) => (
          <Section key={group.characterId} title={t("memory.remembers", { name: nameOf(data.characters, group.characterId) })}>
            <ul className="flex flex-col divide-y divide-[var(--glass-1-border)]">
              {group.items.map((memory) => {
                const count = data.shares.filter((share) => share.memoryId === memory.id).length;
                return (
                  <li key={memory.id}>
                    <button type="button" onClick={() => setOpenId(memory.id)} className="flex min-h-[3.5rem] w-full flex-col items-start gap-0.5 px-4 py-3 text-start active:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]">
                      <span className="text-[0.95rem] leading-snug text-text-primary">{memory.content}</span>
                      <span className="text-[0.75rem] text-text-tertiary">
                        {kindLabel(memory.kind)}
                        {count > 0 ? ` · ${t("memory.sharedWithCount", { count })}` : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        ))
      )}

      <Section title={t("memory.notes.title")}>
        <button type="button" onClick={() => setShowNotes((v) => !v)} className="flex min-h-[3.25rem] w-full items-center px-4 text-start text-body font-medium text-text-primary">
          {showNotes ? t("memory.notes.hide") : t("memory.notes.show", { count: data.notes.filter((n) => n.summary).length })}
        </button>
        {showNotes && (
          <ul className="flex flex-col divide-y divide-[var(--glass-1-border)] border-t border-[var(--glass-1-border)]">
            {data.notes.filter((n) => n.summary).length === 0 && <li className="px-4 py-3 text-[0.85rem] text-text-tertiary">{t("memory.notes.none")}</li>}
            {data.notes
              .filter((n) => n.summary)
              .map((note) => (
                <li key={note.sessionId} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.75rem] font-semibold text-text-tertiary">{nameOf(data.characters, note.characterId)}</p>
                    <p className="text-[0.9rem] leading-snug text-text-primary">{note.summary}</p>
                  </div>
                  <button type="button" onClick={() => void data.run(() => memoryRepository.deleteNote(note.sessionId)).then(setNotice)} className="shrink-0 rounded-full border border-[var(--glass-1-border)] px-3 py-1.5 text-[0.8rem] font-semibold text-coral">
                    {t("common.delete")}
                  </button>
                </li>
              ))}
          </ul>
        )}
      </Section>

      {opened && !sharing && (
        <MemoryDetailSheet
          memory={opened}
          characters={data.characters}
          shares={data.shares}
          onClose={() => setOpenId(null)}
          onSave={(patch) => data.run(() => memoryRepository.updateMemory(opened.id, patch))}
          onDelete={async () => {
            const problem = await data.run(() => memoryRepository.deleteMemory(opened.id));
            if (!problem) setOpenId(null);
            return problem;
          }}
          onShare={() => setSharingId(opened.id)}
          onRevoke={(recipientId) => data.run(() => memoryRepository.revoke(opened.id, recipientId))}
        />
      )}
      {sharing && (
        <ShareMemorySheet
          memory={sharing}
          characters={data.characters}
          shares={data.shares}
          onClose={() => setSharingId(null)}
          onConfirm={async (ids) => {
            if (!user) return t("memory.signInAgain");
            const problem = await data.run(async () => {
              await memoryRepository.share(user.id, sharing.id, ids);
            });
            if (!problem) setSharingId(null);
            return problem;
          }}
        />
      )}
    </>
  );
}

interface ReviewItem extends ImportCandidate {
  key: number;
  keep: boolean;
}

export function ImportMemoryPage() {
  const { t, tn } = useT();
  const { user } = useAuth();
  const data = useMemoryData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState<number | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) {
      setMessage(t("memory.import.tooBig"));
      return;
    }
    const content = await file.text();
    setText(content.slice(0, IMPORT_LIMIT));
    setMessage(content.length > IMPORT_LIMIT ? t("memory.import.firstPartOnly") : "");
  }

  async function review() {
    setBusy(true);
    setMessage("");
    try {
      const result = await memoryRepository.parseImport(text.slice(0, IMPORT_LIMIT));
      if (result.candidates.length === 0) {
        setMessage(t("memory.import.nothingFound"));
      } else {
        setItems(result.candidates.map((c, i) => ({ ...c, key: i, keep: !c.sensitive })));
        if (result.truncated) setMessage(t("memory.import.longText"));
      }
    } catch {
      setMessage(t("memory.import.readFailed"));
    }
    setBusy(false);
  }

  function patch(key: number, change: Partial<ReviewItem>) {
    setItems((current) => (current ? current.map((item) => (item.key === key ? { ...item, ...change } : item)) : current));
  }

  async function save() {
    if (!user || !items || !target) return;
    const chosen = items.filter((i) => i.keep && i.content.trim().length >= 3);
    setBusy(true);
    try {
      const saved = await memoryRepository.addMemories(
        user.id,
        chosen.map((i) => ({ characterId: target, content: i.content.trim(), kind: i.kind, importance: i.importance, source: "import" as const }))
      );
      setDone(saved);
      setItems(null);
      setText("");
      setMessage("");
    } catch (caught) {
      setMessage(describeMemoryError(caught));
    }
    setBusy(false);
  }

  if (done !== null) {
    return (
      <InfoCard title={t("memory.import.done.title")}>
        <p>{tn("memory.import.done.body", done, { name: nameOf(data.characters, target) })}</p>
        <PrimaryButton onClick={() => setDone(null)}>{t("memory.import.more")}</PrimaryButton>
      </InfoCard>
    );
  }

  if (items) {
    const kept = items.filter((i) => i.keep).length;
    return (
      <>
        <InfoCard title={t("memory.import.reviewTitle")}>
          <p>{t("memory.import.reviewBody")}</p>
        </InfoCard>
        <Section title={t("memory.import.targetTitle")}>
          <ul className="flex flex-col divide-y divide-[var(--glass-1-border)]" role="radiogroup" aria-label={t("memory.import.character")}>
            {data.characters.map((c) => (
              <li key={c.id}>
                <button type="button" role="radio" aria-checked={target === c.id} onClick={() => setTarget(c.id)} className="flex min-h-[3.25rem] w-full items-center gap-3 px-4 text-start">
                  <span className={`h-5 w-5 shrink-0 rounded-full border-2 ${target === c.id ? "border-accent bg-accent-strong" : "border-[var(--glass-1-border)]"}`} />
                  <span className="text-body text-text-primary">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={t("memory.import.selected", { kept, total: items.length })}>
          <ul className="flex flex-col divide-y divide-[var(--glass-1-border)]">
            {items.map((item) => (
              <li key={item.key} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-start gap-3">
                  <input type="checkbox" checked={item.keep} onChange={(e) => patch(item.key, { keep: e.target.checked })} aria-label={t("memory.import.keep")} className="mt-1.5 h-5 w-5 shrink-0 accent-[var(--accent)]" />
                  <textarea value={item.content} maxLength={300} rows={2} onChange={(e) => patch(item.key, { content: e.target.value })} aria-label={t("memory.import.memoryText")} className="min-w-0 flex-1 rounded-xl border border-[var(--glass-1-border)] bg-transparent px-3 py-2 text-[0.95rem] text-text-primary" />
                </div>
                <div className="flex items-center gap-2 ps-8">
                  <select value={item.kind} onChange={(e) => patch(item.key, { kind: e.target.value as MemoryKind })} aria-label={t("memory.type")} className="min-h-[2.25rem] rounded-xl border border-[var(--glass-1-border)] bg-transparent px-2 text-[0.8rem] text-text-primary">
                    {memoryKinds().map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  {item.sensitive && <span className="rounded-full bg-[color-mix(in_srgb,var(--coral,#f66)_16%,transparent)] px-2 py-0.5 text-[0.7rem] font-semibold text-coral">{t("memory.import.heavy")}</span>}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        {message && (
          <p role="alert" className="px-2 text-[0.85rem] text-coral">
            {message}
          </p>
        )}
        <PrimaryButton disabled={busy || !target || kept === 0} onClick={() => void save()}>
          {!target ? t("memory.import.chooseFirst") : tn("memory.import.save", kept)}
        </PrimaryButton>
        <button type="button" onClick={() => setItems(null)} className="min-h-[3rem] rounded-full border border-[var(--glass-1-border)] text-body font-semibold text-text-primary">
          {t("common.back")}
        </button>
      </>
    );
  }

  return (
    <>
      <InfoCard title={t("memory.import.bringTitle")}>
        <p>{t("memory.import.bringP1")}</p>
        <p>{t("memory.import.bringP2")}</p>
      </InfoCard>
      <label htmlFor="import-text" className="px-2 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">
        {t("memory.import.notes")}
      </label>
      <textarea id="import-text" value={text} maxLength={IMPORT_LIMIT} rows={8} onChange={(e) => setText(e.target.value)} className="w-full rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3 text-[1rem] text-text-primary" />
      <input ref={fileRef} type="file" accept=".txt,.md,.json,text/plain,application/json" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
      <button type="button" onClick={() => fileRef.current?.click()} className="min-h-[3rem] rounded-full border border-[var(--glass-1-border)] text-body font-semibold text-text-primary">
        {t("memory.import.chooseFile")}
      </button>
      {message && (
        <p role="alert" className="px-2 text-[0.85rem] text-coral">
          {message}
        </p>
      )}
      <PrimaryButton disabled={busy || text.trim().length < 3} onClick={() => void review()}>
        {busy ? t("memory.import.reading") : t("memory.import.review")}
      </PrimaryButton>
    </>
  );
}

function ExportSection() {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async () => {
    setBusy(true);
    setFailed(false);
    const result = await exportMyData();
    setBusy(false);
    if (!result.ok) setFailed(true);
  };
  return (
    <InfoCard title={t("memory.privacy.exportTitle")}>
      <p>{t("memory.privacy.exportBody")}</p>
      <PrimaryButton disabled={busy} onClick={() => void run()}>
        {busy ? t("memory.privacy.exportWorking") : t("memory.privacy.exportButton")}
      </PrimaryButton>
      {failed && (
        <p role="alert" className="text-coral">
          {t("memory.privacy.exportFailed")}
        </p>
      )}
    </InfoCard>
  );
}

export function DataPrivacyPage() {
  const { t } = useT();
  return (
    <>
      <Section title={t("memory.privacy.keepsTitle")}>
        <ul className="flex flex-col divide-y divide-[var(--glass-1-border)] text-[0.9rem] text-text-secondary">
          <li className="px-4 py-3">{t("memory.privacy.account")}</li>
          <li className="px-4 py-3">{t("memory.privacy.chats")}</li>
          <li className="px-4 py-3">{t("memory.privacy.characters")}</li>
          <li className="px-4 py-3">{t("memory.privacy.reports")}</li>
          <li className="px-4 py-3">{t("memory.privacy.memories")}</li>
          <li className="px-4 py-3">{t("memory.privacy.device")}</li>
        </ul>
      </Section>
      <ExportSection />
    </>
  );
}
