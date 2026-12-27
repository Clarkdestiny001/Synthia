import { useState, type ReactNode } from "react";
import { CharacterTilesSkeleton } from "../components/Skeleton";
import { useT } from "../i18n";
import type { TranslationKey } from "../i18n";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { ChevronRightIcon, CompassIcon, PlusIcon, SearchIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import { useChats } from "../chats/useChats";
import { timeAgo } from "../chats/chats.logic";
import type { RouteKey } from "../navigation/BottomNav";
import "../styles/home.css";

interface HomeScreenProps {
  characters: CharacterPreview[];
  ownCharacters: CharacterPreview[];
  /** True while the character list is still loading, so an empty list is not mistaken for "no characters". */
  charactersLoading?: boolean;
  /** First name shown in the greeting. */
  userName?: string;
  /** Needed for "Continue chatting" and "Recent activity". Signed out, those parts are simply not shown. */
  userId?: string;
  onNavigate: (route: RouteKey) => void;
  /** A character card was tapped. The app opens the latest chat with that character (or starts the first one), never the profile. */
  onOpenCharacter: (characterId: string) => void;
  /** Opens one exact conversation. */
  onOpenConversation: (characterId: string, sessionId: string) => void;
}

interface Category {
  key: string;
  labelKey: TranslationKey;
  hint: string;
  emoji: string;
  /** Words looked for in a character's name, traits and story. */
  words: string[];
}

// Placeholder categories. They filter by matching words in each character's
// traits and story, so no database change is needed to try them out.
const CATEGORIES: Category[] = [
  { key: "friends", labelKey: "home.cat.friends", hint: "Easygoing company", emoji: "🫶", words: ["friend", "warm", "kind", "chill", "caring", "support"] },
  { key: "funny", labelKey: "home.cat.funny", hint: "Jokes and banter", emoji: "😂", words: ["funny", "witty", "playful", "humor", "sarcas", "goofy", "dry"] },
  { key: "study", labelKey: "home.cat.study", hint: "Learn together", emoji: "📚", words: ["study", "smart", "curious", "teach", "nerd", "wise", "patient"] },
  { key: "coach", labelKey: "home.cat.coach", hint: "Goals and motivation", emoji: "💪", words: ["coach", "motivat", "driven", "disciplin", "encourag", "confident"] },
  { key: "stories", labelKey: "home.cat.stories", hint: "Tales and worlds", emoji: "🌙", words: ["story", "imagin", "dream", "creative", "adventur", "mysterious"] },
  { key: "deep", labelKey: "home.cat.deep", hint: "Calm and thoughtful", emoji: "🧠", words: ["thoughtful", "calm", "deep", "reflect", "philosoph", "gentle", "listen"] },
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


function greetingKey(): TranslationKey {
  const hour = new Date().getHours();
  if (hour < 12) return "home.greeting.morning";
  if (hour < 18) return "home.greeting.afternoon";
  return "home.greeting.evening";
}

/** A big portrait card: the character's picture fills it, the name sits in a small pill. */
function CharacterTile({ character, onOpen }: { character: CharacterPreview; onOpen: (id: string) => void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      onClick={() => onOpen(character.id)}
      className="h-card relative aspect-[4/3] overflow-hidden rounded-[1.25rem] text-start transition duration-fast ease-out active:scale-[0.985]"
    >
      <CharacterPortrait
        id={character.id}
        name={character.name}
        hue={character.hue}
        motif={character.motif}
        imageUrl={character.avatarUrl}
        size="fill"
      />
      <span className="h-pill absolute bottom-2.5 start-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full py-1.5 ps-3 pe-2.5">
        <span className="h-text truncate text-[0.95rem] font-semibold">{character.name}</span>
        <span aria-label={t("home.available")} className="h-2 w-2 shrink-0 rounded-full bg-[#2ee59d] shadow-[0_0_8px_#2ee59d]" />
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
      className="h-card relative aspect-[4/5] w-32 shrink-0 snap-start overflow-hidden rounded-[1.25rem] text-start transition duration-fast ease-out active:scale-[0.985]"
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
        <h2 className="h-text text-[1.02rem] font-semibold leading-tight">{title}</h2>
        {hint && <p className="h-sub text-[0.85rem]">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function LinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-accent flex shrink-0 items-center gap-0.5 py-1 ps-2 text-[0.95rem] font-medium active:opacity-70">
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

export function HomeScreen({ characters, ownCharacters, charactersLoading, userName, userId, onNavigate, onOpenCharacter, onOpenConversation }: HomeScreenProps) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [showAllOwn, setShowAllOwn] = useState(false);
  const { chats } = useChats(userId, { known: [...ownCharacters, ...characters], limit: 1, window: 10 });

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

  // Exactly one: the conversation that was active most recently, across every character. Chats has the rest.
  const latest = chats[0];

  const ownShown = showAllOwn ? ownCharacters : ownCharacters.slice(0, 4);
  const searching = Boolean(needle) || Boolean(activeCategory);
  const results = needle ? found : inCategory;

  return (
    <div className="home-root">
      <div className="home-scene" aria-hidden="true" />
      <div className="enter-rise mx-auto flex max-w-xl flex-col gap-4 px-4 pb-4 pt-2 sm:px-8">
        {/* Greeting and Synthia */}
        <section className="relative h-[12.75rem]">
          <img
            src="/home/synthia-hero.webp"
            alt=""
            draggable={false}
            onError={(event) => (event.currentTarget.style.display = "none")}
            className="home-hero-art pointer-events-none absolute end-0 top-0 h-full w-[44%] select-none object-cover object-top"
          />
          <div className="relative flex max-w-[54%] flex-col gap-1 pt-6">
            <p className="h-accent text-[0.76rem] font-semibold uppercase tracking-[0.03em]">
              {userName ? t("home.greetingName", { greeting: t(greetingKey()), name: userName }) : t(greetingKey())}
            </p>
            <h1 className="h-text whitespace-nowrap text-[1.3rem] font-semibold leading-[1.12] tracking-tight">{t("home.welcomeBack")} <span aria-hidden="true">👋</span></h1>
            <p className="h-sub max-w-[14rem] text-[0.88rem] leading-snug">{t("home.prompt")}</p>
          </div>
        </section>

        {/* Continue chatting */}
        {latest && (
          <button
            type="button"
            onClick={() => onOpenConversation(latest.character.id, latest.latest.session.id)}
            className="h-card-strong relative flex items-center gap-3 rounded-[1.25rem] px-3.5 py-2.5 text-start transition duration-fast ease-out active:scale-[0.99]"
          >
            <ChatBubble className="h-10 w-10 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="h-text block text-[1rem] font-semibold leading-tight">{t("home.continueChatting")}</span>
              <span className="h-sub block text-[0.85rem] leading-snug">{t("home.pickUp", { name: latest.character.name })}</span>
            </span>
            <ChevronRightIcon className="h-text h-5 w-5 shrink-0" />
          </button>
        )}

        {/* Your characters */}
        {ownCharacters.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <SectionTitle
              icon={<PeopleIcon className="h-text h-5 w-5 shrink-0" />}
              title={t("home.yourCharacters")}
              action={
                ownCharacters.length > 4 ? (
                  <LinkButton label={showAllOwn ? t("home.showLess") : t("home.seeAll")} onClick={() => setShowAllOwn((value) => !value)} />
                ) : undefined
              }
            />
            <div className="grid grid-cols-2 gap-2.5">
              {ownShown.map((character) => (
                <CharacterTile key={character.id} character={character} onOpen={onOpenCharacter} />
              ))}
            </div>
          </section>
        )}

        {/* Recent activity: one card, the latest conversation */}
        {latest && (
          <section className="h-card flex flex-col gap-2.5 rounded-[1.25rem] p-3.5">
            <SectionTitle icon={<ClockIcon className="h-text h-5 w-5 shrink-0" />} title={t("home.recentActivity")} />
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl">
                <CharacterPortrait id={latest.character.id} name={latest.character.name} hue={latest.character.hue} motif={latest.character.motif} imageUrl={latest.character.avatarUrl} size="fill" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="h-text truncate text-[1.02rem] font-semibold leading-tight">{latest.character.name}</p>
                <p className="h-sub text-[0.85rem]">{timeAgo(latest.latest.lastAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenConversation(latest.character.id, latest.latest.session.id)}
                className="h-btn shrink-0 rounded-full px-4 py-2 text-[0.9rem] font-semibold transition duration-fast ease-out active:scale-95"
              >
                {t("common.continue")}
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("conversations")}
              className="h-accent flex items-center justify-center gap-1 rounded-full border border-[var(--h-line)] py-2 text-[0.9rem] font-semibold active:opacity-70"
            >
              {t("home.seeAllChats")}
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </section>
        )}

        {/* Explore characters */}
        <section className="flex flex-col gap-2.5">
          <SectionTitle
            icon={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#3b2fa8]">
                <CompassIcon className="h-6 w-6" />
              </span>
            }
            title={t("home.explore.title")}
          />

          <div className="h-card flex items-center gap-2 rounded-full p-1.5 ps-4">
            <SearchIcon className="h-sub h-[1.1rem] w-[1.1rem] shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t("home.search")}
              placeholder={t("home.search")}
              className="h-text min-w-0 flex-1 bg-transparent py-1.5 text-[0.95rem] placeholder:text-[color:var(--h-sub)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onNavigate("create")}
              aria-label={t("home.createCharacter")}
              className="h-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition duration-fast ease-out active:scale-90"
            >
              <PlusIcon className="h-5 w-5" />
            </button>
          </div>

          <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1" role="group" aria-label={t("home.kinds")}>
            {CATEGORIES.map((category) => {
              const selected = category.key === activeKey;
              return (
                <button
                  key={category.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveKey(selected ? null : category.key)}
                  className="h-chip flex shrink-0 items-center gap-1.5 rounded-full py-2 ps-2.5 pe-3.5 text-[0.9rem] transition duration-fast ease-out active:scale-95"
                >
                  <span className="text-[1rem] leading-none">{category.emoji}</span>
                  <span className="h-text text-[0.95rem] font-medium">{t(category.labelKey)}</span>
                </button>
              );
            })}
          </div>

          {searching ? (
            <div className="flex flex-col gap-3 pt-1">
              <p className="h-text text-[1rem] font-semibold">{needle ? t("home.results") : activeCategory ? t(activeCategory.labelKey) : ""}</p>
              {results.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {results.map((character) => (
                    <CharacterTile key={character.id} character={character} onOpen={onOpenCharacter} />
                  ))}
                </div>
              ) : (
                <p className="h-sub text-body">
                  {needle
                    ? t("home.noMatch")
                    : t("home.emptyCategory", { category: activeCategory ? t(activeCategory.labelKey).toLowerCase() : "" })}
                </p>
              )}
            </div>
          ) : (
            discoverCharacters.length > 0 && (
              <div className="flex flex-col gap-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <p className="h-text text-[1rem] font-semibold">{t("home.discoverCharacters")}</p>
                  <LinkButton label={t("home.seeAll")} onClick={() => onNavigate("discover")} />
                </div>
                <Row>
                  {discoverCharacters.map((character) => (
                    <CharacterSmall key={character.id} character={character} badge={character.tag} onOpen={onOpenCharacter} />
                  ))}
                </Row>
              </div>
            )
          )}

          {ownCharacters.length === 0 && discoverCharacters.length === 0 && charactersLoading && (
            <CharacterTilesSkeleton count={4} label={t("common.loading")} />
          )}
          {ownCharacters.length === 0 && discoverCharacters.length === 0 && !charactersLoading && (
            <p className="h-sub text-body">{t("home.noCharacters")}</p>
          )}
        </section>
      </div>
    </div>
  );
}
