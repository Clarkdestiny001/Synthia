import { useEffect, useState } from "react";
import { PlayIcon, StopIcon } from "../../components/icons";
import {
  VOICE_RATES,
  getPreferredVoiceUri,
  getVoiceRate,
  isSpeechSupported,
  listVoiceChoices,
  onVoicesChanged,
  setPreferredVoiceUri,
  setVoiceRate,
  speakText,
  stopSpeaking,
  type VoiceChoice,
  type VoiceRate,
} from "../../voice/speech";
import { InfoCard, OptionGrid, Section } from "./ui";

/** Speed and voice for "read aloud" in chats. Both are applied by the speech layer and saved on this device. */
export function VoicePage() {
  const [rate, setRate] = useState<VoiceRate>(getVoiceRate);
  const [voices, setVoices] = useState<VoiceChoice[]>(listVoiceChoices);
  const [chosen, setChosen] = useState<string | null>(getPreferredVoiceUri);
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    const refresh = () => setVoices(listVoiceChoices());
    refresh();
    const stop = onVoicesChanged(refresh);
    return () => {
      stop();
      stopSpeaking();
    };
  }, []);

  if (!isSpeechSupported) {
    return (
      <InfoCard title="Voice isn't available here">
        <p>This browser can't read text aloud, so there is nothing to set. Try Chrome or Safari on your phone.</p>
      </InfoCard>
    );
  }

  function test() {
    if (playing) {
      stopSpeaking();
      setPlaying(false);
      return;
    }
    setProblem(false);
    setPlaying(true);
    speakText(
      "Hi, this is how I will sound when I read a message to you.",
      () => setPlaying(false),
      () => setProblem(true)
    );
  }

  const selected = chosen && voices.some((voice) => voice.uri === chosen) ? chosen : null;

  return (
    <>
      <Section title="Speed" hint="How fast replies are read aloud. Saved on this device.">
        <OptionGrid
          label="Speech speed"
          value={rate}
          onChange={(next) => {
            setRate(next);
            setVoiceRate(next);
          }}
          options={VOICE_RATES.map((item) => ({ value: item.value, label: item.label }))}
        />
      </Section>

      <Section title="Voice" hint="Your default voice for every character. A voice chosen for a specific character overrides it. Voices come from your device, so the list is different on every phone.">
        <div role="radiogroup" aria-label="Voice">
          <VoiceRow label="Device default" detail="Picks a natural voice for you" active={selected === null} onPick={() => { setChosen(null); setPreferredVoiceUri(null); }} />
          {voices.map((voice) => (
            <VoiceRow
              key={voice.uri}
              label={voice.name}
              detail={`${voice.accent} · ${voice.quality === "premium" ? "Natural" : voice.quality === "enhanced" ? "Enhanced" : "Standard"}`}
              active={selected === voice.uri}
              onPick={() => {
                setChosen(voice.uri);
                setPreferredVoiceUri(voice.uri);
              }}
            />
          ))}
        </div>
      </Section>

      <button
        type="button"
        onClick={test}
        className="flex min-h-[3rem] items-center justify-center gap-2 rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white transition duration-fast ease-out active:scale-[0.98]"
      >
        {playing ? <StopIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
        {playing ? "Stop" : "Play a sample"}
      </button>
      <InfoCard title="Voices sounding flat?">
        <p>Voices marked Natural or Enhanced sound the most human. Standard voices are the basic ones every device ships with.</p>
        <p>On iPhone you can add better ones in Settings, Accessibility, Spoken Content, Voices. Download an Enhanced or Premium voice and it shows up here.</p>
        <p>You can also give each character its own voice from their profile.</p>
      </InfoCard>
      {problem && (
        <p role="alert" className="px-1 text-caption text-coral">
          Nothing played. Check that your phone isn't on silent and try again.
        </p>
      )}
    </>
  );
}

function VoiceRow({ label, detail, active, onPick }: { label: string; detail: string; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onPick}
      className="flex min-h-[3.25rem] w-full items-center gap-3 border-b border-[var(--glass-1-border)] px-3.5 py-2 text-left last:border-b-0 active:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
    >
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
          active ? "border-accent" : "border-[var(--glass-1-border)]"
        }`}
        aria-hidden="true"
      >
        {active && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-text-primary">{label}</span>
        <span className="block truncate text-[0.8rem] text-text-tertiary">{detail}</span>
      </span>
    </button>
  );
}
