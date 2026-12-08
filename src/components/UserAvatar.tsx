import { useEffect, useState } from "react";
import { UserIcon } from "./icons";

interface UserAvatarProps {
  /** The saved picture. Missing or broken means the fallback is shown. */
  url?: string;
  /** Used for the fallback letter. */
  name?: string;
  /** Size and text size, for example "h-20 w-20 text-[2rem]". */
  className?: string;
  /** Fallback when there is no name: a person icon instead of a letter. */
  iconClassName?: string;
}

/** The person's picture in a circle, or their first letter on the accent colour when they have none. */
export function UserAvatar({ url, name, className = "h-10 w-10", iconClassName = "h-1/2 w-1/2" }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  const showPicture = Boolean(url) && !failed;
  const letter = (name ?? "").trim().charAt(0).toUpperCase();

  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-strong font-semibold text-white ${className}`}
      data-user-avatar={showPicture ? "picture" : "fallback"}
    >
      {showPicture ? (
        <img src={url} alt="" draggable={false} onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : letter ? (
        <span aria-hidden="true">{letter}</span>
      ) : (
        <UserIcon className={iconClassName} />
      )}
    </span>
  );
}
