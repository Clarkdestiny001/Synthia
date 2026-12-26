import { useT } from "../../i18n";
import { InfoCard, PrimaryButton, Row, Section } from "./ui";
import { openLegalDoc } from "../../legal/legalViewer";
import { FlagIcon, ChatIcon } from "../../components/icons";
import { ShieldIcon } from "../../components/settingsIcons";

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
        <p>{t("profile.legal.reportHint")}</p>
      </InfoCard>
      <Section title={t("profile.legal.reportSection")}>
        <Row icon={FlagIcon} label={t("profile.reportAvatar")} onClick={onReportAvatar} />
        <Row icon={ChatIcon} label={t("profile.reportProblem")} onClick={onReportProblem} />
      </Section>
      <Section title={t("profile.legal.termsTitle")}>
        <Row icon={ShieldIcon} label={t("legal.terms.title")} onClick={() => openLegalDoc("terms")} />
        <Row icon={ShieldIcon} label={t("legal.privacy.title")} onClick={() => openLegalDoc("privacy")} />
      </Section>
    </>
  );
}
