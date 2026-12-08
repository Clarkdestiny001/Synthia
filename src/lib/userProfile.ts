/**
 * What a person gives us when they create an account: their name, date of
 * birth and gender. It is stored on their Supabase account (user metadata)
 * and handed to the characters so they use the right name and pronouns.
 */

export type Gender = "male" | "female";

/** Youngest age that can create an account. */
export const MIN_AGE = 13;

export interface UserProfile {
  name?: string;
  gender?: Gender;
  /** Format YYYY-MM-DD. */
  dateOfBirth?: string;
  /** Public address of the saved profile picture. Only the address is kept on the account, never the image. */
  avatarUrl?: string;
}

type UserLike = { email?: string | null; user_metadata?: Record<string, unknown> } | null | undefined;

export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 40);
}

export function ageFromDateOfBirth(dateOfBirth: string, now: Date = new Date()): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const birth = new Date(year, month - 1, day);
  if (Number.isNaN(birth.getTime()) || birth.getMonth() !== month - 1 || birth.getDate() !== day) return undefined;

  let age = now.getFullYear() - year;
  if (now.getMonth() < month - 1 || (now.getMonth() === month - 1 && now.getDate() < day)) age -= 1;
  return age;
}

/** Returns a friendly message if something is wrong, or null when all is fine. */
export function validateSignUpProfile(input: { name: string; dateOfBirth: string; gender: Gender | null }): string | null {
  if (cleanName(input.name).length < 2) return "Enter your name.";
  if (!input.dateOfBirth) return "Enter your date of birth.";
  const age = ageFromDateOfBirth(input.dateOfBirth);
  if (age === undefined || age < 0 || age > 120) return "That date of birth doesn't look right.";
  if (age < MIN_AGE) return `You need to be at least ${MIN_AGE} to use Synthia.`;
  if (!input.gender) return "Choose male or female.";
  return null;
}

export function readUserProfile(user: UserLike): UserProfile {
  const meta = user?.user_metadata ?? {};
  const rawName = typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : "";
  const name = cleanName(rawName);
  const gender = meta.gender === "male" || meta.gender === "female" ? meta.gender : undefined;
  const dateOfBirth = typeof meta.date_of_birth === "string" ? meta.date_of_birth : undefined;
  const avatarUrl = typeof meta.avatar_url === "string" && meta.avatar_url.startsWith("https://") ? meta.avatar_url : undefined;
  return { name: name || undefined, gender, dateOfBirth, avatarUrl };
}

/** First name for greetings. Falls back to the start of the email for older accounts. */
export function displayFirstName(user: UserLike): string | undefined {
  const profile = readUserProfile(user);
  const source = profile.name ?? user?.email?.split("@")[0] ?? "";
  const first = source.split(/[\s._-]+/)[0];
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : undefined;
}

/** True once the person has given their name, date of birth and gender. */
export function isProfileComplete(user: UserLike): boolean {
  const profile = readUserProfile(user);
  return Boolean(profile.name && profile.gender && profile.dateOfBirth);
}
