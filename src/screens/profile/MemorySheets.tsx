import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, CloseIcon } from "../../components/icons";
import { tr, useT } from "../../i18n";
import { kindLabel, memoryKinds, type Memory, type MemoryCharacter, type MemoryKind, type MemoryShare } from "../../memory/memory.model";

/** A bottom sheet. Drawn on the page, so the Profile page behind it keeps its place. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useT();
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label={t("common.close")} className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--bg-base)] pb-[max(1rem,env(safe-area-inset-bottom))] text-text-primary shadow-2xl">
        <div className="flex items-center gap-2 px-5 pb-2 pt-4">
          <h2 className="min-w-0 flex-1 truncate text-[1.05rem] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary active:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]">
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-3">{children}</div>
      </div>
    </div>,
    document.body
  );
}

const buttonBase = "flex min-h-[3rem] items-center justify-center gap-2 rounded-full px-5 py-3 text-body font-semibold transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40";

export function nameOf(characters: MemoryCharacter[], id: string): string {
  return characters.find((c) => c.id === id)?.name ?? tr("memory.aCharacter");
}

/** One memory: who owns it, who else can use it, and the actions on it. */
export function MemoryDetailSheet({
  memory,
  characters,
  shares,
  onClose,
  onSave,
  onDelete,
  onShare,
  onRevoke,
}: {
  memory: Memory;
  characters: MemoryCharacter[];
  shares: MemoryShare[];
  onClose: () => void;
  onSave: (patch: { content: string; kind: MemoryKind; importance: number }) => Promise<string>;
  onDelete: () => Promise<string>;
  onShare: () => void;
  onRevoke: (recipientId: string) => Promise<string>;
}) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.content);
  const [kind, setKind] = useState<MemoryKind>(memory.kind);
  const [importance, setImportance] = useState(memory.importance);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState("");
  const sharedWith = shares.filter((share) => share.memoryId === memory.id);
  const privateParts = t("memory.sheet.privateTo", { name: "\u0001" }).split("\u0001");

  useEffect(() => {
    if (!editing) {
      setText(memory.content);
      setKind(memory.kind);
      setImportance(memory.importance);
    }
  }, [memory, editing]);

  async function save() {
    const content = text.replace(/\s+/g, " ").trim();
    if (content.length < 3) {
      setMessage(t("memory.sheet.tooShort"));
      return;
    }
    setBusy(true);
    const problem = await onSave({ content, kind, importance });
    setBusy(false);
    if (problem) setMessage(problem);
    else {
      setMessage("");
      setEditing(false);
    }
  }

  async function remove() {
    setBusy(true);
    const problem = await onDelete();
    setBusy(false);
    if (problem) setMessage(problem);
  }

  async function revoke(recipientId: string) {
    setBusy(true);
    const problem = await onRevoke(recipientId);
    setBusy(false);
    setMessage(problem);
  }

  return (
    <Sheet title={t("profile.page.memory")} onClose={onClose}>
      {editing ? (
        <div className="flex flex-col gap-3">
          <label htmlFor="memory-text" className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
            {t("memory.sheet.what")}
          </label>
          <textarea
            id="memory-text"
            value={text}
            maxLength={300}
            rows={4}
            onChange={(event) => setText(event.target.value)}
            className="w-full rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3 text-[1rem] text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
          <label htmlFor="memory-kind" className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
            {t("memory.type")}
          </label>
          <select
            id="memory-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as MemoryKind)}
            className="min-h-[3rem] w-full rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 text-[1rem] text-text-primary"
          >
            {memoryKinds().map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <div className="flex flex-col gap-1.5">
            <span className="px-1 text-[0.75rem] font-semibold text-text-tertiary">{t("memory.sheet.importance", { importance })}</span>
            <input type="range" min={1} max={5} step={1} value={importance} onChange={(event) => setImportance(Number(event.target.value))} aria-label={t("memory.sheet.importanceLabel")} className="w-full accent-[var(--accent)]" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(false)} className={`${buttonBase} flex-1 border border-[var(--glass-1-border)] text-text-primary`}>
              {t("common.cancel")}
            </button>
            <button type="button" disabled={busy} onClick={() => void save()} className={`${buttonBase} flex-1 bg-accent-strong text-white`}>
              {t("common.save")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[1.05rem] leading-relaxed text-text-primary">{memory.content}</p>
          <p className="text-[0.8rem] text-text-tertiary">
            {kindLabel(memory.kind)} · {memory.source === "import" ? t("memory.sheet.imported") : memory.source === "manual" ? t("memory.sheet.manual") : t("memory.sheet.chat")}
          </p>

          <div className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-3.5">
            <p className="text-[0.8rem] font-semibold text-text-primary">{t("memory.sheet.whoCanUse")}</p>
            <p className="mt-1 text-[0.85rem] text-text-secondary">
              {privateParts[0]}
              <span className="font-semibold text-text-primary">{nameOf(characters, memory.characterId)}</span>
              {privateParts[1]}
              {sharedWith.length === 0 ? ` ${t("memory.sheet.nobodyElse")}` : ""}
            </p>
            {sharedWith.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1.5">
                {sharedWith.map((share) => (
                  <li key={share.recipientCharacterId} className="flex items-center gap-2 text-[0.9rem] text-text-primary">
                    <span className="min-w-0 flex-1 truncate">{t("memory.sheet.sharedWith", { name: nameOf(characters, share.recipientCharacterId) })}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void revoke(share.recipientCharacterId)}
                      className="shrink-0 rounded-full border border-[var(--glass-1-border)] px-3 py-1.5 text-[0.8rem] font-semibold text-coral active:scale-[0.98] disabled:opacity-40"
                    >
                      {t("memory.sheet.revoke")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {confirmDelete ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-coral/40 p-3.5">
              <p className="text-[0.9rem] text-text-primary">{t("memory.sheet.deleteConfirm")}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className={`${buttonBase} flex-1 border border-[var(--glass-1-border)] text-text-primary`}>
                  {t("memory.sheet.keepIt")}
                </button>
                <button type="button" disabled={busy} onClick={() => void remove()} className={`${buttonBase} flex-1 bg-coral text-white`}>
                  {t("common.delete")}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => setEditing(true)} className={`${buttonBase} border border-[var(--glass-1-border)] text-text-primary`}>
                {t("common.edit")}
              </button>
              <button type="button" onClick={onShare} className={`${buttonBase} border border-[var(--glass-1-border)] text-text-primary`}>
                {t("common.share")}
              </button>
              <button type="button" onClick={() => setConfirmDelete(true)} className={`${buttonBase} border border-[var(--glass-1-border)] text-coral`}>
                {t("common.delete")}
              </button>
            </div>
          )}
        </>
      )}
      {message && (
        <p role="alert" className="text-[0.85rem] text-coral">
          {message}
        </p>
      )}
    </Sheet>
  );
}

/** Pick the characters that may use one memory. Nothing is shared until the person confirms. */
export function ShareMemorySheet({
  memory,
  characters,
  shares,
  onClose,
  onConfirm,
}: {
  memory: Memory;
  characters: MemoryCharacter[];
  shares: MemoryShare[];
  onClose: () => void;
  onConfirm: (recipientIds: string[]) => Promise<string>;
}) {
  const { t, tn } = useT();
  const already = new Set(shares.filter((share) => share.memoryId === memory.id).map((share) => share.recipientCharacterId));
  const options = characters.filter((c) => c.id !== memory.characterId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirm() {
    setBusy(true);
    const problem = await onConfirm(Array.from(picked));
    setBusy(false);
    if (problem) setMessage(problem);
  }

  return (
    <Sheet title={t("memory.share.title")} onClose={onClose}>
      <p className="rounded-2xl bg-[var(--bg-elevated)] p-3.5 text-[0.95rem] leading-relaxed text-text-primary">{memory.content}</p>
      <p className="text-[0.85rem] leading-relaxed text-text-secondary">
        {t("memory.share.intro", { name: nameOf(characters, memory.characterId) })}
      </p>
      {options.length === 0 ? (
        <p className="text-[0.9rem] text-text-tertiary">{t("memory.share.none")}</p>
      ) : (
        <ul className="flex flex-col gap-2" role="group" aria-label={t("memory.share.group")}>
          {options.map((character) => {
            const isShared = already.has(character.id);
            const checked = isShared || picked.has(character.id);
            return (
              <li key={character.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={isShared}
                  onClick={() => toggle(character.id)}
                  className={`flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-start transition duration-fast ease-out active:scale-[0.99] ${
                    checked ? "border-accent bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]" : "border-[var(--glass-1-border)] bg-[var(--bg-elevated)]"
                  }`}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${checked ? "border-accent bg-accent-strong text-white" : "border-[var(--glass-1-border)]"}`}>
                    {checked && <CheckIcon className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body font-medium text-text-primary">{character.name}</span>
                  {isShared && <span className="shrink-0 text-[0.75rem] font-semibold text-text-tertiary">{t("memory.share.already")}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {message && (
        <p role="alert" className="text-[0.85rem] text-coral">
          {message}
        </p>
      )}
      <button type="button" disabled={busy || picked.size === 0} onClick={() => void confirm()} className={`${buttonBase} bg-accent-strong text-white`}>
        {picked.size === 0 ? t("memory.share.choose") : tn("memory.share.button", picked.size)}
      </button>
    </Sheet>
  );
}
