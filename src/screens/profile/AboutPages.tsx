import { InfoCard, PrimaryButton, Row, Section, ComingSoon } from "./ui";
import { FlagIcon, ChatIcon } from "../../components/icons";

export function AboutPage() {
  const host = typeof window !== "undefined" ? window.location.host : "";
  return (
    <>
      <InfoCard title="Synthia">
        <p>An AI companion platform. Talk with AI characters, discover new ones, or create your own.</p>
        <p>Characters are AI, not real people.</p>
      </InfoCard>
      <Section>
        <Row icon={FlagIcon} label="Address" value={host || "synthiaai.vercel.app"} />
      </Section>
    </>
  );
}

export function UpdatesPage() {
  return (
    <>
      <InfoCard title="You are up to date by default">
        <p>
          Synthia is a web app. New versions go live on the server, and you get the newest one each time the app loads.
          There is nothing to download or install.
        </p>
        <p>If something looks out of date, reload to fetch the latest version.</p>
      </InfoCard>
      <PrimaryButton onClick={() => window.location.reload()}>Reload Synthia</PrimaryButton>
    </>
  );
}

export function LegalPage({ onReportAvatar, onReportProblem }: { onReportAvatar: () => void; onReportProblem: () => void }) {
  return (
    <>
      <InfoCard title="Staying safe">
        <p>Characters are AI. Don't share passwords or financial details in a chat.</p>
        <p>You must be at least 13 to use Synthia.</p>
        <p>If an avatar or a chat is not okay, report it. You can follow your reports in My reports.</p>
      </InfoCard>
      <Section title="Report">
        <Row icon={FlagIcon} label="Report an avatar" onClick={onReportAvatar} />
        <Row icon={ChatIcon} label="Report a problem" onClick={onReportProblem} />
      </Section>
      <ComingSoon title="Terms of Service and Privacy Policy">
        <p>These documents are not published yet. They will be linked here once they are.</p>
      </ComingSoon>
    </>
  );
}
