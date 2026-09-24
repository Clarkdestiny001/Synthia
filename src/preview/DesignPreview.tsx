import { GlassPanel } from "../components/GlassPanel";
import { Button } from "../components/Button";
import { useTheme } from "../theme/ThemeProvider";

export function DesignPreview() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="atmosphere min-h-full px-4 py-10 sm:px-8 md:py-16">
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        {/* Header + theme toggle */}
        <div className="flex items-center justify-between">
          <h1 className="text-display text-text-primary">Design foundation</h1>
          <Button variant="secondary" onClick={toggleTheme}>
            Switch to {theme === "light" ? "dark" : "light"}
          </Button>
        </div>

        {/* Typography scale */}
        <GlassPanel level={1} className="flex flex-col gap-3">
          <p className="text-heading text-text-primary">Typography hierarchy</p>
          <p className="text-display text-text-primary">Display text</p>
          <p className="text-heading text-text-primary">Heading text</p>
          <p className="text-body text-text-primary">
            Body text — the size used for chat messages and descriptions, set at a
            comfortable 16px with 1.5 line-height for easy reading.
          </p>
          <p className="text-caption">Caption text — timestamps and metadata</p>
        </GlassPanel>

        {/* Glass levels */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <GlassPanel level={1}>
            <p className="text-heading text-text-primary mb-2">Glass — Level 1</p>
            <p className="text-body text-text-secondary">
              Resting glass. Used for cards and panels — a character card, a chat
              container.
            </p>
          </GlassPanel>
          <GlassPanel level={2}>
            <p className="text-heading text-text-primary mb-2">Glass — Level 2</p>
            <p className="text-body text-text-secondary">
              Elevated glass. Used for modals and the thing you're actively focused
              on right now.
            </p>
          </GlassPanel>
        </div>

        {/* Buttons / controls */}
        <GlassPanel level={1} className="flex flex-wrap items-center gap-4">
          <Button variant="primary">Talk to character</Button>
          <Button variant="secondary">Secondary action</Button>
          <button className="rounded-full bg-coral px-4 py-1.5 text-caption font-medium text-white">
            Featured
          </button>
        </GlassPanel>

        {/* Focus state demo */}
        <GlassPanel level={1} className="flex flex-col gap-3">
          <p className="text-heading text-text-primary">Focus state</p>
          <p className="text-body text-text-secondary">Tab to this input to see the focus ring:</p>
          <input
            type="text"
            placeholder="Say something..."
            className="rounded-md border border-[var(--glass-1-border)] bg-transparent px-4 py-2.5 text-body text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </GlassPanel>

        {/* Responsive grid preview */}
        <div>
          <p className="text-heading text-text-primary mb-3">Responsive card grid</p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {["Aria", "Kestrel", "Nova", "Sable", "Wren", "Orin"].map((name) => (
              <GlassPanel key={name} level={1} className="flex flex-col items-center gap-2 p-4">
                <div className="h-16 w-16 rounded-full bg-accent/20" />
                <p className="text-caption text-text-primary">{name}</p>
              </GlassPanel>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
