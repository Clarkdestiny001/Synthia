import { useEffect, useMemo, useState } from "react";
import {
  isSpeechSupported,
  isVoiceAvailable,
  listVoiceChoices,
  onVoicesChanged,
  sameVoice,
  speakText,
  stopSpeaking,
  toCharacterVoice,
  type CharacterVoice,
  type VoiceChoice,
} from "../voice/speech";
import { CheckIcon, PlayIcon, StopIcon } from "./icons";

/** "wizard" sits on the create screen's own colours; "sheet" sits on a plain sheet. */
type Tone = "wizard" | "sheet";

const CLASSES: Record<Tone, { text: string; sub: string; row: string; rowOn: string; chip: string; chipOn: string; field: string; play: string }> = {
  wizard: {
    text: "h-text",
    sub: "h-sub",
    row: "h-card",
    rowOn: "h-card !border-[var(--h-accent)]",
    chip: "h-chip text-[color:var(--h-text)]",
    chipOn: "h-chip text-[color:var(--h-text)]",
    field: "h-chip text-[color:var(--h-text)]",
    play: "h-pill h-text",
  },
  sheet: {
    text: "text-text-primary",
    sub: "text-text-tertiary",
    row: "border border-[var(--glass-1-border)] bg-[var(--bg-base)]",
    rowOn: "border border-accent bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]",
    chip: "border border-[var(--glass-1-border)] text-text-primary",
    chipOn: "border border-accent text-text-primary bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]",
    field: "border border-[var(--glass-1-border)] bg-[var(--bg-base)] text-text-primary",
    play: "border border-[var(--glass-1-border)] text-text-primary",
  },
};

const QUALITY_TEXT = { premium: "Natural", enhanced: "Enhanced", standard: "Standard" } as const;
type Feel = "all" | "masculine" | "feminine";

interface VoicePickerProps {
  tone: Tone;
  /** The character's chosen voice, or null for Default. */
  value: CharacterVoice | null;
  onChange: (next: CharacterVoice | null) => void;
  /** Used in the preview sentence so the voice is heard saying the character's own name. */
  characterName?: string;
  /** Pace for the preview, from deliveryFor(), so what you hear matches how the character will sound in chat. */
  delivery?: number;
}

/**
 * Browse the voices this device really has, hear each one, and pick one for a character. "Default" is always
 * there and is the starting point: it means the person's own choice in Profile > Voice, or the best voice on
 * the device. Nothing here is mandatory.
 */
