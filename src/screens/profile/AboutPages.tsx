import { useT } from "../../i18n";
import { InfoCard, PrimaryButton, Row, Section, ComingSoon } from "./ui";
import { FlagIcon, ChatIcon } from "../../components/icons";

export function AboutPage() {
  const { t } = useT();
  const host = typeof window !== "undefined" ? window.location.host : "";
  return (
    <>
      <InfoCard title="Synthia">
        <p>{t("profile.about.intro")}</p>
        <p>{t("profile.about.notReal")}</p>
      </InfoCard>
      <Section>
        <Row icon={FlagIcon} label={t("profile.about.address")} value={host || "synthiaai.vercel.app"} />
      </Section>
    </>
  );
}

export function UpdatesPage() {
  const { t } = useT();
  return (
    <>
      <InfoCard title={t("profile.updates.title")}>
        <p>{t("profile.updates.body1")}</p>
        <p>{t("profile.updates.body2")}</p>
      </InfoCard>
      <PrimaryButton onClick={() => window.location.reload()}>{t("profile.updates.reload")}</PrimaryButton>
    </>
  );
}

export function LegalPage({ onReportAvatar, onReportProblem }: { onReportAvatar: () => void; onReportProblem: () => void }) {
  const { t } = useT();
  return (
    <>
      <InfoCard title={t("profile.legal.title")}>
        <p>{t("profile.legal.ai")}</p>
        <p>{t("profile.legal.age")}</p>
        <p>{t("profile.legal.reportHint")}</p>
      </InfoCard>
      <Section title={t("profile.legal.reportSection")}>
        <Row icon={FlagIcon} label={t("profile.reportAvatar")} onClick={onReportAvatar} />
        <Row icon={ChatIcon} label={t("profile.reportProblem")} onClick={onReportProblem} />
      </Section>
      <ComingSoon title={t("profile.legal.termsTitle")}>
        <p>{t("profile.legal.termsBody")}</p>
      </ComingSoon>
    </>
  );
}
