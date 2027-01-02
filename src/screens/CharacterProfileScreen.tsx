import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "../lib/useDismiss";
import { useT } from "../i18n";
import { traitLabel } from "../create/labels";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { EditAvatarSheet } from "../components/EditAvatarSheet";
import { EditVoiceSheet } from "../components/EditVoiceSheet";
import { RemoveCharacterSheet } from "../components/RemoveCharacterSheet";
import { removalCopy } from "../characters/removalCopy";
import { effectiveVoice, isSpeechSupported } from "../voice/speech";
import { BackIcon, ChevronRightIcon, CloseIcon, FlagIcon, MoreIcon } from "../components/icons";
import { canEditCharacter } from "../characters/character.service";
import { readSaved, shortDescription, talkingPoints, toggleSaved, type TalkingPoint } from "../characters/profile.logic";
import { listConversations } from "../conversation/conversation.engine";
import type { CharacterPreview } from "../data/characters";
import "../styles/home.css";

interface CharacterProfileScreenProps {
  character: CharacterPreview;
  /** The signed-in person, if any. Decides whether the pencil shows and whether this is Start or Continue. */
  userId?: string;
  onBack: () => void;
  onStartTalking: (characterId: string) => void;
  /** Called with the saved character after a picture or voice change, so every list shows the change. */
  onAvatarChanged: (updated: CharacterPreview) => void;
  onReportProblem: () => void;
}

function PencilIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  );
}

function VoiceIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h3.5L12 19V5L7.5 9Z" />
      <path d="M15.5 9a4 4 0 0 1 0 6" />
      <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}

function SparkIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6Z" />
      <path d="M18 13l.9 2.1L21 16l-2.1.9L18 19l-.9-2.1L15 16l2.1-.9Z" opacity=".8" />
    </svg>
  );
}

function BookmarkIcon({ className = "", filled = false }: { className?: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4h10v16l-5-3.5L7 20Z" />
    </svg>
  );
}

const POINT_ICONS: Record<TalkingPoint["key"], ReactNode> = {
  style: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5h16v11H9l-5 4Z" />
    </svg>
  ),
  vibe: <SparkIcon className="h-5 w-5" />,
  personality: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.4A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    </svg>
  ),
};

function deviceStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Character profile. One component for every character: the picture, name, description, tags and the
 * "about" and "why talk to them" sections all come from that character's own record. The owner gets a small
 * pencil on the picture to change it. Nobody else does.
 */
