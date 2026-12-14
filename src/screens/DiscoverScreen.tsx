import { useMemo, useState } from "react";
import { useT, formatNumber } from "../i18n";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, ChatIcon, ChevronRightIcon, CloseIcon, SearchIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import { describe, filterCharacters, listBrowsable, pickFeatured, traitChips } from "../discover/discover.logic";
import type { RouteKey } from "../navigation/BottomNav";
import { traitLabel } from "../create/labels";
import "../styles/home.css";

interface DiscoverScreenProps {
  /** The public characters the app already loaded. Private ones are filtered out again here. */
  characters: CharacterPreview[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onNavigate: (route: RouteKey) => void;
  onOpenCharacter: (characterId: string) => void;
  onStartChat: (characterId: string) => void;
}

function Portrait({ c, className }: { c: CharacterPreview; className?: string }) {
  return (
    <div className={className}>
      <CharacterPortrait id={c.id} name={c.name} hue={c.hue} motif={c.motif} imageUrl={c.avatarUrl} size="fill" />
    </div>
  );
}

function GridCard({ c, onOpen }: { c: CharacterPreview; onOpen: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(c.id)}
      className="h-card flex flex-col items-center gap-1 overflow-hidden rounded-[1.5rem] p-2.5 pb-3.5 text-center transition duration-fast ease-out active:scale-[0.985]"
    >
      <Portrait c={c} className="aspect-square w-full overflow-hidden rounded-[1.1rem]" />
      <span className="h-text mt-1.5 w-full truncate text-[1.1rem] font-semibold leading-tight">{c.name}</span>
      {c.tagline && <span className="h-sub line-clamp-1 w-full text-[0.85rem]">{c.tagline}</span>}
      {c.tag && (
        <span className="h-chip mt-1 max-w-full truncate rounded-full px-3 py-1 text-[0.75rem] font-semibold text-[color:var(--h-text)]">{c.tag}</span>
      )}
    </button>
  );
}

function Message({ title, body, action }: { title: string; body?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="h-card flex flex-col items-center gap-3 rounded-[1.5rem] p-6 text-center">
      <p className="h-text text-[1.05rem] font-semibold">{title}</p>
      {body && <p className="h-sub text-[0.95rem]">{body}</p>}
      {action && (
        <button type="button" onClick={action.run} className="h-btn rounded-full px-6 py-2.5 text-[0.95rem] font-semibold active:scale-95">
          {action.label}
        </button>
      )}
    </div>
  );
}

/**
 * Browse the public characters. Search and the trait chips only filter what the database returned.
 * "Featured" is a real character (see pickFeatured). Nothing here is sample data.
 */
