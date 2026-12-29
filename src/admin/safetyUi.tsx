import { useState } from "react";
import { Segmented } from "../screens/profile/ui";
import { adminErrorText, adminRepository, type AdminData, type Investigation, type SafetyAction } from "./admin.repository";
import {
  HOUR_CHOICES,
  effectiveSafetyStatus,
  factLabel,
  factLines,
  formatWhen,
  openRestriction,
  reference,
  safetyByLabel,
  safetyKindLabel,
  safetyStatusLabel,
  stepLabel,
} from "./adminText";
import { Block, Card, Chip, ConfirmPanel, Muted, SmallButton } from "./adminUi";

type Reload = () => Promise<AdminData | null>;

const FIELD =
  "w-full resize-none rounded-xl bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-4 py-3 text-[0.92rem] text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40";

/* ---------- Synthia's investigation ---------- */

export function InvestigationBlock({
  source,
  investigation,
  onChanged,
}: {
  source: { reportId: string } | { escalationId: string };
  investigation: Investigation | null;
  onChanged: Reload;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      await adminRepository.refreshInvestigation(source);
      await onChanged();
    } catch (failure) {
      setError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const refreshButton = (label: string) => (
    <div className="flex">
      <SmallButton onClick={() => void refresh()} disabled={busy}>
        {busy ? "Working..." : label}
      </SmallButton>
    </div>
  );
  const errorLine = error && (
    <p role="alert" className="px-1 text-[0.85rem] text-coral">
      {error}
    </p>
  );

  if (!investigation) {
    return (
      <Block title="Synthia's investigation">
        <Card>
          <p className="text-[0.88rem] leading-snug text-text-secondary">No investigation is recorded for this case yet.</p>
        </Card>
        {refreshButton("Ask Synthia to investigate")}
        {errorLine}
      </Block>
    );
  }

  const facts = factLines(investigation.facts);
  const rec = investigation.recommendation;
  return (
    <>
      <Block title="Synthia's investigation">
        <Card>
          <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-snug text-text-primary">{investigation.summary}</p>
          <p className="text-[0.72rem] text-text-tertiary">Written {formatWhen(investigation.updatedAt)}</p>
        </Card>
      </Block>

      <Block title="What the records show (facts)">
        <Card>
          {facts.length === 0 ? (
            <p className="text-[0.85rem] text-text-secondary">No facts were recorded.</p>
          ) : (
            facts.map((line) => (
              <div key={line.label} className="flex items-baseline justify-between gap-3 text-[0.85rem]">
                <span className="text-text-secondary">{line.label}</span>
                <span className="shrink-0 font-semibold text-text-primary">{line.value}</span>
              </div>
            ))
          )}
        </Card>
      </Block>

      <Block title="What Synthia noticed (observations)">
        <Card>
          {investigation.observations.length === 0 ? (
            <p className="text-[0.85rem] text-text-secondary">Nothing stood out.</p>
          ) : (
            investigation.observations.map((note) => (
              <p key={note.key + note.text} className="text-[0.88rem] leading-snug text-text-primary">
                {note.text}
              </p>
            ))
          )}
        </Card>
      </Block>

      <Block title="Evidence she points to">
        {investigation.evidence.length === 0 ? (
          <Muted>No evidence items were attached.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {investigation.evidence.map((item) => (
              <Card key={item.ref}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip>{item.ref}</Chip>
                  {item.category && <Chip>{item.category.replace(/_/g, " ")}</Chip>}
                  <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(item.at)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-[0.85rem] leading-snug text-text-primary">"{item.excerpt}"</p>
              </Card>
            ))}
          </div>
        )}
      </Block>

      <Block title="Synthia recommends (not a fact, not done yet)">
        <Card>
          <Chip tone="accent">{stepLabel(rec.step)}</Chip>
          {rec.why && <p className="text-[0.88rem] leading-snug text-text-primary">{rec.why}</p>}
          {rec.basis.length > 0 && <p className="text-[0.75rem] text-text-tertiary">Based on: {rec.basis.map(factLabel).join(", ").toLowerCase()}</p>}
        </Card>
        {refreshButton("Update this write up")}
        {errorLine}
      </Block>
    </>
  );
}

/* ---------- Safety history and actions for one account ---------- */

function SafetyActionCard({ action, data, onChanged }: { action: SafetyAction; data: AdminData; onChanged: Reload }) {
  const status = effectiveSafetyStatus(action);
  const tone = status === "active" ? "coral" : status === "proposed" ? "accent" : status === "sent" ? "neutral" : "good";
  const investigation = action.investigationId ? data.investigations.find((i) => i.id === action.investigationId) : undefined;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone={tone}>{safetyKindLabel(action.kind)}</Chip>
        <Chip>{safetyStatusLabel(action)}</Chip>
        <Chip>{safetyByLabel(action)}</Chip>
        <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(action.createdAt)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[0.88rem] leading-snug text-text-primary">{action.reason}</p>
      {action.durationHours !== null && <p className="text-[0.75rem] text-text-tertiary">Length: {action.durationHours} hours</p>}
      {investigation && <p className="line-clamp-2 text-[0.75rem] text-text-tertiary">Based on: {investigation.summary}</p>}
      {action.decisionNote && <p className="text-[0.8rem] text-text-secondary">Your note: {action.decisionNote}</p>}
      {action.liftReason && <p className="text-[0.8rem] text-text-secondary">Lifted because: {action.liftReason}</p>}
      {status === "proposed" && <ProposalControls action={action} onChanged={onChanged} />}
    </Card>
  );
}

