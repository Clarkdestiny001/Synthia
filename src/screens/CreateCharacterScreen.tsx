import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { EditAvatarSheet } from "../components/EditAvatarSheet";
import { CameraIcon, UserIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import { createCharacter } from "../characters/character.service";
import { deleteDraft, listDrafts, saveDraft, uploadNewAvatar, type Draft } from "../characters/draft.service";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  areaClass,
  BookIcon,
  EyeIcon,
  Field,
  inputClass,
  Pill,
  SectionCard,
  ShieldIcon,
  SparkleIcon,
  Stepper,
  TagInput,
  Toggle,
} from "../create/WizardParts";
import { ChatIcon } from "../components/icons";
import { VoicePicker } from "../components/VoicePicker";
import { deliveryFor } from "../voice/speech";
import {
  draftLabel,
  emptyData,
  firstProblem,
  hasPhrase,
  KIND_RULE,
  LIMITS,
  PACES,
  QUIRKS,
  readLocal,
  sameData,
  STAY_RULE,
  STEPS,
  TONES,
  TRAIT_SUGGESTIONS,
  toCharacterInput,
  togglePhrase,
  validateStep,
  writeLocal,
  type StepErrors,
  type WizardData,
} from "../create/wizard.logic";
import "../styles/home.css";

interface CreateCharacterScreenProps {
  onCreated: (characterId: string) => void;
  onCancel: () => void;
}

function deviceStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Six-step character wizard. Only the current step is shown; answers stay while moving back and forth. The
 * unsaved work is also kept on this device, so leaving the screen never loses it. "Save as draft" stores a
 * private draft in its own table (never a character), and "Create character" is the only thing that makes one.
 */
