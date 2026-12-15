import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { CARTESIA_VOICES, cartesiaUri } from "../voice/cartesiaVoices";
import { sameVoice, speakText, stopSpeaking, type CharacterVoice, type SpeechProblem } from "../voice/speech";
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

interface VoicePickerProps {
  tone: Tone;
  /** The voice the creator picked, or null for Default. */
  value: CharacterVoice | null;
  onChange: (next: CharacterVoice | null) => void;
  /** The voice Default means right now (it follows the character's gender). Shown on the Default row. */
  defaultVoice: CharacterVoice | null;
  /** Used in the preview sentence so the voice is heard saying the character's own name. */
  characterName?: string;
  /** Pace for the preview, from deliveryFor(), so what you hear matches how the character will sound in chat. */
  delivery?: number;
}

/**
 * Pick one of Synthia's voices for a character and hear it. "Default" follows the character's gender and is the
 * starting point. Only the two Cartesia voices exist here: there is no device voice list.
 */
export function VoicePicker({ tone, value, onChange, defaultVoice, characterName, delivery }: VoicePickerProps) {
  const { t } = useT();
  const c = CLASSES[tone];
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);

  useEffect(() => () => stopSpeaking(), []);

  function preview(uri: string, name: string, lang: string) {
    if (playing === uri) {
      stopSpeaking();
      setPlaying(null);
      return;
    }
    setProblem(null);
    setRetry(null);
    setPlaying(uri);
    // The spoken sample stays in English: it is a sound check, not interface text.
    const who = characterName?.trim() ? `Hi, I'm ${characterName.trim()}.` : "Hi there.";
    speakText(
      `${who} This is how I sound when I talk to you. Does it feel right?`,
      () => setPlaying((current) => (current === uri ? null : current)),
      (reason) => {
        setProblem(reason);
        setRetry(() => () => preview(uri, name, lang));
      },
      { voice: { uri, name, lang }, delivery }
    );
  }

  const row = (key: string, selected: boolean, label: string, detail: string | null, onPick: () => void, play?: { uri: string; name: string; lang: string }) => {
    const isPlaying = play ? playing === play.uri : false;
    return (
      <li key={key} className={`flex items-center gap-2 rounded-2xl pe-2 ${selected ? c.rowOn : c.row}`}>
        <button type="button" role="radio" aria-checked={selected} onClick={onPick} className="flex min-h-[3.5rem] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3.5 py-2.5 text-start active:scale-[0.99]">
          <Radio on={selected} tone={tone} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[0.98rem] font-semibold ${c.text}`}>{label}</span>
            {detail && <span className={`block truncate text-[0.8rem] ${c.sub}`}>{detail}</span>}
          </span>
        </button>
        {play && (
          <button
            type="button"
            onClick={() => preview(play.uri, play.name, play.lang)}
            aria-label={isPlaying ? t("voice.picker.stop", { name: play.name }) : t("voice.picker.preview", { name: play.name })}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95 ${c.play}`}
          >
            {isPlaying ? <StopIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <ul role="radiogroup" aria-label={t("create.voice.title")} className="flex flex-col gap-2">
        {defaultVoice && row("default", value === null, t("common.default"), defaultVoice.name, () => onChange(null), defaultVoice)}
        {CARTESIA_VOICES.map((voice) => {
          const uri = cartesiaUri(voice.id);
          const mine: CharacterVoice = { uri, name: voice.name, lang: voice.lang };
          return row(uri, value !== null && sameVoice(value, mine), voice.name, voice.feel === "feminine" ? t("gender.female") : t("gender.male"), () => onChange(mine), mine);
        })}
      </ul>
      {problem && (
        <p role="alert" className="flex items-center gap-2 text-[0.85rem] text-coral">
          <span>{problem === "novoice" ? t("speech.err.noVoice") : problem === "language" ? t("speech.err.language") : problem === "limit" || problem === "credits" ? t("speech.err.busy") : t("speech.err.failed")}</span>
          {retry && (
            <button type="button" onClick={retry} className="font-semibold underline">
              {t("common.retry")}
            </button>
          )}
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
