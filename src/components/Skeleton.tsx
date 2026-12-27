/** One loading block. Decorative: screen readers get the status line the screen itself provides. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton rounded-2xl ${className}`} />;
}

/** A grid of character tiles while characters load. Matches the two column grid used on Home and Discover. */
export function CharacterTilesSkeleton({ count = 4, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="grid grid-cols-2 gap-2.5">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="aspect-[3/4] w-full rounded-[1.5rem]" />
      ))}
    </div>
  );
}

/** Chat list cards while chats load. */
export function ChatCardsSkeleton({ count = 3, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-28 w-full rounded-[1.5rem]" />
      ))}
    </div>
  );
}
