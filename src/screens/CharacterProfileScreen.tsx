import { CharacterPortrait } from "../components/CharacterPortrait";
import { ChevronRightIcon } from "../components/icons";
import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import type { CharacterPreview } from "../data/characters";

interface CharacterProfileScreenProps {
  character: CharacterPreview;
  onBack: () => void;
  onStartTalking: (characterId: string) => void;
}

function BackIcon(props: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={props.className}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

/**
 * Character profile — same component for every character. All of the
 * content, portrait, and accent color come from the character record
 * (the same CharacterPreview used on Home), nothing here is Aria-specific.
 */
export function CharacterProfileScreen({ character, onBack, onStartTalking }: CharacterProfileScreenProps) {
  const accent = `hsl(${character.hue}, 45%, 55%)`;
  const traits = character.traits ?? [];

  const details: Array<{ label: string; value: string }> = [
    ...(character.speakingStyle ? [{ label: "Speaking style", value: character.speakingStyle }] : []),
    ...(character.temperament ? [{ label: "Temperament", value: character.temperament }] : []),
    ...(character.tagline ? [{ label: "Tendencies", value: character.tagline }] : []),
  ];

  return (
    <div className="atmosphere min-h-screen">
      {/* Back navigation — same chrome language as Home's header */}
      <header className="chrome-surface sticky top-0 z-10 border-b border-[var(--glass-1-border)] px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-8 w-8 items-center justify-center rounded-full text-text-tertiary transition duration-fast ease-out hover:text-text-primary active:scale-95"
          >
            <BackIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pb-28 pt-2 sm:px-8">
        {/* Hero */}
        <section className="enter-rise flex flex-col items-center gap-4 pt-4 text-center">
          <CharacterPortrait
            id={character.id}
            name={character.name}
            hue={character.hue}
            motif={character.motif}
            imageUrl={character.avatarUrl}
            size="hero"
          />
          <div className="flex flex-col items-center gap-1.5">
            <p className="text-heading text-text-primary">{character.name}</p>
            <p className="max-w-sm text-body text-text-secondary">
              {character.descriptor ?? character.tagline}
            </p>
          </div>
          {character.presence && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1 text-caption font-medium text-accent-strong"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: accent }}
                aria-hidden="true"
              />
              {character.presence}
            </span>
          )}
        </section>

        {/* About */}
        {character.backstory && (
          <section className="flex flex-col gap-2">
            <p className="text-body font-semibold text-text-primary">About</p>
            <p className="text-body text-text-secondary">{character.backstory}</p>
          </section>
        )}

        {/* Personality */}
        {traits.length > 0 && (
          <section className="flex flex-col gap-2">
            <p className="text-body font-semibold text-text-primary">Personality</p>
            <div className="flex flex-wrap gap-2">
              {traits.map((trait) => (
                <span
                  key={trait}
                  className="rounded-full bg-accent/10 px-3 py-1 text-caption font-medium text-accent-strong"
                >
                  {trait}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Character details */}
        {details.length > 0 && (
          <GlassPanel level={1} className="flex flex-col gap-4">
            {details.map(({ label, value }) => (
              <div key={label} className="flex flex-col gap-0.5">
                <p className="text-caption font-medium text-text-tertiary">{label}</p>
                <p className="text-body text-text-primary">{value}</p>
              </div>
            ))}
          </GlassPanel>
        )}
      </main>

      {/* Primary + secondary actions, pinned above the safe area */}
      <div className="chrome-surface fixed inset-x-0 bottom-0 z-10 border-t border-[var(--glass-1-border)] px-4 pb-[env(safe-area-inset-bottom)] pt-3 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center gap-3 pb-3">
          <Button
            variant="primary"
            className="flex flex-1 items-center justify-center gap-1 !py-3.5 text-body"
            onClick={() => onStartTalking(character.id)}
          >
            Start talking
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
          <Button variant="secondary" className="shrink-0">
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
