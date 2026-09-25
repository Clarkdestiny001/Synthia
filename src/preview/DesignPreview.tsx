import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import { useTheme } from "../theme/ThemeProvider";

const CHARACTERS = [
  { name: "Aria", trait: "Warm & curious" },
  { name: "Kestrel", trait: "Sharp & dry-witted" },
  { name: "Nova", trait: "Playful explorer" },
  { name: "Sable", trait: "Calm & guarded" },
  { name: "Wren", trait: "Gentle storyteller" },
  { name: "Orin", trait: "Bold strategist" },
];

export function DesignPreview() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="atmosphere min-h-full px-4 py-6 sm:px-8 sm:py-10 md:py-14">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 sm:gap-8">
        {/* Header + theme toggle — a page title, not a hero */}
        <div className="flex items-center justify-between">
          <h1 className="text-[1.375rem] sm:text-[1.75rem] font-semibold leading-tight tracking-tight text-text-primary">
            Design foundation
          </h1>
          <Button variant="ghost" onClick={toggleTheme}>
            {theme === "light" ? "Dark" : "Light"}
          </Button>
        </div>

        {/* Typography scale */}
        <GlassPanel level={1} className="flex flex-col gap-2">
          <p className="text-caption uppercase tracking-wide">Typography</p>
          <p className="text-[1.75rem] sm:text-[2.5rem] font-semibold leading-[1.1] tracking-tight text-text-primary">
            Display text
          </p>
          <p className="text-[1.25rem] sm:text-[1.625rem] font-semibold leading-snug text-text-primary">
            Heading text
          </p>
          <p className="text-body text-text-primary">
            Body text — 16px with 1.5 line-height, comfortable for chat messages.
          </p>
          <p className="text-caption">Caption — timestamps and metadata</p>
        </GlassPanel>

        {/* Glass levels */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <GlassPanel level={1}>
            <p className="text-body font-semibold text-text-primary mb-1">Glass — Level 1</p>
            <p className="text-caption">Resting surfaces: cards, chat container.</p>
          </GlassPanel>
          <GlassPanel level={2}>
            <p className="text-body font-semibold text-text-primary mb-1">Glass — Level 2</p>
            <p className="text-caption">Elevated: modals, the active focus.</p>
          </GlassPanel>
        </div>

        {/* Buttons — clear hierarchy: one primary, one ghost, one small semantic badge */}
        <GlassPanel level={1} className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="primary">Talk to character</Button>
            <Button variant="ghost">See profile</Button>
          </div>
          <span className="rounded-full bg-coral px-3 py-1 text-[0.75rem] font-medium text-white">
            Featured
          </span>
        </GlassPanel>

        {/* Focus state demo */}
        <GlassPanel level={1} className="flex flex-col gap-2">
          <p className="text-body font-semibold text-text-primary">Focus state</p>
          <input
            type="text"
            placeholder="Say something..."
            className="rounded-md border border-[var(--glass-1-border)] bg-transparent px-4 py-2.5 text-body text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </GlassPanel>

        {/* Responsive character card grid */}
        <div>
          <p className="text-body font-semibold text-text-primary mb-2">Characters</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {CHARACTERS.map((character) => (
              <GlassPanel
                key={character.name}
                level={1}
                className="flex items-center gap-3 p-3"
              >
                <div className="h-10 w-10 shrink-0 rounded-full bg-accent/25" />
                <div className="min-w-0">
                  <p className="text-caption font-semibold text-text-primary truncate">
                    {character.name}
                  </p>
                  <p className="text-[0.75rem] text-text-tertiary truncate">{character.trait}</p>
                </div>
              </GlassPanel>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
