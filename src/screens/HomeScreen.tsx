import { useState, type ReactNode } from "react";
import { Button } from "../components/Button";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { GlassPanel } from "../components/GlassPanel";
import { PlusIcon, SearchIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import type { RouteKey } from "../navigation/BottomNav";

interface HomeScreenProps {
  characters: CharacterPreview[];
  ownCharacters: CharacterPreview[];
  /** First name shown in the greeting. */
  userName?: string;
  onNavigate: (route: RouteKey) => void;
  onOpenCharacter: (characterId: string) => void;
}

interface Category {
  key: string;
  label: string;
  hint: string;
  emoji: string;
  /** Words looked for in a character's name, traits and story. */
  words: string[];
}

// Placeholder categories. They filter by matching words in each character's
// traits and story, so no database change is needed to try them out.
const CATEGORIES: Category[] = [
  { key: "friends", label: "Friends", hint: "Easygoing company", emoji: "🫶", words: ["friend", "warm", "kind", "chill", "caring", "support"] },
  { key: "funny", label: "Funny", hint: "Jokes and banter", emoji: "😂", words: ["funny", "witty", "playful", "humor", "sarcas", "goofy", "dry"] },
  { key: "study", label: "Study buddy", hint: "Learn together", emoji: "📚", words: ["study", "smart", "curious", "teach", "nerd", "wise", "patient"] },
  { key: "coach", label: "Coach", hint: "Goals and motivation", emoji: "💪", words: ["coach", "motivat", "driven", "disciplin", "encourag", "confident"] },
  { key: "stories", label: "Storytellers", hint: "Tales and worlds", emoji: "🌙", words: ["story", "imagin", "dream", "creative", "adventur", "mysterious"] },
  { key: "deep", label: "Deep talks", hint: "Calm and thoughtful", emoji: "🧠", words: ["thoughtful", "calm", "deep", "reflect", "philosoph", "gentle", "listen"] },
];

function matchesCategory(character: CharacterPreview, category: Category): boolean {
  const haystack = [
    character.name,
    character.tag,
    character.tagline,
    character.descriptor,
    character.backstory,
    ...(character.traits ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return category.words.some((word) => haystack.includes(word));
}

function CharacterCard({
  character,
  badge,
  onOpen,
}: {
  character: CharacterPreview;
  badge: string;
  onOpen: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(character.id)}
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
        <p className="truncate text-caption font-semibold text-text-primary">{character.name}</p>
        <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--sky-400)_16%,transparent)] px-2 py-0.5 text-[0.65rem] font-medium text-accent-strong">
          {badge}
        </span>
      </div>
    </button>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
      {children}
    </div>
  );
}

