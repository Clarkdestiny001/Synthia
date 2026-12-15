import { useState } from "react";
import { useT } from "../i18n";
import { changeCharacterVoiceProfile } from "../characters/character.service";
import type { CharacterPreview } from "../data/characters";
import { defaultVoiceFor, findCartesiaVoice } from "../voice/cartesiaVoices";
import { GENDERS, type Gender } from "../voice/voiceTypes";
import { deliveryFor, getDeviceCharacterVoice, sameVoice, setDeviceCharacterVoice, stopSpeaking, type CharacterVoice } from "../voice/speech";
import { VoicePicker } from "./VoicePicker";

interface EditVoiceSheetProps {
  /** Present only when the person owns the character. Then the voice is saved on the character itself. */
  ownerId?: string;
  character: CharacterPreview;
  onClose: () => void;
  /** Called with the updated character after an owner saves, so every screen shows the change. */
  onSaved: (updated: CharacterPreview) => void;
}

/**
 * Change one character's voice. Owners save it on the character (it follows the character everywhere). For a
 * character someone else made, or Synthia, the choice is saved on this device only, for this character only.
 * Either way no other character's voice changes.
 */
export function EditVoiceSheet({ ownerId, character, onClose, onSaved }: EditVoiceSheetProps) {
  const { t } = useT();
  const onDevice = !ownerId;
  // Only a voice from Synthia's own list counts as a choice. Anything older is treated as Default.
  const saved = character.voice && findCartesiaVoice(character.voice.uri) ? character.voice : null;
  const start = onDevice ? getDeviceCharacterVoice(character.id) : saved;
  const startGender: Gender = character.gender ?? "unspecified";
  const [value, setValue] = useState<CharacterVoice | null>(start);
  const [gender, setGender] = useState<Gender>(startGender);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = !sameVoice(value, start) || gender !== startGender;
  const genderLabel = (g: Gender) => t(g === "female" ? "gender.female" : g === "male" ? "gender.male" : g === "non_binary" ? "gender.nonBinary" : "gender.unspecified");

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (onDevice) {
        setDeviceCharacterVoice(character.id, value);
        stopSpeaking();
        onClose();
      } else {
        const updated = await changeCharacterVoiceProfile(ownerId, character, gender, value);
        stopSpeaking();
        onSaved(updated);
      }
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : (caught as { message?: string })?.message ?? "";
      setError(/voice/i.test(text) && /column|schema/i.test(text) ? t("voice.sheet.errColumn") : t("voice.sheet.errSave"));
    }
    setBusy(false);
  }

  function close() {
    stopSpeaking();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label={t("common.cancel")} onClick={busy ? undefined : close} className="absolute inset-0 cursor-default bg-black/50" />
      <div
        role="dialog"
        aria-label={t("voice.sheet.title", { name: character.name })}
        className="enter-rise relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <p className="flex-1 text-body font-semibold text-text-primary">{t("voice.sheet.title", { name: character.name })}</p>
          <button type="button" onClick={close} disabled={busy} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95 disabled:opacity-50">
            {t("common.cancel")}
          </button>
        </div>
        {!onDevice && (
          <div role="radiogroup" aria-label={t("create.gender.title")} className="flex flex-wrap gap-2">
            {GENDERS.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={gender === g}
                onClick={() => setGender(g)}
                className={`min-h-[2.5rem] rounded-full border px-4 text-[0.9rem] font-semibold active:scale-95 ${gender === g ? "border-accent-strong bg-accent-strong text-white" : "border-[var(--glass-1-border)] text-text-secondary"}`}
              >
                {genderLabel(g)}
              </button>
            ))}
          </div>
        )}
        <VoicePicker
          tone="sheet"
          value={value}
          onChange={setValue}
          defaultVoice={defaultVoiceFor(gender)}
          characterName={character.name}
          delivery={deliveryFor({ traits: character.traits, temperament: character.temperament, speakingStyle: character.speakingStyle })}
        />
        {error && (
          <p role="alert" className="text-[0.85rem] text-coral">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy || !changed}
          onClick={() => void save()}
          className="flex min-h-[3rem] items-center justify-center rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white active:scale-[0.98] disabled:opacity-40"
        >
          {busy ? t("common.saving") : changed ? t("voice.sheet.save") : t("voice.sheet.saved")}
        </button>
      </div>
    </div>
  );
}
