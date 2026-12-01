import { useState } from "react";
import { AVATAR_SETTINGS_MAX_LENGTH, type AvatarSettings } from "../characters/avatarSettings.repository";
import { Button } from "./Button";
import { CloseIcon } from "./icons";

interface AvatarSettingsSheetProps {
  characterName: string;
  initial: AvatarSettings;
  onSave: (settings: AvatarSettings) => Promise<void>;
  onClose: () => void;
}

const fieldClass =
  "min-h-28 w-full resize-none rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-3 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none";

/** A bottom sheet where a person tells one avatar about themselves and how to act. */
export function AvatarSettingsSheet({ characterName, initial, onSave, onClose }: AvatarSettingsSheetProps) {
  const [aboutMe, setAboutMe] = useState(initial.aboutMe);
  const [instructions, setInstructions] = useState(initial.instructions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await onSave({ aboutMe, instructions });
      onClose();
    } catch {
      setError("Couldn't save that. Check your connection and try again.");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/30" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Customize ${characterName}`}
        onClick={(event) => event.stopPropagation()}
        className="enter-rise flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[2rem] bg-[var(--glass-1-bg-fallback)] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 shadow-[0_-10px_40px_rgba(8,16,32,0.25)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-heading text-text-primary">Customize {characterName}</p>
            <p className="text-caption text-text-secondary">Only you see this. It changes how {characterName} talks to you.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-tertiary active:scale-95"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-semibold text-text-primary">About you</span>
          <textarea
            value={aboutMe}
            maxLength={AVATAR_SETTINGS_MAX_LENGTH}
            onChange={(event) => setAboutMe(event.target.value)}
            placeholder="Things they should know: your name, school, hobbies, what you are going through..."
            className={fieldClass}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-semibold text-text-primary">How {characterName} should act with you</span>
          <textarea
            value={instructions}
            maxLength={AVATAR_SETTINGS_MAX_LENGTH}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="Your commands: be more playful, keep replies short, tease me, call me boss..."
            className={fieldClass}
          />
        </label>

        {error && <p className="text-caption text-coral">{error}</p>}

        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" className="flex-1" onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