export function HomeScreen({
  characters,
  ownCharacters,
  userName,
  onNavigate,
  onOpenCharacter,
}: HomeScreenProps) {
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const ownIds = new Set(ownCharacters.map((character) => character.id));
  const discoverCharacters = characters.filter((character) => !ownIds.has(character.id));
  const activeCategory = CATEGORIES.find((category) => category.key === activeKey) ?? null;
  const everyone = [...ownCharacters, ...discoverCharacters];
  const needle = query.trim().toLowerCase();
  const inCategory = activeCategory ? everyone.filter((character) => matchesCategory(character, activeCategory)) : [];
  const found = needle
    ? everyone.filter((character) =>
        [character.name, character.tag, character.tagline].filter(Boolean).join(" ").toLowerCase().includes(needle)
      )
    : [];

  return (
    <div className="enter-rise mx-auto flex max-w-xl flex-col gap-7 px-4 pb-4 pt-6 sm:px-8 sm:pt-10">
      {/* Greeting */}
      <div className="flex flex-col items-center gap-2 text-center">
        <p className="text-body text-text-secondary">{userName ? `Welcome back, ${userName}!` : "Welcome!"}</p>
        <h1 className="text-[1.9rem] font-semibold leading-tight tracking-tight text-text-primary">
          Who do you want to talk to today?
        </h1>
        <p className="max-w-xs text-body text-text-secondary">
          Meet characters who remember you. Tap the shield any time if you need Synthia.
        </p>
      </div>

      {/* Search */}
      <GlassPanel level={2} className="flex items-center gap-2 !rounded-full p-1.5 pl-4">
        <SearchIcon className="h-[1.1rem] w-[1.1rem] shrink-0 text-text-tertiary" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search characters"
          placeholder="Search characters"
          className="min-w-0 flex-1 bg-transparent py-2 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
        />
        <button
          type="button"
          onClick={() => onNavigate("create")}
          aria-label="Create a character"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition duration-fast ease-out active:scale-90"
        >
          <PlusIcon className="h-5 w-5" />
        </button>
      </GlassPanel>

      {/* Categories */}
      <section className="flex flex-col gap-3">
        <p className="text-body font-semibold text-text-primary">Find your kind of company</p>
        <div className="grid grid-cols-2 gap-2.5">
          {CATEGORIES.map((category) => {
            const selected = category.key === activeKey;
            return (
              <button
                key={category.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveKey(selected ? null : category.key)}
                className={`flex items-center gap-3 rounded-2xl border px-3 py-3 text-left transition duration-fast ease-out active:scale-[0.98] ${
                  selected
                    ? "border-accent bg-[color-mix(in_srgb,var(--sky-400)_14%,transparent)]"
                    : "border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)]"
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[1.1rem]">
                  {category.emoji}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-caption font-semibold text-text-primary">{category.label}</span>
                  <span className="block truncate text-[0.7rem] text-text-tertiary">{category.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Results */}
      {needle ? (
        <section className="flex flex-col gap-3">
          <p className="text-body font-semibold text-text-primary">Results</p>
          {found.length > 0 ? (
            <Row>
              {found.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  badge={ownIds.has(character.id) ? "Yours" : character.tag}
                  onOpen={onOpenCharacter}
                />
              ))}
            </Row>
          ) : (
            <p className="text-body text-text-secondary">No one matches that. Try another name.</p>
          )}
        </section>
      ) : activeCategory ? (
        <section className="flex flex-col gap-3">
          <p className="text-body font-semibold text-text-primary">{activeCategory.label}</p>
          {inCategory.length > 0 ? (
            <Row>
              {inCategory.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  badge={ownIds.has(character.id) ? "Yours" : character.tag}
                  onOpen={onOpenCharacter}
                />
              ))}
            </Row>
          ) : (
            <p className="text-body text-text-secondary">
              Nobody here yet. Create the first {activeCategory.label.toLowerCase()} character and they will show up.
            </p>
          )}
        </section>
      ) : (
        <>
          {ownCharacters.length > 0 && (
            <section className="flex flex-col gap-3">
              <p className="text-body font-semibold text-text-primary">Your characters</p>
              <Row>
                {ownCharacters.map((character) => (
                  <CharacterCard
                    key={character.id}
                    character={character}
                    badge={character.visibility === "public" ? "Public" : "Private"}
                    onOpen={onOpenCharacter}
                  />
                ))}
              </Row>
            </section>
          )}

          {discoverCharacters.length > 0 && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-body font-semibold text-text-primary">Discover characters</p>
                <button
                  type="button"
                  onClick={() => onNavigate("discover")}
                  className="text-caption font-medium text-accent-strong"
                >
                  See all
                </button>
              </div>
              <Row>
                {discoverCharacters.map((character) => (
                  <CharacterCard key={character.id} character={character} badge={character.tag} onOpen={onOpenCharacter} />
                ))}
              </Row>
            </section>
          )}

          {ownCharacters.length === 0 && discoverCharacters.length === 0 && (
            <p className="text-body text-text-secondary">
              No characters yet. Create the first one below and start talking to them.
            </p>
          )}
        </>
      )}

      {/* Create */}
      <GlassPanel level={1} className="flex items-center gap-4 p-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--sky-400)_16%,transparent)] text-accent-strong">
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