export function CharacterProfileScreen({ character, userId, onBack, onStartTalking, onAvatarChanged, onReportProblem }: CharacterProfileScreenProps) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [editingVoice, setEditingVoice] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [voiceTick, setVoiceTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // The ref holds the trigger and the menu: a tap anywhere else closes the menu, the trigger toggles it.
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, menuRef, closeMenu);
  const [hasChat, setHasChat] = useState(false);
  const [saved, setSaved] = useState(() => readSaved(deviceStorage()).includes(character.id));
  const canEdit = canEditCharacter(userId, character);
  const traits = character.traits ?? [];
  const short = shortDescription(character);
  const points = talkingPoints(character);

  useEffect(() => {
    setSaved(readSaved(deviceStorage()).includes(character.id));
  }, [character.id]);

  // Continue or Start: has this person already said something to this character?
  useEffect(() => {
    if (!userId || character.isSystem) {
      setHasChat(false);
      return;
    }
    let cancelled = false;
    listConversations(userId, character)
      .then((list) => !cancelled && setHasChat(list.some((item) => item.started)))
      .catch(() => !cancelled && setHasChat(false));
    return () => {
      cancelled = true;
    };
  }, [userId, character.id, character.isSystem]);

  return (
    <div className="home-root min-h-screen">
      <div className="home-scene" aria-hidden="true" />

      <header className="home-header sticky top-0 z-10 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-8">
        <div className="mx-auto flex max-w-xl items-center">
          <button type="button" onClick={onBack} aria-label={t("character.back")} className="h-card flex h-11 w-11 items-center justify-center rounded-2xl active:scale-95">
            <BackIcon className="h-text h-5 w-5" />
          </button>
          <p className="h-accent flex-1 text-center text-[1.15rem] font-medium">Synthia</p>
          <div ref={menuRef} className="relative">
            <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-label={t("character.moreOptions")} aria-expanded={menuOpen} className="h-card flex h-11 w-11 items-center justify-center rounded-2xl active:scale-95">
              <MoreIcon className="h-text h-5 w-5" />
            </button>
            {menuOpen && (
              <>
                <div role="menu" className="h-card-strong absolute end-0 top-12 z-30 flex w-52 flex-col overflow-hidden rounded-2xl bg-[var(--bg-elevated)] py-1 shadow-xl">
                  {canEdit && (
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setEditing(true); }} className="h-text flex items-center gap-2 px-4 py-3 text-start text-[0.95rem] active:opacity-70">
                      <PencilIcon className="h-4 w-4" />
                      {t("character.changePicture")}
                    </button>
                  )}
                  {isSpeechSupported && (
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setEditingVoice(true); }} className="h-text flex items-center gap-2 px-4 py-3 text-start text-[0.95rem] active:opacity-70">
                      <VoiceIcon className="h-4 w-4" />
                      {t("character.changeVoice")}
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setRemoving(true); }} className="flex items-center gap-2 px-4 py-3 text-start text-[0.95rem] text-[#e5584a] active:opacity-70">
                      <CloseIcon className="h-4 w-4" />
                      {removalCopy.removeCharacter}
                    </button>
                  )}
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onReportProblem(); }} className="h-text flex items-center gap-2 px-4 py-3 text-start text-[0.95rem] active:opacity-70">
                    <FlagIcon className="h-4 w-4" />
                    {t("character.reportProblem")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="enter-rise mx-auto flex max-w-xl flex-col items-center gap-5 px-4 pb-40 pt-3 sm:px-8">
        <div className="relative">
          <div className="h-48 w-40 overflow-hidden rounded-[1.75rem] border border-[var(--h-line)] shadow-[0_0_40px_rgba(139,108,255,0.35)] sm:h-60 sm:w-48">
            <CharacterPortrait id={character.id} name={character.name} hue={character.hue} motif={character.motif} imageUrl={character.avatarUrl} size="fill" />
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={t("character.changePicture")}
              className="absolute -bottom-2 -end-2 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--h-line)] bg-[#14163f] text-white shadow-lg active:scale-95"
            >
              <PencilIcon className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5 text-center">
          <h1 className="h-text text-[2rem] font-bold leading-tight">{character.name}</h1>
          <p className="flex items-center gap-1.5 text-[0.95rem] font-medium text-[#2ee59d]">
            <span className="h-2 w-2 rounded-full bg-[#2ee59d] shadow-[0_0_8px_#2ee59d]" aria-hidden="true" />
            {t("character.ready")}
          </p>
          {short && <p className="h-sub max-w-sm text-[1rem] leading-snug">{short}</p>}
        </div>

        {character.retiredAt && (
          <p role="status" className="h-card w-full rounded-[1.25rem] p-3.5 text-center text-[0.95rem] h-sub">
            {removalCopy.retiredProfile}
          </p>
        )}

        {traits.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            {traits.slice(0, 8).map((trait) => (
              <span key={trait} className="h-pill h-text rounded-full px-3.5 py-1.5 text-[0.9rem] font-semibold">
                {traitLabel(trait)}
              </span>
            ))}
          </div>
        )}

        {isSpeechSupported && userId && (
          <button type="button" onClick={() => setEditingVoice(true)} className="h-card flex w-full items-center gap-3 rounded-[1.5rem] p-4 text-start active:scale-[0.99]" data-voice-tick={voiceTick}>
            <span className="h-pill h-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
              <VoiceIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="h-accent block text-[0.75rem] font-semibold uppercase tracking-wide">{t("character.voice")}</span>
              <span className="h-text block truncate text-[1rem]">{effectiveVoice(character)?.name ?? t("speech.err.noVoice")}</span>
            </span>
            <ChevronRightIcon className="h-sub h-5 w-5" />
          </button>
        )}

        {character.backstory && (
          <section className="h-card flex w-full flex-col gap-2 rounded-[1.5rem] p-4">
            <h2 className="h-text flex items-center gap-2 text-[1.15rem] font-semibold">
              <SparkIcon className="h-accent h-5 w-5" />
              {t("character.about", { name: character.name })}
            </h2>
            <p className="h-sub text-[1rem] leading-relaxed">{character.backstory}</p>
          </section>
        )}

        {points.length > 0 && (
          <section className="h-card flex w-full flex-col gap-3 rounded-[1.5rem] p-4">
            <h2 className="h-text flex items-center gap-2 text-[1.15rem] font-semibold">
              <SparkIcon className="h-accent h-5 w-5" />
              {t("character.whyLove", { name: character.name })}
            </h2>
            {points.map((point) => (
              <div key={point.key} className="flex items-start gap-3">
                <span className="h-pill h-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-full">{POINT_ICONS[point.key]}</span>
                <div className="min-w-0 pt-0.5">
                  <p className="h-accent text-[0.75rem] font-semibold uppercase tracking-wide">{point.label}</p>
                  <p className="h-text text-[1rem] leading-snug">{point.text}</p>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>

      <div className="home-header fixed inset-x-0 bottom-0 z-10 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-8">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <button
            type="button"
            onClick={() => onStartTalking(character.id)}
            hidden={Boolean(character.retiredAt) && !hasChat}
            className="h-btn flex flex-1 items-center justify-center gap-2 rounded-full py-4 text-[1.1rem] font-semibold active:scale-[0.98]"
          >
            {hasChat ? t("character.continueChat") : t("character.startChat")}
            <ChevronRightIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-pressed={saved}
            onClick={() => setSaved(toggleSaved(deviceStorage(), character.id))}
            className="h-card flex shrink-0 items-center gap-2 rounded-full px-5 py-4 text-[1.05rem] font-semibold active:scale-[0.98]"
          >
            <BookmarkIcon className="h-text h-5 w-5" filled={saved} />
            <span className="h-text">{saved ? t("character.saved") : t("character.save")}</span>
          </button>
        </div>
      </div>

      {editingVoice && userId && (
        <EditVoiceSheet
          ownerId={canEdit ? userId : undefined}
          character={character}
          onClose={() => {
            setEditingVoice(false);
            setVoiceTick((n) => n + 1);
          }}
          onSaved={(updated) => {
            setEditingVoice(false);
            onAvatarChanged(updated);
          }}
        />
      )}

      {removing && userId && (
        <RemoveCharacterSheet
          userId={userId}
          character={character}
          onClose={() => setRemoving(false)}
          onRemoved={(updated) => {
            setRemoving(false);
            onAvatarChanged(updated);
            onBack();
          }}
        />
      )}

      {editing && userId && (
        <EditAvatarSheet
          userId={userId}
          character={character}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            setEditing(false);
            onAvatarChanged(updated);
          }}
        />
      )}
    </div>
  );
}
