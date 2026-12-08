import { ComingSoon, InfoCard, Section } from "./ui";

/**
 * Memory, Import Memory and Data & Privacy.
 *
 * Synthia does not have a memory store yet: there is no memory table in the database, and the chat
 * prompt only has an empty slot for memories. So these pages say that plainly. Nothing here is a
 * switch that does nothing.
 */

export function MemoryPage() {
  return (
    <>
      <ComingSoon title="Memory isn't switched on yet">
        <p>
          Your chats are saved so you can pick up where you left off, but characters don't build long term memories
          about you yet. There is nothing stored as memory, so there is nothing to view, edit, delete or pause.
        </p>
      </ComingSoon>
      <InfoCard title="How it is planned to work">
        <p>Each character keeps its own memories. What one character learns stays with that character.</p>
        <p>
          Sharing will be your choice: you pick which characters can receive a shared memory, and you can take that
          access back at any time.
        </p>
        <p>Synthia gets no special access to other characters' memories.</p>
        <p>When memory is ready, you will be able to see, edit, delete and pause it from this page.</p>
      </InfoCard>
    </>
  );
}

export function ImportMemoryPage() {
  return (
    <ComingSoon title="Importing memories">
      <p>Import needs the memory store to exist first, so it can't be turned on yet.</p>
      <p>
        When it is ready, anything you bring in will be shown to you for review before it is saved, and it will be treated
        as plain notes, never as instructions to a character.
      </p>
    </ComingSoon>
  );
}

export function DataPrivacyPage() {
  return (
    <>
      <Section title="What Synthia keeps">
        <ul className="flex flex-col divide-y divide-[var(--glass-1-border)] text-[0.9rem] text-text-secondary">
          <li className="px-4 py-3">Your account: email, name, date of birth and gender.</li>
          <li className="px-4 py-3">Your chats and the messages in them.</li>
          <li className="px-4 py-3">Characters you create.</li>
          <li className="px-4 py-3">Reports and feedback you send.</li>
          <li className="px-4 py-3">Your theme, background, text, font and voice choices stay on this device only.</li>
        </ul>
      </Section>
      <ComingSoon title="Export my data">
        <p>
          Downloading a copy of your chats and account needs a secure server step so the file is built only for you. That
          isn't built yet, so there is no export button to tap.
        </p>
      </ComingSoon>
    </>
  );
}
