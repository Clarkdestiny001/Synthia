import { useState } from "react";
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
import { Segmented } from "./ui";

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

/** Theme, Font size and Font style. Every control here changes something real and is saved. */
export function AppearancePage() {
  const { t } = useT();
  const { preference, setPreference } = useTheme();
  const [size, setSize] = useState<FontSize>(getFontSize);
  const [style, setStyle] = useState<FontStyle>(getFontStyle);

  const heading = "px-1 text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary";

  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-2.5">
        <h2 className={heading}>{t("appearance.theme")}</h2>
        <Segmented
          label={t("appearance.theme")}
          value={preference}
          onChange={setPreference}
          options={[
            { value: "light", label: t("appearance.light"), icon: SunIcon },
            { value: "dark", label: t("appearance.dark"), icon: MoonIcon },
            { value: "system", label: t("appearance.system"), icon: PhoneIcon },
          ]}
        />
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className={heading}>{t("appearance.fontSize")}</h2>
        <Segmented
          label={t("appearance.fontSize")}
          value={size}
          onChange={(next) => {
            setSize(next);
            setFontSize(next);
          }}
          options={FONT_SIZES.map((item) => ({ value: item.value, label: t(SIZE_KEYS[item.value]) }))}
        />
        <p className="px-1 pt-1 text-body text-text-secondary">{t("appearance.sample")}</p>
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className={heading}>{t("appearance.fontStyle")}</h2>
        <Segmented
          label={t("appearance.fontStyle")}
          value={style}
          onChange={(next) => {
            setStyle(next);
            setFontStyle(next);
          }}
          options={FONT_STYLES.map((item) => ({ value: item.value, label: item.value === "default" ? item.label : t(STYLE_KEYS[item.value]), style: { fontFamily: item.family } }))}
        />
      </section>
    </div>
  );
}
