import { useT } from "../i18n";

interface PlaceholderScreenProps {
  title: string;
}

export function PlaceholderScreen({ title }: PlaceholderScreenProps) {
  const { t } = useT();
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-heading text-text-primary">{title}</p>
      <p className="text-body text-text-secondary">{t("app.placeholder.body")}</p>
    </div>
  );
}
