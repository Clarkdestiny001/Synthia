interface PlaceholderScreenProps {
  title: string;
}

export function PlaceholderScreen({ title }: PlaceholderScreenProps) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-heading text-text-primary">{title}</p>
      <p className="text-body text-text-secondary">This part of Synthia is still being built.</p>
    </div>
  );
}
