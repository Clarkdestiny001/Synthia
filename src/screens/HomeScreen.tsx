import { useState, type ReactNode } from "react";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { ChevronRightIcon, CompassIcon, PlusIcon, SearchIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import { useRecentActivity } from "../home/useRecentActivity";
import type { RouteKey } from "../navigation/BottomNav";
import "../styles/home.css";

interface HomeScreenProps {
  characters: CharacterPreview[];
  ownCharacters: CharacterPreview[];
  /** First name shown in the greeting. */
  userName?: string;
  /** Needed for "Continue chatting" and "Recent activity". Signed out, those parts are simply not shown. */
  userId?: string;
  onNavigate: (route: RouteKey) => void;
  onOpenCharacter: (characterId: string) => void;
  /** Opens one exact conversation. */
  onOpenConversation: (characterId: string, sessionId: string) => void;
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


function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A big portrait card: the character's picture fills it, the name sits in a small pill. */
function CharacterTile({ character, onOpen }: { character: CharacterPreview; onOpen: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(character.id)}
      className="h-card relative aspect-[1/1.06] overflow-hidden rounded-[1.5rem] text-left transition duration-fast ease-out active:scale-[0.985]"
    >
      <CharacterPortrait
        id={character.id}
        name={character.name}
        hue={character.hue}
        motif={character.motif}
        imageUrl={character.avatarUrl}
        size="fill"
      />
      <span className="h-pill absolute bottom-2.5 left-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full py-1.5 pl-3 pr-2.5">
        <span className="h-text truncate text-[0.95rem] font-semibold">{character.name}</span>
        <span aria-label="Available" className="h-2 w-2 shrink-0 rounded-full bg-[#2ee59d] shadow-[0_0_8px_#2ee59d]" />
      </span>
    </button>
  );
}

/** A smaller card for rows of other people's characters. */
function CharacterSmall({ character, badge, onOpen }: { character: CharacterPreview; badge: string; onOpen: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(character.id)}
      className="h-card relative aspect-[4/5] w-32 shrink-0 snap-start overflow-hidden rounded-[1.25rem] text-left transition duration-fast ease-out active:scale-[0.985]"
    >
      <CharacterPortrait
        id={character.id}
        name={character.name}
        hue={character.hue}
        motif={character.motif}
        imageUrl={character.avatarUrl}
        size="fill"
      />
      <span className="h-pill absolute inset-x-2 bottom-2 flex items-center justify-between gap-1.5 rounded-full px-2.5 py-1">
        <span className="h-text truncate text-[0.8rem] font-semibold">{character.name}</span>
        <span className="h-accent shrink-0 text-[0.6rem] font-medium">{badge}</span>
      </span>
    </button>
  );
}

function SectionTitle({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {icon}
      <div className="min-w-0 flex-1">
        <h2 className="h-text text-[1.15rem] font-semibold leading-tight">{title}</h2>
        {hint && <p className="h-sub text-[0.85rem]">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function LinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-accent flex shrink-0 items-center gap-0.5 py-1 pl-2 text-[0.95rem] font-medium active:opacity-70">
      {label}
      <ChevronRightIcon className="h-4 w-4" />
    </button>
  );
}

function ChatBubble({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="home-bubble" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9b6bff" />
          <stop offset="1" stopColor="#5b3df0" />
        </linearGradient>
      </defs>
      <path d="M24 5C13 5 5 12.2 5 21.3c0 4.7 2.2 8.9 5.8 11.8L9 41.5l8-3.6c2.2.7 4.5 1 7 1 11 0 19-7.2 19-16.6S35 5 24 5Z" fill="url(#home-bubble)" />
      <circle cx="16.5" cy="22" r="2.3" fill="#fff" />
      <circle cx="24" cy="22" r="2.3" fill="#fff" />
      <circle cx="31.5" cy="22" r="2.3" fill="#fff" />
    </svg>
  );
}

function ClockIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" />
      <path d="M3.5 4v4.5H8" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function PeopleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2.5 19c0-3.4 2.9-5.6 6.5-5.6s6.5 2.2 6.5 5.6Z" />
      <circle cx="17" cy="9" r="2.6" opacity=".75" />
      <path d="M16.2 13.6c2.9-.3 5.3 1.5 5.3 4.4h-4.2c0-1.8-.4-3.2-1.1-4.4Z" opacity=".75" />
    </svg>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">{children}</div>;
}