/** Approve or decline a pause Synthia proposed. Nothing happens until the administrator confirms. */
function ProposalControls({ action, onChanged }: { action: SafetyAction; onChanged: Reload }) {
  const [pending, setPending] = useState<"approved" | "declined" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await adminRepository.decideSafetyAction(action.id, pending, note);
      const fresh = await onChanged();
      const after = fresh?.safety.find((a) => a.id === action.id);
      if (!after || after.status === "proposed") setError("The decision was not saved. Please try again.");
      else setPending(null);
    } catch (failure) {
      setError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (pending) {
    return (
      <ConfirmPanel
        question={pending === "approved" ? `Approve pausing chat for ${action.durationHours} hours?` : "Decline this proposal?"}
        detail={pending === "approved" ? `Chat is paused from now. The person will see: ${action.reason}` : "Nothing will be applied to the account."}
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => {
          setPending(null);
          setError(null);
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <textarea aria-label="Note (optional)" placeholder="Note (optional)" value={note} maxLength={1000} rows={2} onChange={(event) => setNote(event.target.value)} className={FIELD} />
      <div className="flex gap-2">
        <SmallButton tone="accent" onClick={() => setPending("approved")}>
          Approve
        </SmallButton>
        <SmallButton onClick={() => setPending("declined")}>Decline</SmallButton>
      </div>
    </div>
  );
}

/** A pause waiting for approval, shown on its own (Overview and the Synthia tab). */
export function ProposalCard({ action, data, onChanged }: { action: SafetyAction; data: AdminData; onChanged: Reload }) {
  const investigation = action.investigationId ? data.investigations.find((i) => i.id === action.investigationId) : undefined;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone="accent">Needs your approval</Chip>
        <Chip>Chat pause, {action.durationHours} hours</Chip>
        <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(action.createdAt)}</span>
      </div>
      <p className="text-[0.75rem] text-text-tertiary">Account {reference(action.userId)}</p>
      {investigation && <p className="line-clamp-3 text-[0.85rem] leading-snug text-text-primary">{investigation.summary}</p>}
      <p className="whitespace-pre-wrap break-words text-[0.82rem] leading-snug text-text-secondary">The person would see: {action.reason}</p>
      <ProposalControls action={action} onChanged={onChanged} />
    </Card>
  );
}

type Mode = "warning" | "restriction";

