import { useState, type FormEvent, type KeyboardEvent } from "react";
import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { useAuth } from "../auth/AuthProvider";
import { createCharacter } from "../characters/character.service";

interface CreateCharacterScreenProps {
  onCreated: (characterId: string) => void;
  onCancel: () => void;
}

function ChipField({
  label,
  placeholder,
  values,
  onChange,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function commit() {
    const trimmed = draft.trim();
    if (trimmed && !values.includes(trimmed)) {
      onChange([...values, trimmed]);
    }
    setDraft("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && draft === "" && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption font-medium text-text-tertiary">{label}</p>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-3 py-2">
        {values.map((value) => (
          <span
            key={value}
            className="flex items-center gap-1 rounded-full bg-accent/12 px-2.5 py-1 text-caption font-medium text-accent-strong"
          >
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== value))}
              aria-label={`Remove ${value}`}
              className="text-accent-strong/70 hover:text-accent-strong"
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={commit}
          placeholder={values.length === 0 ? placeholder : ""}
          className="min-w-[6rem] flex-1 bg-transparent text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
        />
      </div>
    </div>
  );
}

/**
 * The real /create experience. On submit this calls character.service
 * directly (never the Supabase client) and hands the new character's id
 * back to App, which navigates to its profile — the same profile every
 * other character uses.
 */
export function CreateCharacterScreen({ onCreated, onCancel }: CreateCharacterScreenProps) {
  const { user } = useAuth();

  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [traits, setTraits] = useState<string[]>([]);
  const [speakingStyle, setSpeakingStyle] = useState("");
  const [temperament, setTemperament] = useState("");
  const [backstory, setBackstory] = useState("");
  const [behavioralRules, setBehavioralRules] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const previewHue = 205;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!user) {
      setError("You need to be signed in to create a character.");
      setStatus("error");
      return;
    }
    if (!name.trim()) return;

    setStatus("saving");
    try {
      const character = await createCharacter(user.id, {
        name: name.trim(),
        avatarUrl: avatarUrl.trim() || undefined,
        visibility,
        traits,
        speakingStyle: speakingStyle.trim() || undefined,
        temperament: temperament.trim() || undefined,
        backstory: backstory.trim() || undefined,
        behavioralRules,
      });
      onCreated(character.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong creating that character.");
      setStatus("error");
    }
  }

  return (
    <div className="atmosphere min-h-dvh">
      <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <button type="button" onClick={onCancel} className="text-caption font-medium text-text-tertiary">
            Cancel
          </button>
          <p className="text-caption font-semibold text-text-primary">New character</p>
          <span className="w-12" aria-hidden="true" />
        </div>
      </header>

      <form onSubmit={handleSubmit} className="mx-auto flex max-w-xl flex-col gap-6 px-4 pb-16 pt-6 sm:px-8">
        {/* Name + avatar preview, up top — this is a person, not a record */}
        <div className="flex flex-col items-center gap-3">
          <CharacterPortrait
            id="__draft__"
            name={name || "New character"}
            hue={previewHue}
            motif="spark"
            imageUrl={avatarUrl.trim() || undefined}
            size="hero"
          />
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Their name"
            required
            className="w-full max-w-xs rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-center text-[1.125rem] font-semibold text-text-primary placeholder:text-text-tertiary focus:outline-none"
          />
          <input
            value={avatarUrl}
            onChange={(event) => setAvatarUrl(event.target.value)}
            placeholder="Avatar image URL (optional)"
            className="w-full max-w-xs rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2 text-center text-caption text-text-primary placeholder:text-text-tertiary focus:outline-none"
          />
        </div>

        <GlassPanel level={1} className="flex flex-col gap-5">
          <ChipField
            label="Personality traits"
            placeholder="Curious, warm, playful..."
            values={traits}
            onChange={setTraits}
          />

          <div className="flex flex-col gap-2">
            <label className="text-caption font-medium text-text-tertiary" htmlFor="speakingStyle">
              Speaking style
            </label>
            <input
              id="speakingStyle"
              value={speakingStyle}
              onChange={(event) => setSpeakingStyle(event.target.value)}
              placeholder="How they talk — pace, tone, quirks"
              className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-caption font-medium text-text-tertiary" htmlFor="temperament">
              Temperament
            </label>
            <input
              id="temperament"
              value={temperament}
              onChange={(event) => setTemperament(event.target.value)}
              placeholder="Their general disposition"
              className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-caption font-medium text-text-tertiary" htmlFor="backstory">
              Backstory
            </label>
            <textarea
              id="backstory"
              value={backstory}
              onChange={(event) => setBackstory(event.target.value)}
              placeholder="Who they are, in a paragraph or two"
              rows={4}
              className="resize-none rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] leading-relaxed text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />
          </div>

          <ChipField
            label="Behavioral rules"
            placeholder="Never breaks character, avoids giving advice..."
            values={behavioralRules}
            onChange={setBehavioralRules}
          />
        </GlassPanel>

        {/* Visibility — a plain two-way toggle, not a settings table */}
        <div className="flex flex-col gap-2">
          <p className="text-caption font-medium text-text-tertiary">Visibility</p>
          <div className="flex gap-2">
            {(["private", "public"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setVisibility(option)}
                className={`flex-1 rounded-full px-4 py-2.5 text-body font-medium capitalize transition duration-fast ease-out ${
                  visibility === option
                    ? "bg-accent text-white"
                    : "border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] text-text-secondary"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {status === "error" && error && <p className="text-caption text-coral">{error}</p>}

        <Button
          type="submit"
          variant="primary"
          disabled={!name.trim() || status === "saving"}
          className="w-full !py-3.5 text-body"
        >
          {status === "saving" ? "Creating..." : "Create character"}
        </Button>
      </form>
    </div>
  );
}
