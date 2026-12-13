import { useEffect, useState } from "react";
import { useT } from "../../i18n";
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
  const { t } = useT();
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
      <InfoCard title={t("voice.page.unavailableTitle")}>
        <p>{t("voice.page.unavailableBody")}</p>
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
    // The spoken sample stays in English: it is read by the device voice, not shown as interface text.
    speakText(
      "Hi, this is how I will sound when I read a message to you.",
      () => setPlaying(false),
      () => setProblem(true)
    );
  }

  const selected = chosen && voices.some((voice) => voice.uri === chosen) ? chosen : null;

  return (
    <>
      <Section title={t("voice.page.speedTitle")} hint={t("voice.page.speedHint")}>
        <OptionGrid
          label={t("voice.page.speedAria")}
          value={rate}
          onChange={(next) => {
            setRate(next);
            setVoiceRate(next);
          }}
          options={VOICE_RATES.map((item) => ({ value: item.value, label: item.label }))}
        />
      </Section>

      <Section title={t("create.voice.title")} hint={t("voice.page.voiceHint")}>
        <div role="radiogroup" aria-label={t("create.voice.title")}>
          <VoiceRow label={t("voice.page.deviceDefault")} detail={t("voice.page.deviceDefaultHint")} active={selected === null} onPick={() => { setChosen(null); setPreferredVoiceUri(null); }} />
          {voices.map((voice) => (
            <VoiceRow
              key={voice.uri}
              label={voice.name}
              detail={`${voice.accent} · ${t(`voice.quality.${voice.quality}` as const)}`}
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
        {playing ? t("voice.page.stop") : t("voice.page.play")}
      </button>
      <InfoCard title={t("voice.page.flatTitle")}>
        <p>{t("voice.page.flat1")}</p>
        <p>{t("voice.page.flat2")}</p>
        <p>{t("voice.page.flat3")}</p>
      </InfoCard>
      {problem && (
        <p role="alert" className="px-1 text-caption text-coral">
          {t("voice.page.noSound")}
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
      className="flex min-h-[3.25rem] w-full items-center gap-3 border-b border-[var(--glass-1-border)] px-3.5 py-2 text-start last:border-b-0 active:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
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
