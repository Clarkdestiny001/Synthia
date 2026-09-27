import { Button } from "../components/Button";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { ChevronRightIcon, PlusIcon } from "../components/icons";
import { GlassPanel } from "../components/GlassPanel";
import { CONTINUE_TALKING, type CharacterPreview } from "../data/characters";
import type { RouteKey } from "../navigation/BottomNav";

interface HomeScreenProps {
  characters: CharacterPreview[];
  ownCharacters: CharacterPreview[];
  onNavigate: (route: RouteKey) => void;
  onOpenCharacter: (characterId: string) => void;
}

function SectionHeader({ title, onSeeAll }: { title: string; onSeeAll: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <p className="text-body font-semibold text-text-primary">{title}</p>
      <button
        type="button"
        onClick={onSeeAll}
        className="text-caption font-medium text-accent-strong"
      >
        See all
      </button>
    </div>
  );
}

export function HomeScreen({ characters, ownCharacters, onNavigate, onOpenCharacter }: HomeScreenProps) {
  // A character the user owns and made public would otherwise show up in
  // both "Your characters" and Discover — Discover excludes anything
  // already covered by the section above it.
  const ownIds = new Set(ownCharacters.map((character) => character.id));
  const discoverCharacters = characters.filter((character) => !ownIds.has(character.id));

  const featured = discoverCharacters.find((character) => character.featured) ?? discoverCharacters[0];
  const rest = discoverCharacters.filter((character) => character.id !== featured?.id);

  return (
    <div className="enter-rise mx-auto flex max-w-3xl flex-col gap-8 px-4 py-5 sm:px-8 sm:py-8">
      {/* Hero */}
      <div className="flex flex-col gap-1">
        <p className="text-[1.375rem] font-semibold leading-snug text-text-primary">
          Who do you want to talk to?
        </p>
        <p className="text-body text-text-secondary">Meet characters built to remember you.</p>
      </div>

      {/* Your characters — created-by-you, first-class, not buried in Discover */}
      {ownCharacters.length > 0 && (
        <section className="flex flex-col gap-3">
          <p className="text-body font-semibold text-text-primary">Your characters</p>
          <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
            {ownCharacters.map((character) => (
              <button
                key={character.id}
                type="button"
                onClick={() => onOpenCharacter(character.id)}
                className="relative aspect-[4/5] w-36 shrink-0 snap-start overflow-hidden rounded-[var(--radius-md)] text-left shadow-[0_4px_20px_var(--shadow-color)] transition duration-fast ease-out active:scale-[0.985] sm:w-auto"
              >
                <CharacterPortrait
                  id={character.id}
                  name={character.name}
                  hue={character.hue}
                  motif={character.motif}
                  imageUrl={character.avatarUrl}
                  size="fill"
                />
                <div className="chrome-surface absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-2.5 py-2">
                  <p className="truncate text-caption font-semibold text-text-primary">
                    {character.name}
                  </p>
                  <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[0.65rem] font-medium text-accent-strong">
                    {character.visibility === "public" ? "Public" : "Private"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Continue talking */}
      <section className="flex flex-col gap-3">
        <SectionHeader title="Continue talking" onSeeAll={() => onNavigate("conversations")} />
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {CONTINUE_TALKING.map((conversation) => {
            const character = characters.find((c) => c.id === conversation.characterId);
            if (!character) return null;
            return (
              <button
                key={character.id}
                type="button"
                onClick={() => onOpenCharacter(character.id)}
                className="glass-1 flex w-72 shrink-0 snap-start items-center gap-3 p-3 text-left transition duration-fast ease-out active:scale-[0.985]"
              >
                <CharacterPortrait
                  id={character.id}
                  name={character.name}
                  hue={character.hue}
                  motif={character.motif}
                  imageUrl={character.avatarUrl}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-caption font-semibold text-text-primary">{character.name}</p>
                  <p className="truncate text-[0.75rem] text-text-tertiary">
                    {conversation.lastMessage}
                  </p>
                  <p className="text-[0.7rem] text-text-tertiary">{conversation.lastActive}</p>
                </div>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-text-tertiary" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Discover — portrait-dominant teaser cards, not database rows */}
      <section className="flex flex-col gap-3">
        <SectionHeader title="Discover characters" onSeeAll={() => onNavigate("discover")} />
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
          {rest.map((character) => (
            <button
              key={character.id}
              type="button"
              onClick={() => onOpenCharacter(character.id)}
              className="relative aspect-[4/5] w-36 shrink-0 snap-start overflow-hidden rounded-[var(--radius-md)] text-left shadow-[0_4px_20px_var(--shadow-color)] transition duration-fast ease-out active:scale-[0.985] sm:w-auto"
            >
              <CharacterPortrait
                id={character.id}
                name={character.name}
                hue={character.hue}
                motif={character.motif}
                imageUrl={character.avatarUrl}
                size="fill"
              />
              <div className="chrome-surface absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-2.5 py-2">
                <p className="truncate text-caption font-semibold text-text-primary">
                  {character.name}
                </p>
                <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[0.65rem] font-medium text-accent-strong">
                  {character.tag}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Featured character — the one deliberate elevated moment on the screen */}
      {featured && (
        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-6 left-1/2 h-40 w-40 -translate-x-1/2 rounded-full opacity-40 blur-3xl sm:left-10 sm:translate-x-0"
            style={{ backgroundColor: `hsl(${featured.hue}, 55%, 70%)` }}
          />
          <GlassPanel
            level={2}
            className="relative flex flex-col gap-4 p-5 text-center sm:flex-row sm:items-center sm:text-left"
          >
            <CharacterPortrait
              id={featured.id}
              name={featured.name}
              hue={featured.hue}
              motif={featured.motif}
              imageUrl={featured.avatarUrl}
              size="xl"
              className="self-center sm:self-start"
            />
            <div className="flex flex-1 flex-col items-center gap-2 sm:items-start">
              <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-coral">
                Featured
              </p>
              <p className="text-heading text-text-primary">{featured.name}</p>
              <p className="text-body italic text-text-secondary">
                &ldquo;{featured.featuredQuote ?? featured.tagline}&rdquo;
              </p>
              <Button variant="primary" className="mt-1" onClick={() => onOpenCharacter(featured.id)}>
                Meet {featured.name}
              </Button>
            </div>
          </GlassPanel>
        </div>
      )}

      {/* Create character CTA */}
      <GlassPanel level={1} className="flex items-center gap-4 p-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent-strong">
          <PlusIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-text-primary">Create someone new</p>
          <p className="text-caption">Give them a personality, a story, and a voice.</p>
        </div>
        <Button variant="primary" onClick={() => onNavigate("create")}>
          Create
        </Button>
      </GlassPanel>
    </div>
  );
}
