import type { EvidenceMessage } from "./admin.repository";
import { formatWhen } from "./adminText";

/** The messages a person attached to a report, in order. The reporter's words and the character's words are labelled. */
export function EvidenceList({ messages, characterName }: { messages: EvidenceMessage[]; characterName: string }) {
  if (messages.length === 0) return <p className="px-1 text-[0.85rem] text-text-secondary">No messages were attached.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      {messages.map((message, index) => {
        const mine = message.role === "user";
        return (
          <div
            key={index}
            className={`max-w-[92%] rounded-2xl px-3 py-2 ${
              mine ? "self-end bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]" : "self-start bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]"
            }`}
          >
            <p className="text-[0.7rem] font-semibold text-text-tertiary">
              {mine ? "Reporter" : characterName || "Character"}
              {message.createdAt ? ` · ${formatWhen(message.createdAt)}` : ""}
            </p>
            <p className="whitespace-pre-wrap break-words text-[0.88rem] leading-snug text-text-primary">{message.content}</p>
          </div>
        );
      })}
    </div>
  );
}
