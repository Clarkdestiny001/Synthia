interface AvatarProps {
  name: string;
  hue: number;
  size?: "sm" | "md" | "lg";
}

const SIZES: Record<NonNullable<AvatarProps["size"]>, number> = {
  sm: 40,
  md: 56,
  lg: 72,
};

export function Avatar({ name, hue, size = "md" }: AvatarProps) {
  const px = SIZES[size];
  const initial = name.charAt(0).toUpperCase();

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{
        width: px,
        height: px,
        fontSize: px * 0.4,
        backgroundColor: `hsl(${hue}, 48%, 58%)`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)",
      }}
    >
      {initial}
    </div>
  );
}