export function SafetyBlock({
  subjectUserId,
  investigationId,
  data,
  onChanged,
}: {
  subjectUserId: string | null;
  investigationId: string | null;
  data: AdminData;
  onChanged: Reload;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [message, setMessage] = useState("");
  const [hours, setHours] = useState("24");
  const [confirming, setConfirming] = useState(false);
  const [lifting, setLifting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!subjectUserId) {
    return (
      <Block title="Account safety history">
        <Muted>No account is under review in this case, so there is nothing to warn or pause.</Muted>
      </Block>
    );
  }

  const history = data.safety.filter((a) => a.userId === subjectUserId);
  const open = openRestriction(data.safety, subjectUserId);
  const active = open && effectiveSafetyStatus(open) === "active" ? open : null;
  const warnings = history.filter((a) => a.kind !== "restriction").length;
  const pauses = history.filter((a) => a.kind === "restriction" && ["active", "lifted", "expired"].includes(a.status)).length;
  const shown = showAll ? history : history.slice(0, 4);

  function reset() {
    setMode(null);
    setMessage("");
    setHours("24");
    setConfirming(false);
    setLifting(false);
    setError(null);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      reset();
    } catch (failure) {
      setError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const choice = HOUR_CHOICES.find((c) => c.value === hours) ?? HOUR_CHOICES[0];

  return (
    <Block title="Account safety history">
      <Card>
        <p className="text-[0.9rem] font-semibold text-text-primary">Account {reference(subjectUserId)}</p>
        <p className="text-[0.8rem] text-text-secondary">
          {warnings} {warnings === 1 ? "warning or notice" : "warnings or notices"}, {pauses} chat {pauses === 1 ? "pause" : "pauses"} on record
        </p>
      </Card>

      {history.length === 0 ? (
        <Muted>Nothing has been recorded for this account.</Muted>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((action) => (
            <SafetyActionCard key={action.id} action={action} data={data} onChanged={onChanged} />
          ))}
          {history.length > 4 && (
            <SmallButton onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${history.length}`}</SmallButton>
          )}
        </div>
      )}

      {active && !lifting && (
        <div className="flex">
          <SmallButton tone="coral" onClick={() => setLifting(true)}>
            Lift the chat pause now
          </SmallButton>
        </div>
      )}
      {active && lifting && (
        <ConfirmPanel
          question="Lift the chat pause now?"
          detail="The person can chat again straight away."
          busy={busy}
          error={error}
          onConfirm={() => void run(() => adminRepository.liftRestriction(active.id, ""))}
          onCancel={reset}
        />
      )}

      {!mode && !lifting && (
        <div className="flex gap-2">
          <SmallButton onClick={() => setMode("warning")}>Warn this person</SmallButton>
          <SmallButton tone="coral" disabled={Boolean(open)} onClick={() => setMode("restriction")}>
            Pause their chat
          </SmallButton>
        </div>
      )}
      {open && !mode && !lifting && <Muted>This account already has a pause {effectiveSafetyStatus(open) === "proposed" ? "waiting for approval" : "in force"}, so another cannot be added.</Muted>}

      {mode && !confirming && (
        <div className="flex flex-col gap-2.5">
          <label htmlFor="safety-message" className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
            Message the person will see
          </label>
          <textarea id="safety-message" value={message} maxLength={1000} rows={3} onChange={(event) => setMessage(event.target.value)} className={FIELD} />
          {mode === "restriction" && (
            <Segmented label="How long" value={hours} onChange={setHours} options={HOUR_CHOICES.map((c) => ({ value: c.value, label: c.label }))} />
          )}
          <div className="flex gap-2">
            <SmallButton onClick={reset}>Cancel</SmallButton>
            <SmallButton tone="accent" disabled={message.trim() === ""} onClick={() => setConfirming(true)}>
              Review
            </SmallButton>
          </div>
        </div>
      )}
      {mode && confirming && (
        <ConfirmPanel
          question={mode === "warning" ? "Send this warning?" : `Pause their chat for ${choice.label}?`}
          detail={`The person will see: ${message.trim()}${mode === "restriction" ? "\nThey can still read their chats and export their data. Only sending messages is paused." : ""}`}
          busy={busy}
          error={error}
          onConfirm={() =>
            void run(() =>
              mode === "warning"
                ? adminRepository.issueWarning(subjectUserId, "warning", message, investigationId)
                : adminRepository.applyRestriction(subjectUserId, message, choice.hours, investigationId)
            )
          }
          onCancel={() => {
            setConfirming(false);
            setError(null);
          }}
        />
      )}
      {!mode && error && (
        <p role="alert" className="px-1 text-[0.85rem] text-coral">
          {error}
        </p>
      )}
    </Block>
  );
}
