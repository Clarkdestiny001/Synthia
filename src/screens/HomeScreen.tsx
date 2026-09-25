import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { GlassPanel } from "../components/GlassPanel";
import { ChevronRightIcon, PlusIcon } from "../components/icons";
import { CONTINUE_TALKING, DISCOVER_CHARACTERS } from "../data/characters";
import type { RouteKey } from "../navigation/BottomNav";

interface HomeScreenProps {
  onNavigate: (route: RouteKey) => void;
}

export function HomeScreen({ onNavigate }: HomeScreenProps) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-7 px-4 py-5 sm:px-8 sm:py-8">
      {/* Welcome */}
      <div>
        <p className="text-[1.375rem] font-semibold leading-snug text-text-primary">
          Welcome back.
        </p>
        <p className="text-body text-text-secondary">
          A few familiar faces have been thinking about you.
        </p>
      </div>

      {/* Continue talking */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-body font-semibold text-text-primary">Continue talking</p>
          <button
            type="button"
            onClick={() => onNavigate("conversations")}
            className="text-caption font-medium text-accent-strong"
          >
            See all
          </button>
        </div>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {CONTINUE_TALKING.map((conversation) => {
            const character = DISCOVER_CHARACTERS.find((c) => c.id === conversation.characterId);
            if (!character) return null;
            return (
              <GlassPanel
                key={character.id}
                level={1}
                className="flex w-64 shrink-0 items-center gap-3 p-3"
              >
                <Avatar name={character.name} hue={character.hue} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-caption font-semibold text-text-primary">{character.name}</p>
                  <p className="truncate text-[0.75rem] text-text-tertiary">
                    {conversation.lastMessage}
                  </p>
                  <p className="text-[0.7rem] text-text-tertiary">{conversation.lastActive}</p>
                </div>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-text-tertiary" />
              </GlassPanel>
            );
          })}
        </div>
      </section>

      {/* Discover characters */}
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {DISCOVER_CHARACTERS.map((character) => (
            <GlassPanel
              key={character.id}
              level={1}
              className="relative flex flex-col items-center gap-2 p-4 text-center"
            >
              {character.featured && (
                <span className="absolute right-2 top-2 rounded-full bg-coral px-2 py-0.5 text-[0.65rem] font-medium text-white">
                  Featured
                </span>
              )}
              <Avatar name={character.name} hue={character.hue} size="lg" />
              <p className="text-caption font-semibold text-text-primary">{character.name}</p>
              <p className="line-clamp-2 text-[0.75rem] leading-snug text-text-tertiary">
                {character.tagline}
              </p>
            </GlassPanel>
          ))}
        </div>
      </section>

      {/* Create character CTA */}
      <GlassPanel level={2} className="flex items-center gap-4 p-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent-strong">
          <PlusIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-text-primary">Build your own character</p>
          <p className="text-caption">Give them a name, a personality, a voice of their own.</p>
        </div>
        <Button variant="primary" onClick={() => onNavigate("create")}>
          Create
        </Button>
      </GlassPanel>
    </div>
  );
}
