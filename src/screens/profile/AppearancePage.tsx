import { useState } from "react";
import { AppBackgroundSetting } from "../../components/BackgroundPicker";
import { MoonIcon, SunIcon } from "../../components/icons";
import { useT } from "../../i18n";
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

const SIZE_KEYS = {
  small: "appearance.sizeSmall",
  default: "appearance.sizeDefault",
  large: "appearance.sizeLarge",
  xlarge: "appearance.sizeXLarge",
} as const;

const STYLE_KEYS = {
  system: "appearance.styleSystem",
  serif: "appearance.styleSerif",
} as const;

/** Theme, Background, Font size and Font style. Every control here changes something real and is saved. */
export function AppearancePage() {
  const { t } = useT();
  const { preference, setPreference, theme } = useTheme();
  const [size, setSize] = useState<FontSize>(getFontSize);
  const [style, setStyle] = useState<FontStyle>(getFontStyle);

  return (
    <>
      <Section
        title={t("appearance.theme")}
        hint={
          preference === "system"
            ? t("appearance.themeSystemNow", { theme: theme === "dark" ? t("appearance.dark") : t("appearance.light") })
            : t("appearance.themeHint")
        }
      >
        <OptionGrid
          label={t("appearance.theme")}
          value={preference}
          onChange={setPreference}
          options={[
            { value: "light", label: t("appearance.light"), icon: SunIcon },
            { value: "dark", label: t("appearance.dark"), icon: MoonIcon },
            { value: "system", label: t("appearance.system"), icon: PhoneIcon },
          ]}
        />
      </Section>

      <Section title={t("appearance.background")}>
        <div className="p-3">
          <AppBackgroundSetting />
        </div>
      </Section>

      <Section title={t("appearance.fontSize")} hint={t("appearance.fontSizeHint")}>
        <OptionGrid
          label={t("appearance.fontSize")}
          value={size}
          columns={4}
          onChange={(next) => {
            setSize(next);
            setFontSize(next);
          }}
          options={FONT_SIZES.map((item) => ({ value: item.value, label: t(SIZE_KEYS[item.value]) }))}
        />
        <p className="border-t border-[var(--glass-1-border)] px-4 py-3 text-body text-text-secondary">
          {t("appearance.sample")}
        </p>
      </Section>

      <Section title={t("appearance.fontStyle")} hint={t("appearance.fontStyleHint")}>
        <OptionGrid
          label={t("appearance.fontStyle")}
          value={style}
          onChange={(next) => {
            setStyle(next);
            setFontStyle(next);
          }}
          options={FONT_STYLES.map((item) => ({ value: item.value, label: item.value === "default" ? item.label : t(STYLE_KEYS[item.value]), style: { fontFamily: item.family } }))}
        />
      </Section>
    </>
  );
}