export function DiscoverScreen({ characters, loading, failed, onRetry, onNavigate, onOpenCharacter, onStartChat }: DiscoverScreenProps) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [traitKey, setTraitKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const browsable = useMemo(() => listBrowsable(characters), [characters]);
  const chips = useMemo(() => traitChips(browsable), [browsable]);
  const featured = useMemo(() => pickFeatured(browsable), [browsable]);
  const filtering = query.trim() !== "" || traitKey !== null;
  const results = useMemo(() => filterCharacters(browsable, query, traitKey), [browsable, query, traitKey]);
  const showFeatured = !!featured && !filtering && !showAll;
  const gridList = showFeatured ? browsable.filter((c) => c.id !== featured.id) : results;
  const gridTitle = showAll ? t("discover.allCharacters") : filtering ? t("home.results") : t("home.explore.title");
  const canSeeAll = showFeatured && gridList.length > 4;
  const gridShown = showFeatured ? gridList.slice(0, 4) : gridList;

  return (
    <div className="home-root">
      <div className="home-scene" aria-hidden="true" />
      <div className="enter-rise mx-auto flex max-w-xl flex-col gap-5 px-4 pb-10 pt-4 sm:px-8">
        <div className="flex items-start gap-3">
          {showAll && (
            <button type="button" onClick={() => setShowAll(false)} aria-label={t("discover.backToDiscover")} className="h-card mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl active:scale-95">
              <BackIcon className="h-text h-5 w-5" />
            </button>
          )}
          <div>
            <h1 className="h-text text-[2rem] font-bold leading-tight">{showAll ? t("discover.allCharacters") : t("home.discoverCharacters")}</h1>
            <p className="h-sub text-[1.05rem]">{showAll ? t("discover.countToTalkTo", { count: formatNumber(browsable.length) }) : t("discover.subtitle")}</p>
          </div>
        </div>

        <div className="h-card flex items-center gap-2 rounded-full py-1 ps-4 pe-2">
          <SearchIcon className="h-sub h-[1.2rem] w-[1.2rem] shrink-0" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("home.search")}
            placeholder={t("discover.searchPlaceholder")}
            className="h-text min-w-0 flex-1 bg-transparent py-3 text-[1rem] placeholder:text-[color:var(--h-sub)] focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label={t("discover.clearSearch")} className="flex h-8 w-8 items-center justify-center rounded-full active:scale-90">
              <CloseIcon className="h-sub h-4 w-4" />
            </button>
          )}
        </div>

        {chips.length > 0 && (
          <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-8 sm:px-8" role="group" aria-label={t("discover.filterByTrait")}>
            <button
              type="button"
              aria-pressed={traitKey === null}
              onClick={() => setTraitKey(null)}
              className="h-chip shrink-0 rounded-full px-5 py-2.5 text-[0.95rem] font-semibold text-[color:var(--h-text)] transition duration-fast ease-out active:scale-95 aria-pressed:!border-transparent aria-pressed:!bg-[var(--h-btn)] aria-pressed:!text-white"
            >
              {t("discover.all")}
            </button>
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-pressed={traitKey === chip.key}
                onClick={() => setTraitKey(traitKey === chip.key ? null : chip.key)}
                className="h-chip shrink-0 rounded-full px-4 py-2.5 text-[0.95rem] font-semibold text-[color:var(--h-text)] transition duration-fast ease-out active:scale-95 aria-pressed:!border-transparent aria-pressed:!bg-[var(--h-btn)] aria-pressed:!text-white"
              >
                {traitLabel(chip.label)}
              </button>
            ))}
          </div>
        )}

        {loading && browsable.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-12">
            <span className="breathing-dot h-3 w-3 rounded-full bg-accent" aria-hidden="true" />
            <p className="h-sub text-[0.95rem]">{t("discover.loading")}</p>
          </div>
        )}

        {!loading && failed && browsable.length === 0 && (
          <Message title={t("discover.loadFailed")} body={t("common.checkConnection")} action={{ label: t("common.retry"), run: onRetry }} />
        )}

        {!loading && !failed && browsable.length === 0 && (
          <Message title={t("discover.empty.title")} body={t("discover.empty.body")} action={{ label: t("home.createCharacter"), run: () => onNavigate("create") }} />
        )}

        {failed && browsable.length > 0 && (
          <div className="h-card flex items-center gap-3 rounded-2xl px-4 py-3">
            <p className="h-sub flex-1 text-[0.9rem]">{t("discover.someFailed")}</p>
            <button type="button" onClick={onRetry} className="h-accent text-[0.9rem] font-semibold active:opacity-70">
              {t("common.retry")}
            </button>
          </div>
        )}

        {showFeatured && featured && (
          <section className="flex flex-col gap-3" aria-label={t("discover.featured")}>
            <h2 className="h-text text-[1.25rem] font-bold leading-tight">{t("discover.featured")}</h2>
            <div
              role="button"
              tabIndex={0}
              onClick={() => onOpenCharacter(featured.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenCharacter(featured.id);
                }
              }}
              className="h-card-strong flex cursor-pointer items-stretch gap-3.5 rounded-[1.75rem] p-3 transition duration-fast ease-out active:scale-[0.99]"
            >
              <Portrait c={featured} className="aspect-[3/4] w-[38%] shrink-0 self-start overflow-hidden rounded-[1.25rem] border border-[var(--h-line)]" />
              <div className="flex min-w-0 flex-1 flex-col gap-2 py-1">
                <h3 className="h-text truncate text-[1.5rem] font-bold leading-tight">{featured.name}</h3>
                {describe(featured) && <p className="h-sub line-clamp-4 text-[0.92rem] leading-snug">{describe(featured)}</p>}
                {(featured.traits ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(featured.traits ?? []).slice(0, 3).map((trait) => (
                      <span key={trait} className="h-chip rounded-full px-2.5 py-1 text-[0.75rem] font-semibold text-[color:var(--h-text)]">
                        {traitLabel(trait)}
                      </span>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onStartChat(featured.id);
                  }}
                  className="h-btn mt-auto flex items-center justify-center gap-2 self-stretch rounded-full px-4 py-2.5 text-[0.95rem] font-semibold active:scale-95"
                >
                  <ChatIcon className="h-[1.1rem] w-[1.1rem]" />
                  {t("discover.startChatting")}
                </button>
              </div>
            </div>
          </section>
        )}

        {browsable.length > 0 && (
          <section className="flex flex-col gap-3" aria-label={gridTitle}>
            <div className="flex items-center">
              <h2 className="h-text flex-1 text-[1.25rem] font-bold leading-tight">{gridTitle}</h2>
              {canSeeAll && (
                <button type="button" onClick={() => setShowAll(true)} className="h-accent flex items-center gap-0.5 py-1 ps-2 text-[1rem] font-semibold active:opacity-70">
                  {t("home.seeAll")}
                  <ChevronRightIcon className="h-4 w-4" />
                </button>
              )}
            </div>

            {gridShown.length > 0 ? (
              <div className="grid grid-cols-2 gap-3.5">
                {gridShown.map((c) => (
                  <GridCard key={c.id} c={c} onOpen={onOpenCharacter} />
                ))}
              </div>
            ) : (
              filtering && (
                <Message
                  title={t("discover.noMatch.title")}
                  body={t("discover.noMatch.body")}
                  action={{
                    label: t("discover.clearFilters"),
                    run: () => {
                      setQuery("");
                      setTraitKey(null);
                    },
                  }}
                />
              )
            )}
          </section>
        )}
      </div>
    </div>
  );
}
