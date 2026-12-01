/**
 * Copy and share helpers for message actions. Both work on phones:
 * `navigator.share` opens the system share sheet where it exists, and
 * anything unsupported falls back to copying.
 */

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the older method below.
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/** Opens the share sheet if the device has one, otherwise copies the text. */
export async function shareText(text: string, title: string): Promise<ShareOutcome> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch (error) {
      // Closing the share sheet without choosing anything is not an error.
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }

  return (await copyToClipboard(text)) ? "copied" : "failed";
}