export function VoicePicker({ tone, value, onChange, characterName, delivery }: VoicePickerProps) {
  const c = CLASSES[tone];
  const [voices, setVoices] = useState<VoiceChoice[]>(listVoiceChoices);
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [accent, setAccent] = useState("all");
  const [feel, setFeel] = useState<Feel>("all");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const refresh = () => setVoices(listVoiceChoices());
    refresh();
    const stop = onVoicesChanged(refresh);
    return () => {
      stop();
      stopSpeaking();
    };
  }, []);

  const accents = useMemo(() => Array.from(new Set(voices.map((v) => v.accent))).sort((a, b) => a.localeCompare(b)), [voices]);
  const anyFeel = voices.some((v) => v.feel);

  const filtered = useMemo(
    () => voices.filter((v) => (accent === "all" || v.accent === accent) && (feel === "all" || v.feel === feel)),
    [voices, accent, feel]
  );
  const LIMIT = 12;
  const shown = showAll || accent !== "all" || feel !== "all" ? filtered : filtered.slice(0, LIMIT);

  if (!isSpeechSupported) {
    return <p className={`${c.sub} text-[0.9rem]`}>This browser can't play voices, so there is nothing to choose here. You can still create the character.</p>;
  }

  function preview(choice: VoiceChoice) {
    if (playing === choice.uri) {
      stopSpeaking();
      setPlaying(null);
      return;
    }
    setProblem(null);
    setPlaying(choice.uri);
    const who = characterName?.trim() ? `Hi, I'm ${characterName.trim()}.` : "Hi there.";
    speakText(
      `${who} This is how I sound when I talk to you. Does it feel right?`,
      () => setPlaying((current) => (current === choice.uri ? null : current)),
      () => setProblem("Nothing played. Check that your phone isn't on silent and the volume is up."),
      { voice: toCharacterVoice(choice), exact: true, delivery }
    );
  }

  const savedMissing = value !== null && !isVoiceAvailable(value) && !voices.some((v) => v.uri === value.uri);

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Voice" className="flex flex-col gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          onClick={() => onChange(null)}
          className={`flex min-h-[3.5rem] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left active:scale-[0.99] ${value === null ? c.rowOn : c.row}`}
        >
          <Radio on={value === null} tone={tone} />
          <span className="min-w-0 flex-1">
            <span className={`block text-[0.98rem] font-semibold ${c.text}`}>Default</span>
            <span className={`block text-[0.8rem] leading-snug ${c.sub}`}>Your voice from Profile, or the best one on this device</span>
          </span>
        </button>

        {savedMissing && value && (
          <div className={`rounded-2xl px-3.5 py-2.5 ${c.rowOn}`}>
            <p className={`text-[0.95rem] font-semibold ${c.text}`}>{value.name}</p>
            <p className={`text-[0.8rem] leading-snug ${c.sub}`}>Chosen for this character, but this device doesn't have it. The Default voice is used here instead.</p>
          </div>
        )}
      </div>

      {voices.length === 0 ? (
        <p className={`text-[0.85rem] leading-snug ${c.sub}`}>This device hasn't listed any voices yet. If this stays empty, check your device's speech settings. Default still works.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor={`voice-accent-${tone}`}>
              Accent or language
            </label>
            <select
              id={`voice-accent-${tone}`}
              value={accent}
              onChange={(event) => {
                setAccent(event.target.value);
                setShowAll(false);
              }}
              className={`min-h-[2.5rem] max-w-full rounded-full px-3 text-[0.85rem] font-semibold ${c.field}`}
            >
              <option value="all">All accents and languages</option>
              {accents.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {anyFeel &&
              (["all", "masculine", "feminine"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={feel === item}
                  onClick={() => setFeel(item)}
                  className={`min-h-[2.5rem] rounded-full px-3.5 text-[0.85rem] font-semibold ${feel === item ? c.chipOn : c.chip}`}
                >
                  {item === "all" ? "Any" : item === "masculine" ? "Masculine" : "Feminine"}
                </button>
              ))}
          </div>
          {anyFeel && <p className={`text-[0.75rem] leading-snug ${c.sub}`}>Masculine and feminine are only shown for well known named voices. Your device doesn't report a voice's gender, so some voices have no label. You decide which suits the character.</p>}

          <ul className="flex flex-col gap-2" aria-label="Available voices">
            {shown.map((voice) => {
              const on = value !== null && (sameVoice(value, toCharacterVoice(voice)) || value.uri === voice.uri);
              const isPlaying = playing === voice.uri;
              return (
                <li key={voice.uri} className={`flex items-center gap-2 rounded-2xl pr-2 ${on ? c.rowOn : c.row}`}>
                  <button type="button" role="radio" aria-checked={on} onClick={() => onChange(toCharacterVoice(voice))} className="flex min-h-[3.5rem] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left active:scale-[0.99]">
                    <Radio on={on} tone={tone} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[0.98rem] font-semibold ${c.text}`}>{voice.name}</span>
                      <span className={`block truncate text-[0.8rem] ${c.sub}`}>
                        {voice.accent} · {QUALITY_TEXT[voice.quality]}
                        {voice.feel ? ` · ${voice.feel === "masculine" ? "Masculine" : "Feminine"}` : ""}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => preview(voice)}
                    aria-label={isPlaying ? `Stop ${voice.name}` : `Preview ${voice.name}`}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95 ${c.play}`}
                  >
                    {isPlaying ? <StopIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
                  </button>
                </li>
              );
            })}
          </ul>

          {filtered.length === 0 && <p className={`text-[0.85rem] ${c.sub}`}>No voices match that. Try Any.</p>}
          {!showAll && accent === "all" && feel === "all" && filtered.length > LIMIT && (
            <button type="button" onClick={() => setShowAll(true)} className={`min-h-[2.75rem] rounded-full text-[0.9rem] font-semibold ${c.chip}`}>
              Show all {filtered.length} voices
            </button>
          )}
          <p className={`text-[0.75rem] leading-snug ${c.sub}`}>
            "Natural" and "Enhanced" are the best sounding ones, judged from the voice's name. On iPhone, more of them can be added in Settings, Accessibility, Spoken Content, Voices.
          </p>
        </>
      )}

      {problem && (
        <p role="alert" className="text-[0.85rem] text-coral">
          {problem}
        </p>
      )}
    </div>
  );
}

function Radio({ on, tone }: { on: boolean; tone: Tone }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
        on ? (tone === "wizard" ? "border-[var(--h-accent)] bg-[var(--h-accent)] text-white" : "border-accent bg-accent-strong text-white") : "border-[var(--glass-1-border)]"
      }`}
    >
      {on && <CheckIcon className="h-3 w-3" />}
    </span>
  );
}