export function HomeScreen({ characters, ownCharacters, userName, userId, onNavigate, onOpenCharacter, onOpenConversation }: HomeScreenProps) {
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [showAllOwn, setShowAllOwn] = useState(false);
  const recent = useRecentActivity(userId);

  const ownIds = new Set(ownCharacters.map((character) => character.id));
  const discoverCharacters = characters.filter((character) => !ownIds.has(character.id));
  const activeCategory = CATEGORIES.find((category) => category.key === activeKey) ?? null;
  const everyone = [...ownCharacters, ...discoverCharacters];
  const byId = new Map(everyone.map((character) => [character.id, character]));
  const needle = query.trim().toLowerCase();
  const inCategory = activeCategory ? everyone.filter((character) => matchesCategory(character, activeCategory)) : [];
  const found = needle
    ? everyone.filter((character) =>
        [character.name, character.tag, character.tagline].filter(Boolean).join(" ").toLowerCase().includes(needle)
      )
    : [];

  // Real conversations only, with a character this person can still see. Platform characters like Synthia are the service center, not part of this.
  const activity = recent
    .map((item) => ({ item, character: byId.get(item.session.characterId) }))
    .filter((entry): entry is { item: (typeof recent)[number]; character: CharacterPreview } => Boolean(entry.character && !entry.character.isSystem))
    .slice(0, 3);
  const latest = activity[0];

  const ownShown = showAllOwn ? ownCharacters : ownCharacters.slice(0, 4);
  const searching = Boolean(needle) || Boolean(activeCategory);
  const results = needle ? found : inCategory;

  return (
    <div className="home-root">
      <div className="home-scene" aria-hidden="true" />
      <div className="enter-rise mx-auto flex max-w-xl flex-col gap-6 px-4 pb-6 pt-3 sm:px-8">
        {/* Greeting and Synthia */}
        <section className="relative -mb-2 min-h-[13.5rem]">
          <img
            src="/home/synthia-hero.webp"
            alt=""
            draggable={false}
            onError={(event) => (event.currentTarget.style.display = "none")}
            className="home-hero-art pointer-events-none absolute -right-2 top-1 w-[64%] max-w-[21rem] select-none"
          />
          <div className="relative flex max-w-[50%] flex-col gap-1.5 pt-6">
            <p className="h-accent text-[0.82rem] font-semibold uppercase tracking-[0.04em]">
              {greeting()}
              {userName ? `, ${userName}` : ""}
            </p>
            <h1 className="h-text whitespace-nowrap text-[1.5rem] font-semibold leading-[1.12] tracking-tight">Welcome back <span aria-hidden="true">👋</span></h1>
            <p className="h-sub max-w-[14rem] text-[0.95rem] leading-snug">What would you like to talk about today?</p>
          </div>
        </section>

        {/* Continue chatting */}
        {latest && (
          <button
            type="button"
            onClick={() => onOpenConversation(latest.character.id, latest.item.session.id)}
            className="h-card-strong relative flex items-center gap-4 rounded-[1.5rem] px-4 py-3.5 text-left transition duration-fast ease-out active:scale-[0.99]"
          >
            <ChatBubble className="h-12 w-12 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="h-text block text-[1.15rem] font-semibold leading-tight">Continue chatting</span>
              <span className="h-sub block text-[0.9rem] leading-snug">Pick up where you left off with {latest.character.name}</span>
            </span>
            <ChevronRightIcon className="h-text h-6 w-6 shrink-0" />
          </button>
        )}

        {/* Your characters */}
        {ownCharacters.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionTitle
              icon={<PeopleIcon className="h-text h-6 w-6 shrink-0" />}
              title="Your characters"
              action={
                ownCharacters.length > 4 ? (
                  <LinkButton label={showAllOwn ? "Show less" : "See all"} onClick={() => setShowAllOwn((value) => !value)} />
                ) : undefined
              }
            />
            <div className="grid grid-cols-2 gap-3">
              {ownShown.map((character) => (
                <CharacterTile key={character.id} character={character} onOpen={onOpenCharacter} />
              ))}
            </div>
          </section>
        )}

        {/* Recent activity */}
        {activity.length > 0 && (
          <section className="h-card flex flex-col gap-3 rounded-[1.5rem] p-4">
            <SectionTitle
              icon={<ClockIcon className="h-text h-6 w-6 shrink-0" />}
              title="Recent activity"
              action={<LinkButton label="View all" onClick={() => onNavigate("conversations")} />}
            />
            <div className="flex flex-col gap-3">
              {activity.map(({ item, character }) => (
                <div key={item.session.id} className="flex items-center gap-3">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl">
                    <CharacterPortrait id={character.id} name={character.name} hue={character.hue} motif={character.motif} imageUrl={character.avatarUrl} size="fill" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="h-text truncate text-[1.02rem] font-semibold leading-tight">Chat with {character.name}</p>
                    <p className="h-sub text-[0.85rem]">{ago(item.lastAt)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenConversation(character.id, item.session.id)}
                    className="h-btn shrink-0 rounded-full px-5 py-2.5 text-[0.95rem] font-semibold transition duration-fast ease-out active:scale-95"
                  >
                    Continue
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Explore characters */}
        <section className="flex flex-col gap-3">
          <SectionTitle
            icon={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#3b2fa8]">
                <CompassIcon className="h-6 w-6" />
              </span>
            }
            title="Explore characters"
            hint="Find someone new to talk to."
          />

          <div className="h-card flex items-center gap-2 rounded-full p-1.5 pl-4">
            <SearchIcon className="h-sub h-[1.1rem] w-[1.1rem] shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search characters"
              placeholder="Search characters"
              className="h-text min-w-0 flex-1 bg-transparent py-2 text-[1rem] placeholder:text-[color:var(--h-sub)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onNavigate("create")}
              aria-label="Create a character"
              className="h-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition duration-fast ease-out active:scale-90"
            >
              <PlusIcon className="h-5 w-5" />
            </button>
          </div>

          <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Kinds of company">
            {CATEGORIES.map((category) => {
              const selected = category.key === activeKey;
              return (
                <button
                  key={category.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveKey(selected ? null : category.key)}
                  className="h-chip flex shrink-0 items-center gap-2 rounded-full py-2.5 pl-3 pr-4 transition duration-fast ease-out active:scale-95"
                >
                  <span className="text-[1.15rem] leading-none">{category.emoji}</span>
                  <span className="h-text text-[0.95rem] font-medium">{category.label}</span>
                </button>
              );
            })}
          </div>

          {searching ? (
            <div className="flex flex-col gap-3 pt-1">
              <p className="h-text text-[1rem] font-semibold">{needle ? "Results" : activeCategory?.label}</p>
              {results.length > 0 ? (
                <div className="grid grid-cols-2 gap-3">
                  {results.map((character) => (
                    <CharacterTile key={character.id} character={character} onOpen={onOpenCharacter} />
                  ))}
                </div>
              ) : (
                <p className="h-sub text-body">
                  {needle
                    ? "No one matches that. Try another name."
                    : `Nobody here yet. Create the first ${activeCategory?.label.toLowerCase()} character and they will show up.`}
                </p>
              )}
            </div>
          ) : (
            discoverCharacters.length > 0 && (
              <div className="flex flex-col gap-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <p className="h-text text-[1rem] font-semibold">Discover characters</p>
                  <LinkButton label="See all" onClick={() => onNavigate("discover")} />
                </div>
                <Row>
                  {discoverCharacters.map((character) => (
                    <CharacterSmall key={character.id} character={character} badge={character.tag} onOpen={onOpenCharacter} />
                  ))}
                </Row>
              </div>
            )
          )}

          {ownCharacters.length === 0 && discoverCharacters.length === 0 && (
            <p className="h-sub text-body">No characters yet. Tap + to create the first one and start talking to them.</p>
          )}
        </section>
      </div>
    </div>
  );
}
