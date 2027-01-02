import { useCallback, useEffect, useState } from "react";
import { adminListCharacters, adminRemovePicture, adminRetireCharacter, removalErrorCode, type AdminCharacterRow } from "../characters/character.service";
import { formatWhen } from "./adminText";
import { Block, Card, Chip, ConfirmPanel, Muted, SmallButton } from "./adminUi";

type Action = { kind: "picture" | "retire"; row: AdminCharacterRow };

/**
 * Owner tool: find a character, see what is attached to it, then remove its picture or retire it. It uses the same
 * server functions creators use, so the rules are the same. A reason is required and is written to the removal log.
 * Nothing here deletes a chat, memory, report, escalation or investigation.
 */
export function CharactersView() {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<AdminCharacterRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (q: string) => {
    try {
      setRows(await adminListCharacters(q));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 250);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  function start(next: Action) {
    setAction(next);
    setReason("");
    setError(null);
    setNotice(null);
  }

  async function confirm() {
    if (!action || busy) return;
    if (reason.trim().length < 3) {
      setError("Write a short reason first. It is kept in the removal log.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (action.kind === "picture") {
        const result = await adminRemovePicture(action.row.id, reason.trim());
        setNotice(
          result.changed
            ? `Picture removed from ${action.row.name}.${result.fileLeftForCleanup ? " The stored file was not deleted and is left for cleanup." : ""}`
            : `${action.row.name} had no picture.`
        );
      } else {
        const result = await adminRetireCharacter(action.row.id, reason.trim());
        setNotice(result.changed ? `${action.row.name} was retired. ${result.chats} chat(s) and ${result.memories} memories were kept.` : `${action.row.name} was already retired.`);
      }
      setAction(null);
      await load(query);
    } catch (e) {
      const code = removalErrorCode(e);
      setError(code === "invalid_reason" ? "A reason is required." : code === "not_allowed" ? "Only the platform administrator can do this." : "That did not work. Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Muted>Remove a picture or retire a character. Retiring keeps every chat, memory, report, escalation and investigation. Nothing is deleted.</Muted>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search by name or id"
        aria-label="Search characters"
        className="min-h-[2.75rem] w-full rounded-full border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 text-[0.95rem] text-text-primary outline-none"
      />
      {notice && (
        <p role="status" className="rounded-xl bg-[color-mix(in_srgb,#34d399_14%,transparent)] px-3 py-2 text-[0.85rem] text-text-primary">
          {notice}
        </p>
      )}
      {failed && <Muted>Could not load characters. Check your connection and try again.</Muted>}
      {rows === null && !failed && <Muted>Loading...</Muted>}
      {rows !== null && rows.length === 0 && <Muted>No characters match.</Muted>}
      <Block title={rows ? `${rows.length} character${rows.length === 1 ? "" : "s"}` : "Characters"}>
        <div className="flex flex-col gap-2">
          {(rows ?? []).map((row) => {
            const open = openId === row.id;
            return (
              <Card key={row.id} onClick={() => setOpenId(open ? null : row.id)}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-body font-semibold text-text-primary">{row.name}</span>
                  <Chip tone={row.visibility === "public" ? "accent" : "neutral"}>{row.visibility === "public" ? "Public" : "Private"}</Chip>
                  {row.retiredAt && <Chip tone="coral">Retired</Chip>}
                  {row.openReports > 0 && <Chip tone="coral">{row.openReports} open report{row.openReports === 1 ? "" : "s"}</Chip>}
                  {row.openEscalations > 0 && <Chip tone="coral">{row.openEscalations} open case{row.openEscalations === 1 ? "" : "s"}</Chip>}
                </div>
                <p className="text-[0.78rem] text-text-tertiary">
                  {row.chats} chat{row.chats === 1 ? "" : "s"} ({row.otherUsersChats} by other people) · {row.memories} memories
                </p>
                {open && (
                  <div className="mt-1 flex flex-col gap-1.5 text-[0.82rem] text-text-secondary" onClick={(event) => event.stopPropagation()}>
                    <p>Creator: {row.ownerEmail ?? "unknown"}</p>
                    <p>Picture: {row.hasPicture ? (row.hasUpload ? "an uploaded picture" : "a library picture (shared, never deleted)") : "none"}</p>
                    <p>
                      Reports: {row.reports} in total, {row.openReports} open. Cases open: {row.openEscalations}. Investigations: {row.investigations}.
                    </p>
                    <p>Created {formatWhen(row.createdAt)}</p>
                    {row.retiredAt && (
                      <p>
                        Retired {formatWhen(row.retiredAt)}. Reason: {row.retiredReason ?? "none given"}
                      </p>
                    )}
                    {(row.openReports > 0 || row.openEscalations > 0 || row.investigations > 0) && (
                      <p className="font-medium text-coral">
                        Safety review is attached to this character. Retiring keeps all of it, but check the case before you act.
                      </p>
                    )}
                    {row.visibility === "public" && row.otherUsersChats > 0 && (
                      <p className="font-medium text-coral">Other people have chats with this character. They stay readable to them, and nobody can send new messages.</p>
                    )}
                    <div className="flex gap-2 pt-1">
                      {row.hasPicture && (
                        <SmallButton onClick={() => start({ kind: "picture", row })} disabled={busy}>
                          Remove picture
                        </SmallButton>
                      )}
                      {!row.retiredAt && (
                        <SmallButton tone="coral" onClick={() => start({ kind: "retire", row })} disabled={busy}>
                          Retire character
                        </SmallButton>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </Block>

      {action && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-[0.85rem] font-medium text-text-primary">
            Reason (required, kept in the removal log)
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={1000}
              className="w-full rounded-xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3 py-2 text-[0.9rem] text-text-primary outline-none"
            />
          </label>
          <ConfirmPanel
            question={action.kind === "picture" ? `Remove the picture from ${action.row.name}?` : `Retire ${action.row.name}?`}
            detail={
              action.kind === "picture"
                ? "The character keeps its name, chats and memories and shows drawn art. The stored file is left for cleanup."
                : "Nobody can start new chats or send new messages. Reminders stop. Every chat, memory, report, case and investigation is kept."
            }
            busy={busy}
            error={error}
            onConfirm={() => void confirm()}
            onCancel={() => setAction(null)}
          />
        </div>
      )}
    </div>
  );
}
