import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, CloseIcon } from "../../components/icons";
import { kindLabel, MEMORY_KINDS, type Memory, type MemoryCharacter, type MemoryKind, type MemoryShare } from "../../memory/memory.model";

/** A bottom sheet. Drawn on the page, so the Profile page behind it keeps its place. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--bg-base)] pb-[max(1rem,env(safe-area-inset-bottom))] text-text-primary shadow-2xl">
        <div className="flex items-center gap-2 px-5 pb-2 pt-4">
          <h2 className="min-w-0 flex-1 truncate text-[1.05rem] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary active:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]">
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
  return characters.find((c) => c.id === id)?.name ?? "A character";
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
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.content);
  const [kind, setKind] = useState<MemoryKind>(memory.kind);
  const [importance, setImportance] = useState(memory.importance);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState("");
  const sharedWith = shares.filter((share) => share.memoryId === memory.id);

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
      setMessage("A memory needs a few words.");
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
    <Sheet title="Memory" onClose={onClose}>
      {editing ? (
        <div className="flex flex-col gap-3">
          <label htmlFor="memory-text" className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
            What they remember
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
            Type
          </label>
          <select
            id="memory-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as MemoryKind)}
            className="min-h-[3rem] w-full rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 text-[1rem] text-text-primary"
          >
            {MEMORY_KINDS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <div className="flex flex-col gap-1.5">
            <span className="px-1 text-[0.75rem] font-semibold text-text-tertiary">How important is it? ({importance} of 5)</span>
            <input type="range" min={1} max={5} step={1} value={importance} onChange={(event) => setImportance(Number(event.target.value))} aria-label="Importance" className="w-full accent-[var(--accent)]" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(false)} className={`${buttonBase} flex-1 border border-[var(--glass-1-border)] text-text-primary`}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void save()} className={`${buttonBase} flex-1 bg-accent-strong text-white`}>
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[1.05rem] leading-relaxed text-text-primary">{memory.content}</p>
          <p className="text-[0.8rem] text-text-tertiary">
            {kindLabel(memory.kind)} · {memory.source === "import" ? "Imported" : memory.source === "manual" ? "Added by you" : "Picked up in chat"}
          </p>

          <div className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-3.5">
            <p className="text-[0.8rem] font-semibold text-text-primary">Who can use this</p>
            <p className="mt-1 text-[0.85rem] text-text-secondary">
              Private to <span className="font-semibold text-text-primary">{nameOf(characters, memory.characterId)}</span>.
              {sharedWith.length === 0 ? " Nobody else can see it." : ""}
            </p>
            {sharedWith.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1.5">
                {sharedWith.map((share) => (
                  <li key={share.recipientCharacterId} className="flex items-center gap-2 text-[0.9rem] text-text-primary">
                    <span className="min-w-0 flex-1 truncate">Shared with {nameOf(characters, share.recipientCharacterId)}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void revoke(share.recipientCharacterId)}
                      className="shrink-0 rounded-full border border-[var(--glass-1-border)] px-3 py-1.5 text-[0.8rem] font-semibold text-coral active:scale-[0.98] disabled:opacity-40"
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {confirmDelete ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-coral/40 p-3.5">
              <p className="text-[0.9rem] text-text-primary">Delete this memory? It is removed for good, and any character it was shared with loses it too.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className={`${buttonBase} flex-1 border border-[var(--glass-1-border)] text-text-primary`}>
                  Keep it
                </button>
                <button type="button" disabled={busy} onClick={() => void remove()} className={`${buttonBase} flex-1 bg-coral text-white`}>
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => setEditing(true)} className={`${buttonBase} border border-[var(--glass-1-border)] text-text-primary`}>
                Edit
              </button>
              <button type="button" onClick={onShare} className={`${buttonBase} border border-[var(--glass-1-border)] text-text-primary`}>
                Share
              </button>
              <button type="button" onClick={() => setConfirmDelete(true)} className={`${buttonBase} border border-[var(--glass-1-border)] text-coral`}>
                Delete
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
    <Sheet title="Share memory" onClose={onClose}>
      <p className="rounded-2xl bg-[var(--bg-elevated)] p-3.5 text-[0.95rem] leading-relaxed text-text-primary">{memory.content}</p>
      <p className="text-[0.85rem] leading-relaxed text-text-secondary">
        Right now only {nameOf(characters, memory.characterId)} knows this. Choose who else may use it in their chats with you. You can take it back at any time.
      </p>
      {options.length === 0 ? (
        <p className="text-[0.9rem] text-text-tertiary">You have no other characters to share with yet. Start a chat with another character first.</p>
      ) : (
        <ul className="flex flex-col gap-2" role="group" aria-label="Characters to share with">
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
                  className={`flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition duration-fast ease-out active:scale-[0.99] ${
                    checked ? "border-accent bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]" : "border-[var(--glass-1-border)] bg-[var(--bg-elevated)]"
                  }`}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${checked ? "border-accent bg-accent-strong text-white" : "border-[var(--glass-1-border)]"}`}>
                    {checked && <CheckIcon className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body font-medium text-text-primary">{character.name}</span>
                  {isShared && <span className="shrink-0 text-[0.75rem] font-semibold text-text-tertiary">Already shared</span>}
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
        {picked.size === 0 ? "Choose who to share with" : `Share with ${picked.size} ${picked.size === 1 ? "character" : "characters"}`}
      </button>
    </Sheet>
  );
}
