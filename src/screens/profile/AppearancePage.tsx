import { useState } from "react";
import { AppBackgroundSetting } from "../../components/BackgroundPicker";
import { MoonIcon, SunIcon } from "../../components/icons";
import { PhoneIcon } from "../../components/settingsIcons";
import { useTheme } from "../../theme/ThemeProvider";
import {
  FONT_SIZES,
  FONT_STYLES,
  getFontSize,
  getFontStyle,
  setFontSize,
  setFontStyle,
  type FontSize,
  type FontStyle,
} from "../../theme/displayPrefs";
import { OptionGrid, Section } from "./ui";

/** Theme, Background, Font size and Font style. Every control here changes something real and is saved. */
export function AppearancePage() {
  const { preference, setPreference, theme } = useTheme();
  const [size, setSize] = useState<FontSize>(getFontSize);
  const [style, setStyle] = useState<FontStyle>(getFontStyle);

  return (
    <>
      <Section
        title="Theme"
        hint={preference === "system" ? `Following your phone. Right now that means ${theme}.` : "System default follows your phone's light or dark setting."}
      >
        <OptionGrid
          label="Theme"
          value={preference}
          onChange={setPreference}
          options={[
            { value: "light", label: "Light", icon: SunIcon },
            { value: "dark", label: "Dark", icon: MoonIcon },
            { value: "system", label: "System default", icon: PhoneIcon },
          ]}
        />
      </Section>

      <Section title="Background">
        <div className="p-3">
          <AppBackgroundSetting />
        </div>
      </Section>

      <Section title="Font size" hint="Changes text across the whole app. Saved on this device.">
        <OptionGrid
          label="Font size"
          value={size}
          columns={4}
          onChange={(next) => {
            setSize(next);
            setFontSize(next);
          }}
          options={FONT_SIZES.map((item) => ({ value: item.value, label: item.label }))}
        />
        <p className="border-t border-[var(--glass-1-border)] px-4 py-3 text-body text-text-secondary">
          This is how your text will look.
        </p>
      </Section>

      <Section title="Font style" hint="Saved on this device. Each option shows its own look.">
        <OptionGrid
          label="Font style"
          value={style}
          onChange={(next) => {
            setStyle(next);
            setFontStyle(next);
          }}
          options={FONT_STYLES.map((item) => ({ value: item.value, label: item.label, style: { fontFamily: item.family } }))}
        />
      </Section>
    </>
  );
}