export function CreateCharacterScreen({ onCreated, onCancel }: CreateCharacterScreenProps) {
  const { user } = useAuth();
  const userId = user?.id ?? "";

  // Pick up unsaved work from this device once, when the screen opens.
  const restored = useRef(readLocal(deviceStorage(), userId)).current;
  const [data, setData] = useState<WizardData>(restored?.data ?? emptyData());
  const [baseline, setBaseline] = useState<WizardData>(restored?.baseline ?? emptyData());
  const [step, setStep] = useState(restored?.step ?? 0);
  const [reached, setReached] = useState(restored?.reached ?? 0);
  const [draftId, setDraftId] = useState<string | null>(restored?.draftId ?? null);
  const [errors, setErrors] = useState<StepErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(restored ? "We kept your unsaved work from last time." : null);
  const [busy, setBusy] = useState<"create" | "draft" | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [fromReview, setFromReview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const lock = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const dirty = !sameData(data, baseline);
  const info = STEPS[step];

  const done = useMemo(
    () => STEPS.map((_, index) => index < reached && Object.keys(validateStep(index, data)).length === 0),
    [reached, data]
  );

  // Keep the unsaved work on this device. A saved, unchanged draft needs no local copy.
  useEffect(() => {
    if (!userId) return;
    writeLocal(deviceStorage(), userId, dirty ? { v: 1, draftId, step, reached, data, baseline } : null);
  }, [userId, dirty, draftId, step, reached, data, baseline]);

  // Saved drafts, for resuming. Loaded once.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    listDrafts(userId)
      .then((list) => !cancelled && setDrafts(list))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  function update(patch: Partial<WizardData>) {
    setData((current) => ({ ...current, ...patch }));
    setErrors({});
    setFailure(null);
    setNotice(null);
  }

  function goTo(target: number) {
    if (target === step) return;
    if (target > step) {
      for (let index = step; index < target; index += 1) {
        const problems = validateStep(index, data);
        if (Object.keys(problems).length > 0) {
          setStep(index);
          setErrors(problems);
          return;
        }
      }
    }
    setErrors({});
    setStep(target);
    setReached((r) => Math.max(r, target));
  }

  function next() {
    const problems = validateStep(step, data);
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      return;
    }
    if (fromReview && step < 5) {
      setFromReview(false);
      goTo(5);
      return;
    }
    goTo(step + 1);
  }

  function back() {
    if (step === 0) return requestLeave();
    setFromReview(false);
    goTo(step - 1);
  }

  function edit(target: number) {
    setFromReview(true);
    goTo(target);
  }

  function requestLeave() {
    if (dirty) setConfirmLeave(true);
    else onCancel();
  }

  function resume(draft: Draft) {
    const index = Math.min(5, Math.max(0, draft.step - 1));
    setData(draft.data);
    setBaseline(draft.data);
    setDraftId(draft.id);
    setStep(index);
    setReached(index);
    setErrors({});
    setNotice(`Continuing ${draftLabel(draft.data)}.`);
  }

  async function removeDraft(id: string) {
    if (!userId) return;
    try {
      await deleteDraft(userId, id);
      setDrafts((list) => list.filter((d) => d.id !== id));
      if (draftId === id) {
        setDraftId(null);
        setBaseline(emptyData());
      }
    } catch {
      setFailure("We couldn't delete that draft. Please try again.");
    }
    setConfirmDelete(null);
  }

  async function handleSaveDraft(): Promise<boolean> {
    if (!userId || lock.current) return false;
    lock.current = true;
    setBusy("draft");
    setFailure(null);
    try {
      const saved = await saveDraft(userId, { id: draftId, data, step: step + 1 });
      setDraftId(saved.id);
      setBaseline(data);
      setDrafts((list) => [saved, ...list.filter((d) => d.id !== saved.id)]);
      setNotice("Draft saved. You can finish it any time from the Create tab.");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : (error as { message?: string })?.message ?? "";
      setFailure(
        message.includes("draft_limit")
          ? "You already have 20 drafts. Finish or delete one first."
          : "We couldn't save your draft. Check your connection and try again."
      );
      return false;
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  async function handleCreate() {
    if (!userId || lock.current) return;
    const problem = firstProblem(data);
    if (problem) {
      setStep(problem.step);
      setErrors(problem.errors);
      return;
    }
    lock.current = true;
    setBusy("create");
    setFailure(null);
    try {
      const character = await createCharacter(userId, toCharacterInput(data));
      writeLocal(deviceStorage(), userId, null);
      if (draftId) {
        // The character exists now, so its draft is finished. Retry once; a leftover draft is harmless.
        await deleteDraft(userId, draftId).catch(() => deleteDraft(userId, draftId).catch(() => undefined));
      }
      onCreated(character.id);
    } catch {
      setFailure("We couldn't create your character. Your answers are safe, so check your connection and try again.");
      lock.current = false;
      setBusy(null);
    }
  }

  // The picture sheet works on a stand-in character, because the real one does not exist yet.
  const stand: CharacterPreview = {
    id: "new",
    name: data.name.trim() || "your character",
    tagline: "",
    tag: "",
    hue: 250,
    motif: "spark",
    avatarUrl: data.avatarUrl.trim() || undefined,
  };

  const traitPills = [...TRAIT_SUGGESTIONS, ...data.traits.filter((t) => !TRAIT_SUGGESTIONS.some((s) => s.toLowerCase() === t.toLowerCase()))];
  const customRules = data.rules.filter((r) => r !== STAY_RULE && r !== KIND_RULE);
  const lastStep = step === STEPS.length - 1;

  function toggleTrait(trait: string) {
    const has = data.traits.some((t) => t.toLowerCase() === trait.toLowerCase());
    if (has) update({ traits: data.traits.filter((t) => t.toLowerCase() !== trait.toLowerCase()) });
    else if (data.traits.length < LIMITS.traits) update({ traits: [...data.traits, trait] });
  }

  const [traitDraft, setTraitDraft] = useState("");
  function addCustomTrait() {
    const text = traitDraft.trim().slice(0, LIMITS.trait);
    if (text && !data.traits.some((t) => t.toLowerCase() === text.toLowerCase()) && data.traits.length < LIMITS.traits) update({ traits: [...data.traits, text] });
    setTraitDraft("");
  }

  function setRule(rule: string, on: boolean) {
    update({ rules: on ? (data.rules.includes(rule) ? data.rules : [rule, ...data.rules]) : data.rules.filter((r) => r !== rule) });
  }

  const dash = <span className="h-sub">Not added</span>;

  return (
    <div className="home-root">
      <div className="home-scene" aria-hidden="true" />
      <div className="enter-rise mx-auto flex max-w-xl flex-col gap-5 px-4 pb-44 pt-4 sm:px-8">
        <div className="flex items-center justify-between">
          <button type="button" onClick={requestLeave} className="h-sub rounded-full px-1 py-1 text-[0.95rem] font-semibold active:opacity-70">
            Cancel
          </button>
          {dirty && <span className="h-sub text-[0.8rem]">Unsaved changes</span>}
        </div>

        <Stepper step={step} reached={reached} done={done} onGo={goTo} />

        <div className="flex flex-col items-center gap-1.5 text-center">
          <h1 ref={headingRef} tabIndex={-1} className="h-text text-[2rem] font-bold leading-tight focus:outline-none">
            {info.title}
          </h1>
          <p className="h-accent text-[0.8rem] font-semibold uppercase tracking-wider">
            Step {step + 1} of {STEPS.length} · {info.label}
          </p>
          <p className="h-sub text-[1rem]">{info.subtitle}</p>
        </div>

        {notice && (
          <p role="status" className="h-card rounded-2xl px-4 py-2.5 text-center text-[0.9rem] font-medium text-[color:var(--h-text)]">
            {notice}
          </p>
        )}

        {step === 0 && !draftId && drafts.length > 0 && !dirty && (
          <div className="flex flex-col gap-2" aria-label="Saved drafts">
            <p className="h-accent text-[0.95rem] font-semibold">Continue a draft</p>
            {drafts.slice(0, 5).map((draft) => (
              <div key={draft.id} className="h-card flex items-center gap-3 rounded-[1.25rem] p-2.5 pr-3">
                <button type="button" onClick={() => resume(draft)} className="flex min-w-0 flex-1 items-center gap-3 text-left active:opacity-80">
                  <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                    <CharacterPortrait id={draft.id} name={draftLabel(draft.data)} hue={250} motif="spark" imageUrl={draft.data.avatarUrl || undefined} size="fill" />
                  </span>
                  <span className="min-w-0">
                    <span className="h-text block truncate text-[1rem] font-semibold">{draftLabel(draft.data)}</span>
                    <span className="h-sub block text-[0.8rem]">
                      Step {draft.step} of 6 · {ago(draft.updatedAt)}
                    </span>
                  </span>
                </button>
                {confirmDelete === draft.id ? (
                  <button type="button" onClick={() => void removeDraft(draft.id)} className="shrink-0 rounded-full px-3 py-1.5 text-[0.85rem] font-semibold text-[#c2412d] dark:text-[#ff8a75]">
                    Delete it?
                  </button>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(draft.id)} aria-label={`Delete draft ${draftLabel(draft.data)}`} className="h-sub shrink-0 rounded-full px-3 py-1.5 text-[0.85rem] font-semibold active:opacity-70">
                    Delete
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* STEP 1: IDENTITY */}
        {step === 0 && (
          <SectionCard icon={<UserIcon className="h-5 w-5" />} title="1. Identity">
            <div className="flex justify-center">
              <button type="button" onClick={() => setPickingAvatar(true)} aria-label="Choose a picture" className="relative h-40 w-40 active:scale-[0.98]">
                <span className="block h-full w-full overflow-hidden rounded-full border-2 border-[var(--h-line)] shadow-[0_0_40px_rgba(139,108,255,0.35)]">
                  <CharacterPortrait id="new" name={stand.name} hue={250} motif="spark" imageUrl={stand.avatarUrl} size="fill" />
                </span>
                <span className="absolute bottom-1 right-1 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--h-btn)] text-white shadow-lg">
                  <CameraIcon className="h-5 w-5" />
                </span>
              </button>
            </div>
            <Field id="wiz-name" label="Their name" error={errors.name}>
              <input
                id="wiz-name"
                value={data.name}
                maxLength={LIMITS.name + 20}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="What should we call them?"
                autoComplete="off"
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? "wiz-name-error" : undefined}
                className={inputClass}
              />
            </Field>
            <Field id="wiz-url" label="Avatar image URL (optional)" error={errors.avatarUrl}>
              <input
                id="wiz-url"
                value={data.avatarUrl}
                onChange={(event) => update({ avatarUrl: event.target.value })}
                placeholder="https://..."
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                aria-invalid={!!errors.avatarUrl}
                aria-describedby={errors.avatarUrl ? "wiz-url-error" : undefined}
                className={inputClass}
              />
            </Field>
          </SectionCard>
        )}

        {/* STEP 2: PERSONALITY */}
        {step === 1 && (
          <>
            <SectionCard icon={<SparkleIcon className="h-5 w-5" />} title="2. Personality">
              <Field id="wiz-trait" label="Personality traits" error={errors.traits} hint={`${data.traits.length} of ${LIMITS.traits} chosen`}>
                <div className="flex gap-2">
                  <input
                    id="wiz-trait"
                    value={traitDraft}
                    maxLength={LIMITS.trait}
                    onChange={(event) => setTraitDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === ",") {
                        event.preventDefault();
                        addCustomTrait();
                      }
                    }}
                    onBlur={addCustomTrait}
                    enterKeyHint="done"
                    placeholder="Curious, warm, playful..."
                    className={inputClass}
                  />
                  <button type="button" onClick={addCustomTrait} disabled={!traitDraft.trim()} className="h-btn shrink-0 rounded-full px-5 text-[0.95rem] font-semibold active:scale-95 disabled:opacity-40">
                    Add
                  </button>
                </div>
              </Field>
              <div className="flex flex-wrap gap-2.5" role="group" aria-label="Suggested traits">
                {traitPills.map((trait) => (
                  <Pill key={trait} label={trait} on={data.traits.some((t) => t.toLowerCase() === trait.toLowerCase())} onClick={() => toggleTrait(trait)} />
                ))}
              </div>
            </SectionCard>
            <SectionCard icon={<SparkleIcon className="h-5 w-5" />} title="Temperament">
              <Field id="wiz-temper" label="Their general mood" error={errors.temperament} hint="For example: calm, encouraging">
                <input id="wiz-temper" value={data.temperament} onChange={(event) => update({ temperament: event.target.value })} placeholder="Calm, encouraging" className={inputClass} />
              </Field>
            </SectionCard>
          </>
        )}

        {/* STEP 3: COMMUNICATION */}
        {step === 2 && (
          <SectionCard icon={<ChatIcon className="h-5 w-5" />} title="3. Communication">
            <Field id="wiz-style" label="Speaking style" error={errors.speakingStyle} hint={`${data.speakingStyle.length} / ${LIMITS.speakingStyle}`}>
              <textarea
                id="wiz-style"
                rows={5}
                value={data.speakingStyle}
                maxLength={LIMITS.speakingStyle}
                onChange={(event) => update({ speakingStyle: event.target.value })}
                placeholder="Warm, slow, a little playful. Uses gentle humour, asks thoughtful questions."
                className={areaClass}
              />
            </Field>
            {[
              { title: "Tone", items: TONES },
              { title: "Pace", items: PACES },
              { title: "Quirks", items: QUIRKS },
            ].map((group) => (
              <div key={group.title} className="flex flex-col gap-2">
                <p className="h-sub text-[0.9rem] font-semibold">{group.title}</p>
                <div className="flex flex-wrap gap-2.5" role="group" aria-label={group.title}>
                  {group.items.map((item) => (
                    <Pill
                      key={item.phrase}
                      label={group.title === "Quirks" ? item.label : `${group.title}: ${item.label}`}
                      on={hasPhrase(data.speakingStyle, item.phrase)}
                      onClick={() =>
                        update({ speakingStyle: togglePhrase(data.speakingStyle, item.phrase, group.title === "Quirks" ? [] : group.items.map((i) => i.phrase)) })
                      }
                    />
                  ))}
                </div>
              </div>
            ))}
            <p className="h-sub text-[0.8rem]">Tapping an option writes it into the speaking style above, so you can still edit the words.</p>

            <div className="flex flex-col gap-2 border-t border-[var(--h-line)] pt-4">
              <p className="h-text text-[1rem] font-semibold">Voice</p>
              <p className="h-sub text-[0.85rem] leading-snug">
                Optional. Pick how {data.name.trim() || "your character"} sounds when read aloud, or leave it on Default. You can change it later from their profile.
              </p>
              <VoicePicker
                tone="wizard"
                value={data.voice}
                onChange={(voice) => update({ voice })}
                characterName={data.name}
                delivery={deliveryFor({ traits: data.traits, temperament: data.temperament, speakingStyle: data.speakingStyle })}
              />
            </div>
          </SectionCard>
        )}

        {/* STEP 4: BACKGROUND */}
        {step === 3 && (
          <SectionCard icon={<BookIcon className="h-5 w-5" />} title="4. Background">
            <Field id="wiz-story" label="Backstory" error={errors.backstory}>
              <textarea
                id="wiz-story"
                rows={11}
                value={data.backstory}
                maxLength={LIMITS.backstory}
                onChange={(event) => update({ backstory: event.target.value })}
                placeholder="Who they are, where they grew up, what they dream about."
                className={`${areaClass} min-h-[16rem]`}
              />
            </Field>
            <p className="h-sub -mt-2 text-right text-[0.85rem]" aria-live="polite">
              {data.backstory.length} / {LIMITS.backstory}
            </p>
          </SectionCard>
        )}

        {/* STEP 5: BEHAVIOUR */}
        {step === 4 && (
          <SectionCard icon={<ShieldIcon className="h-5 w-5" />} title="5. Behaviour">
            <Field id="wiz-rule" label="Behavioural rules" error={errors.rules} hint="Add anything they should always or never do. Enter adds it.">
              <TagInput id="wiz-rule" values={customRules} onChange={(next) => update({ rules: [...data.rules.filter((r) => r === STAY_RULE || r === KIND_RULE), ...next] })} placeholder="Never breaks character, avoids giving medical advice" max={LIMITS.rules - 2} maxEach={LIMITS.rule} />
            </Field>
            <div className="flex flex-col gap-3">
              <Toggle label="Stay in character" hint="Adds the rule: Always stay in character" on={data.rules.includes(STAY_RULE)} onChange={(on) => setRule(STAY_RULE, on)} />
              <Toggle label="Keep it kind" hint="Adds the rule: Keep it kind and respectful" on={data.rules.includes(KIND_RULE)} onChange={(on) => setRule(KIND_RULE, on)} />
            </div>
          </SectionCard>
        )}

        {/* STEP 6: REVIEW AND VISIBILITY */}
        {lastStep && (
          <>
            <SectionCard icon={<EyeIcon className="h-5 w-5" />} title="Review your character">
              <div className="flex items-center gap-4">
                <span className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-[var(--h-line)]">
                  <CharacterPortrait id="new" name={stand.name} hue={250} motif="spark" imageUrl={stand.avatarUrl} size="fill" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="h-sub text-[0.85rem]">Name</p>
                  <p className="h-text break-words text-[1.5rem] font-bold leading-tight">{data.name.trim() || dash}</p>
                </div>
                <button type="button" onClick={() => edit(0)} aria-label="Edit name and picture" className="h-accent shrink-0 text-[0.95rem] font-semibold underline underline-offset-4">
                  Edit
                </button>
              </div>
              {[
                { label: "Traits", index: 1, body: data.traits.length ? <span className="flex flex-wrap gap-1.5">{data.traits.map((t) => <span key={t} className="rounded-full bg-[var(--h-btn)] px-3 py-1 text-[0.85rem] font-semibold text-white">{t}</span>)}</span> : dash },
                { label: "Temperament", index: 1, body: data.temperament.trim() || dash },
                { label: "Speaking style", index: 2, body: data.speakingStyle.trim() || dash },
                { label: "Voice", index: 2, body: data.voice ? data.voice.name : "Default" },
                { label: "Backstory", index: 3, body: data.backstory.trim() ? <span className="line-clamp-4">{data.backstory.trim()}</span> : dash },
                { label: "Behaviour rules", index: 4, body: data.rules.length ? <span className="flex flex-col gap-0.5">{data.rules.map((r) => <span key={r}>{r}</span>)}</span> : dash },
              ].map((row) => (
                <div key={row.label} className="flex items-start gap-3 border-t border-[var(--h-line)] pt-4">
                  <div className="min-w-0 flex-1">
                    <p className="h-accent text-[0.9rem] font-semibold">{row.label}</p>
                    <div className="h-text mt-1 break-words text-[0.95rem]">{row.body}</div>
                  </div>
                  <button type="button" onClick={() => edit(row.index)} aria-label={`Edit ${row.label.toLowerCase()}`} className="h-accent flex shrink-0 items-center gap-1 text-[0.95rem] font-semibold underline underline-offset-4">
                    Edit
                    <ArrowRightIcon className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </SectionCard>

            <section aria-label="Visibility" className="flex flex-col gap-3">
              <h2 className="h-text flex items-center justify-center gap-2 text-[1.25rem] font-bold">
                <ShieldIcon className="h-5 w-5" />
                Visibility
              </h2>
              <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Who can see this character">
                {(
                  [
                    { value: "private", title: "Private", hint: "Only you can chat & edit" },
                    { value: "public", title: "Public", hint: "Shareable to the community" },
                  ] as const
                ).map((option) => {
                  const on = data.visibility === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => update({ visibility: option.value })}
                      className={`flex min-h-[8.5rem] flex-col items-center justify-center gap-1.5 rounded-[1.5rem] border px-3 py-4 text-center transition duration-fast ease-out active:scale-[0.98] ${
                        on ? "border-transparent bg-[var(--h-btn)] text-white" : "h-card text-[color:var(--h-text)]"
                      }`}
                    >
                      <span className="text-[1.25rem] font-bold">{option.title}</span>
                      <span className={`text-[0.85rem] ${on ? "text-white/85" : "h-sub"}`}>{option.hint}</span>
                    </button>
                  );
                })}
              </div>
              {data.visibility === "public" && (
                <p className="h-sub text-center text-[0.85rem]">
                  Public characters appear in Discover for everyone.{data.traits.length === 0 && !data.backstory.trim() ? " They look best with a few traits or a short story." : ""}
                </p>
              )}
            </section>
          </>
        )}

        {failure && (
          <p role="alert" className="rounded-2xl bg-[#fdecea] px-4 py-3 text-[0.9rem] text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
            {failure}
          </p>
        )}

        <div className="flex gap-3">
          <button type="button" onClick={back} disabled={busy !== null} className="h-card flex shrink-0 items-center justify-center gap-2 rounded-full px-6 py-4 text-[1.05rem] font-semibold text-[color:var(--h-text)] active:scale-95 disabled:opacity-50">
            <ArrowLeftIcon className="h-5 w-5" />
            Back
          </button>
          {lastStep ? (
            <button type="button" onClick={() => void handleCreate()} disabled={busy !== null} className="h-btn flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-6 py-4 text-[1.05rem] font-bold active:scale-[0.98] disabled:opacity-60">
              {busy === "create" ? "Creating..." : "Create character"}
              {busy !== "create" && <ArrowRightIcon className="h-5 w-5" />}
            </button>
          ) : (
            <button type="button" onClick={next} className="h-btn flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-6 py-4 text-[1.05rem] font-bold active:scale-[0.98]">
              {fromReview ? "Back to review" : step === 4 ? "Review" : "Next"}
              <ArrowRightIcon className="h-5 w-5" />
            </button>
          )}
        </div>

        {step === 0 && !data.avatarUrl.trim() && (
          <button type="button" onClick={next} className="h-accent -mt-2 self-center rounded-full px-4 py-1 text-[0.95rem] font-semibold underline underline-offset-4 active:opacity-70">
            Skip for now
          </button>
        )}

        {lastStep && (
          <button type="button" onClick={() => void handleSaveDraft()} disabled={busy !== null} className="h-card -mt-1 flex items-center justify-center rounded-full px-6 py-3.5 text-[1rem] font-semibold text-[color:var(--h-text)] active:scale-[0.98] disabled:opacity-60">
            {busy === "draft" ? "Saving draft..." : draftId && !dirty ? "Draft saved" : "Save as draft"}
          </button>
        )}
      </div>

      {pickingAvatar && (
        <EditAvatarSheet
          userId={userId}
          character={stand}
          title="Choose a picture"
          confirmLabel="Use this picture"
          choose={async (choice) => {
            const url = choice.kind === "url" ? choice.url : await uploadNewAvatar(userId, choice.blob);
            return { ...stand, avatarUrl: url };
          }}
          onSaved={(picked) => {
            update({ avatarUrl: picked.avatarUrl ?? "" });
            setPickingAvatar(false);
          }}
          onClose={() => setPickingAvatar(false)}
        />
      )}

      {confirmLeave && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <button type="button" aria-label="Keep editing" onClick={() => setConfirmLeave(false)} className="absolute inset-0 cursor-default bg-black/50" />
          <div role="dialog" aria-label="Leave without finishing" className="enter-rise relative flex w-full max-w-xl flex-col gap-3 rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5 shadow-[0_-12px_40px_var(--shadow-color)]">
            <p className="text-body font-semibold text-text-primary">Leave without finishing?</p>
            <p className="text-caption text-text-secondary">Save what you have as a draft, or throw it away.</p>
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                if (await handleSaveDraft()) {
                  writeLocal(deviceStorage(), userId, null);
                  setConfirmLeave(false);
                  onCancel();
                } else setConfirmLeave(false);
              }}
              className="rounded-full bg-accent-strong px-4 py-3 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-60"
            >
              {busy === "draft" ? "Saving..." : "Save as draft and leave"}
            </button>
            <button
              type="button"
              onClick={() => {
                writeLocal(deviceStorage(), userId, null);
                onCancel();
              }}
              className="rounded-full border border-[var(--glass-1-border)] px-4 py-3 text-caption font-semibold text-text-primary active:scale-[0.98]"
            >
              Discard changes
            </button>
            <button type="button" onClick={() => setConfirmLeave(false)} className="rounded-full px-4 py-2.5 text-caption font-semibold text-text-secondary active:scale-[0.98]">
              Keep editing
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
