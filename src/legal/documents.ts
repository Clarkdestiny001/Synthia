/**
 * The Terms of Service and the Privacy Policy, as data. English only.
 *
 * Rules for this file:
 *  - Every statement about data describes what the app and its backend do today. Nothing here promises a feature, a
 *    period, a security level or a legal status that the implementation cannot support, and nothing claims compliance.
 *  - Synthia is run by an individual, not a registered company. No postal address is published here on purpose.
 *  - The two facts that are not known yet (the operator's name and a contact email) are NOT invented. They are written
 *    with pending(...), which shows a highlighted "[To be added by the operator: ...]" marker. Replace the two values in
 *    the PENDING table below once they are decided, and the markers disappear.
 *  - The version shown on each document is TERMS_VERSION / PRIVACY_VERSION from lib/agePolicy, the same values recorded
 *    in legal_acceptances. If the meaning of a document changes after people accepted it, bump the version there and in
 *    policy_settings together, so that acceptances are recorded against the right text.
 */
import { PRIVACY_VERSION, TERMS_VERSION } from "../lib/agePolicy";

export type LegalDocId = "terms" | "privacy";

export type LegalBlock = { kind: "p"; text: string } | { kind: "list"; items: string[] };

export interface LegalSection {
  id: string;
  heading: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  id: LegalDocId;
  title: string;
  version: string;
  updated: string;
  intro: string[];
  sections: LegalSection[];
}

/** Marker that LegalDocScreen highlights. Anything that starts with this text is a gap the operator must fill. */
export const PENDING_PREFIX = "[To be added by the operator";

function pending(what: string): string {
  return `${PENDING_PREFIX}: ${what}]`;
}

/** The single place for facts that are not known yet. Replace a value with the real text and the marker disappears. */
export const PENDING = {
  operatorName: pending("the name of the person who runs Synthia"),
  contactEmail: pending("an email address for questions and requests"),
} as const;

const UPDATED = "26 December 2026";

const WHO = "Synthia is run by an individual, not by a registered company: " + PENDING.operatorName + ". Contact: " + PENDING.contactEmail + ".";

const terms: LegalDocument = {
  id: "terms",
  title: "Terms of Service",
  version: TERMS_VERSION,
  updated: UPDATED,
  intro: [
    "These are the rules for using Synthia, an app where you chat with AI characters. By ticking the Terms box when you register, you agree to them.",
    WHO,
  ],
  sections: [
    {
      id: "account",
      heading: "1. Your account",
      blocks: [
        {
          kind: "p",
          text: "To register, Synthia asks for your date of birth and the country or region where you live, then an email address and a password. If you sign in with Google, it asks for your date of birth and country afterwards, before you can use the app.",
        },
        {
          kind: "p",
          text: "Synthia has an age requirement and a country availability rule, and checks them on its servers. At the time of writing the minimum age is 18, and Synthia is not open in every country or region. These rules can change. Please give your real date of birth and country. Giving false details to get around the rules is not allowed, and the account can be closed.",
        },
        {
          kind: "p",
          text: "Keep your password to yourself. You are responsible for what happens under your account.",
        },
        {
          kind: "p",
          text: "Synthia records which version of these Terms and of the Privacy Policy you accepted, and when. If a new version is published, you may be asked to accept it again.",
        },
      ],
    },
    {
      id: "use",
      heading: "2. Rules for using Synthia",
      blocks: [
        { kind: "p", text: "Do not use Synthia to:" },
        {
          kind: "list",
          items: [
            "break the law, or help someone else break it;",
            "create, ask for or share sexual content involving minors, or anything that endangers children;",
            "harass, threaten or target other people, or share their private information;",
            "pretend to be a real person in order to deceive;",
            "get around Synthia's age, country, safety or usage limits;",
            "attack, overload or copy the service, or try to reach data that is not yours.",
          ],
        },
        {
          kind: "p",
          text: "Synthia may refuse or limit some requests and may remove content that breaks these rules. You can flag a problem with the Report tools in the app.",
        },
      ],
    },
    {
      id: "ai",
      heading: "3. AI characters",
      blocks: [
        {
          kind: "list",
          items: [
            "Characters are AI. They are not real people, even if a character is written as one.",
            "Replies are generated automatically and can be wrong, out of date or inappropriate. Check anything important elsewhere.",
            "A character is not a doctor, lawyer, financial adviser or therapist, and its replies are not professional advice. If you are in danger or in crisis, contact local emergency services or someone you trust.",
            "Do not share passwords, financial details or other secrets in a chat.",
            "Your messages are sent to AI providers so that a character can reply. When a message needs current information, a live web lookup can be made through a provider. The Privacy Policy says who receives what.",
          ],
        },
      ],
    },
    {
      id: "content",
      heading: "4. Characters and content you create",
      blocks: [
        {
          kind: "p",
          text: "You can create characters and set each one to private or public. You keep whatever rights you have in what you create. You allow Synthia to store it, to show public characters to other people in the app, and to send the relevant text to AI providers so the character can work.",
        },
        {
          kind: "p",
          text: "You are responsible for what you create and upload. Only use pictures and text you have the right to use. Public characters can be seen by other people, and a character's avatar picture can be opened by anyone who has its link. Content that breaks these Terms can be removed.",
        },
        {
          kind: "p",
          text: "The app, its design and its built-in characters belong to the operator. You may use the app for yourself, and nothing more.",
        },
      ],
    },
    {
      id: "features",
      heading: "5. Memories, reminders and voice",
      blocks: [
        {
          kind: "list",
          items: [
            "Memories: characters may keep short memories about you and notes about past chats. You can view and delete memories, or pause new ones, on the Memory page in your Profile.",
            "Reminders: a character can create a reminder when you ask in a chat. Reminders appear inside Synthia and can arrive late or not at all, for example if the service is down or quiet hours hold them back. Do not rely on them for anything urgent or safety-critical, such as medication.",
            "Voice: character messages can be read aloud. Image generation is switched off at the time of writing.",
            "Features can change, pause or be removed.",
          ],
        },
      ],
    },
    {
      id: "payments",
      heading: "6. Payments and limits",
      blocks: [
        {
          kind: "p",
          text: "At the time of writing, Synthia takes no payments and has no paid plans. If that changes, the price and main terms will be shown before you pay, and these Terms will be updated. Synthia can limit some actions, for example live web lookups, messages or uploads, to keep the service running. Limits can change.",
        },
      ],
    },
    {
      id: "ending",
      heading: "7. Suspension and ending your account",
      blocks: [
        {
          kind: "p",
          text: "An account can be restricted, suspended or closed if it breaks these Terms, if the age or country rules do not allow it, if the law requires it, or if it puts others or the service at risk.",
        },
        {
          kind: "p",
          text: "You can stop using Synthia at any time, and you can delete your account yourself in the app: Profile, Account details, Delete account. Deleting it is permanent.",
        },
      ],
    },
    {
      id: "liability",
      heading: "8. Availability and liability",
      blocks: [
        {
          kind: "p",
          text: "Synthia depends on other services, such as hosting, a database and AI providers. It can be slow, down, wrong or changed at any time, and it is provided as it is. To the extent the law allows, the operator is not responsible for losses that come from using Synthia, being unable to use it, or its AI-generated content. Nothing here limits rights that the law gives you and that cannot be limited, including your rights as a consumer where you live.",
        },
      ],
    },
    {
      id: "changes",
      heading: "9. Changes to these Terms",
      blocks: [
        {
          kind: "p",
          text: "These Terms can change, for example when features or the law change. The version and date at the top show which text applies. If a change matters, you will be told in the app and may be asked to accept it. If you keep using Synthia after a change takes effect, the new Terms apply to you.",
        },
      ],
    },
    {
      id: "contact",
      heading: "10. Contact and complaints",
      blocks: [
        {
          kind: "p",
          text: "For questions, complaints or problems, email " + PENDING.contactEmail + ". For content or safety problems you can also use the Report tools in the app.",
        },
      ],
    },
  ],
};

const privacy: LegalDocument = {
  id: "privacy",
  title: "Privacy Policy",
  version: PRIVACY_VERSION,
  updated: UPDATED,
  intro: [
    "This explains what personal information Synthia handles, why, who receives it and what you can do about it. It describes how the app works at the time of writing. Where something is not decided yet, it says so.",
    WHO + " The operator decides how your personal information is used.",
  ],
  sections: [
    {
      id: "registration",
      heading: "1. What you give when you register",
      blocks: [
        {
          kind: "list",
          items: [
            "Your date of birth and the country or region where you live.",
            "Your email address and password if you register with email. Passwords are handled by the sign-in service (Supabase Auth). Synthia's own code does not read or store them.",
            "If you sign in with Google, the account details that provider shares, such as your email address.",
            "A record that you accepted the Terms and this Policy: which version, when, and where in the app.",
            "Optional profile details you add later, such as your name and gender. Characters are given your name and pronouns so they can talk to you properly.",
          ],
        },
        { kind: "p", text: "Synthia does not ask for your postal address." },
      ],
    },
    {
      id: "age",
      heading: "2. How date of birth and country are used",
      blocks: [
        {
          kind: "list",
          items: [
            "They are used to check the age requirement and country availability. Your date of birth is kept in a protected record that cannot be edited from the app after registration.",
            "Characters and AI providers do not get your date of birth. Characters are only told an age band, for example that you are an adult.",
            "Your country and any changes to it are stored. The hosting platform also infers an approximate country from your network connection, and Synthia compares it with what you declared.",
            "Each eligibility decision is logged with your account identifier, the decision, the reason, the country and the policy version. If you ask for a review of a decision, that request and its outcome are stored.",
            "An account that does not meet the age requirement can be removed.",
          ],
        },
      ],
    },
    {
      id: "chats",
      heading: "3. Chats and memories",
      blocks: [
        {
          kind: "list",
          items: [
            "Your chats are stored: your messages, the replies, times, the character, and any thumbs feedback you give.",
            "Files you attach are uploaded to private storage in a folder named with your account identifier, and sent with the message to the AI provider so the character can respond.",
            "Characters keep memories about you and short summaries of past chats, so conversations can continue. An AI provider writes these from your conversation. You can view and delete them on the Memory page, import memories there, or pause new ones. There is no button to delete a whole chat yet.",
          ],
        },
      ],
    },
    {
      id: "characters",
      heading: "4. Characters you create",
      blocks: [
        {
          kind: "p",
          text: "A character stores its name, avatar, personality, backstory, rules, voice, gender, visibility and you as its owner. Private characters are for you. Public characters are visible to other people in the app. Avatar pictures are held in public storage, so anyone with the picture's link can open it. You can delete an unfinished character draft in the app. There is no button yet to delete a finished character or its avatar picture, so ask the operator (section 14).",
        },
      ],
    },
    {
      id: "voice",
      heading: "5. Voice and images",
      blocks: [
        {
          kind: "list",
          items: [
            "Read aloud: the text of the message (up to 1,000 characters), the chosen voice and the language are sent to Cartesia, which returns audio. Synthia's own code does not log the text. If the voice service is unavailable, the message is simply not read aloud. The app does not fall back to your device's voice.",
            "Synthia does not record your microphone. There is no voice input in the app at the time of writing.",
            "Image generation is switched off at the time of writing. If it is switched on, your request text would go to a Google image model, and this Policy will be updated first.",
          ],
        },
      ],
    },
    {
      id: "reminders",
      heading: "6. Reminders",
      blocks: [
        {
          kind: "p",
          text: "When you ask for a reminder, Synthia stores its title, the chat and character, the event time, the time to send it and its status. Your reminder settings (time zone, quiet hours, a daily maximum and per-character choices) are stored too. A scheduled job on the server creates the message in the app when it is due. Reminders are shown in the app only. Synthia does not send them by email or phone notification.",
        },
      ],
    },
    {
      id: "reports",
      heading: "7. Reports and feedback",
      blocks: [
        {
          kind: "p",
          text: "If you report an avatar or a problem, or send feedback, Synthia stores the report, its category, what you wrote and, if you choose, a copy of the messages you selected. Reports go to the operator and authorised administrators, not to the character.",
        },
      ],
    },
    {
      id: "providers",
      heading: "8. AI providers and other services",
      blocks: [
        { kind: "p", text: "Synthia uses these services to run. Each one gets what it needs for its job and has its own privacy terms for what it receives." },
        {
          kind: "list",
          items: [
            "Google (Gemini): receives your recent messages, character details, your name, gender and age band, and relevant memories, to write replies and work out memories. It also runs live web lookups, where parts of your message become search queries, and would run image generation if that is switched on.",
            "Groq: receives the same kind of content when it writes a reply or works out memories, and runs a backup browser search. It can be used when another provider is busy or fails.",
            "Cartesia: receives the text to be read aloud.",
            "Supabase: hosts the database, sign-in and file storage. Synthia's database is in the UK (London) region.",
            "Vercel: hosts the app and the server code that talks to the providers. It processes requests, including your network address.",
            "Google: only if you choose to sign in with it.",
          ],
        },
        {
          kind: "p",
          text: "Synthia's server code is written to log only counts and technical status, not the text of your messages, your API keys or your personal details. That is how it is meant to work, not a guarantee. The providers and the host keep their own technical logs under their own rules. There are no advertising or analytics tools in the app at the time of writing.",
        },
      ],
    },
    {
      id: "device",
      heading: "9. What stays on your device",
      blocks: [
        {
          kind: "p",
          text: "Your theme, background, text size, font and voice choices are saved in your browser only. The sign-in service keeps your session in your browser's storage, and the app keeps the email address of a sign-up that is waiting for verification, so the verify page can continue after a reload.",
        },
      ],
    },
    {
      id: "security",
      heading: "10. Storage and security",
      blocks: [
        {
          kind: "p",
          text: "Your data is stored with Supabase and Vercel. Tables that hold your data have access rules so signed-in people can only reach their own rows through the app. Age, country, acceptance and decision records are only reachable through protected server functions, and provider keys stay on the server. No system is perfectly secure, and this Policy does not promise that your information can never be accessed without permission.",
        },
      ],
    },
    {
      id: "retention",
      heading: "11. How long it is kept",
      blocks: [
        {
          kind: "p",
          text: "No fixed retention periods have been set, and nothing is deleted automatically at the moment. Chats, memories, characters, reminders, reports, feedback and the age and eligibility records are kept until they are deleted. A memory can be saved with an end date, but nothing removes it when that date passes. What you can delete yourself, and what only the operator can delete, is in section 14.",
        },
      ],
    },
    {
      id: "sharing",
      heading: "12. Who can see it, and other countries",
      blocks: [
        {
          kind: "list",
          items: [
            "The services in section 8, as described there.",
            "Other users, for what you make public: public characters and their avatars.",
            "The operator and authorised administrators, to run the service, handle reports and keep it safe.",
            "Authorities, if the law requires it or to protect people from serious harm.",
          ],
        },
        {
          kind: "p",
          text: "Your information can leave the country where you live. Synthia's database is in the UK (London). The server code runs on Vercel in the United States (Washington, DC area, by default). Google, Groq and Cartesia are US companies, and where exactly they process information has not been checked. Supabase and Vercel say in their public terms that they use standard contractual clauses for transfers, and Vercel also says it is certified under the EU-US Data Privacy Framework. The operator has not made a separate transfer assessment and cannot promise that these arrangements give the same protection as the law where you live.",
        },
      ],
    },
    {
      id: "basis",
      heading: "13. Why your information is used",
      blocks: [
        {
          kind: "list",
          items: [
            "To run your account, chats, memories, characters, reminders and read-aloud voice, which is the service you signed up for.",
            "To check age and country, keep an eligibility log, handle reports and keep the service safe and lawful. The operator relies on a legitimate interest in running an adults-only service safely for these.",
          ],
        },
        {
          kind: "p",
          text: "Synthia does not ask you for sensitive information. If you write it in a chat, it is handled like any other message. Where the law needs a legal basis, these are the ones the operator currently relies on. The operator is not a lawyer and has not had them reviewed.",
        },
      ],
    },
    {
      id: "rights",
      heading: "14. Your rights",
      blocks: [
        {
          kind: "p",
          text: "Depending on where you live, including in the EU and the UK, you may have the right to ask for a copy of your personal data, to correct it, to delete it, to restrict or object to its use, to receive it in a portable form, and to withdraw consent. You can also complain to your local data protection authority.",
        },
        { kind: "p", text: "In the app you can:" },
        {
          kind: "list",
          items: [
            "edit your profile details and remove your profile picture,",
            "view and delete individual memories, remove memory sharing and pause new memories,",
            "delete unfinished character drafts,",
            "delete your account (Profile, Account details, Delete account).",
          ],
        },
        { kind: "p", text: "Only the operator can do the rest, because the app has no buttons for them yet:" },
        {
          kind: "list",
          items: [
            "delete a chat, a finished character or its avatar picture, a reminder or a report, without deleting the whole account,",
            "give you a copy of your data (there is no export tool, so it would be prepared by hand),",
            "correct your date of birth or country.",
          ],
        },
        {
          kind: "p",
          text: "To make a request, email " + PENDING.contactEmail + " from the address you registered with, so the request can be matched to your account. Requests are handled by one person by hand. No response time has been set. When you delete your account in the app, it removes your sign-in, chats, memories, characters, reminders, reports, feedback and the age, country and acceptance records tied to the account, and your uploaded pictures and files. Characters you made are deleted for everyone, including other people's chats with them. A few records are kept without your name or email: the age and country check log, the policy decision log and the usage counts. They are linked only to an ID that no longer belongs to any account.",
        },
      ],
    },
    {
      id: "children",
      heading: "15. Age",
      blocks: [
        {
          kind: "p",
          text: "Synthia is currently only for adults (18 and over). An account that does not meet the age requirement can be removed. If you think a child is using Synthia, please tell us.",
        },
      ],
    },
    {
      id: "changes",
      heading: "16. Changes",
      blocks: [
        {
          kind: "p",
          text: "This Policy will be updated when things change, for example when image generation is switched on or a new provider is added. The version and date at the top show which text applies, and you may be asked to accept a new version.",
        },
      ],
    },
  ],
};

export const LEGAL_DOCUMENTS: Record<LegalDocId, LegalDocument> = { terms, privacy };

export function getLegalDocument(id: LegalDocId): LegalDocument {
  return LEGAL_DOCUMENTS[id];
}

/** All the text of a document in one string, for tests. */
export function documentText(doc: LegalDocument): string {
  const parts: string[] = [doc.title, ...doc.intro];
  for (const section of doc.sections) {
    parts.push(section.heading);
    for (const block of section.blocks) parts.push(...(block.kind === "p" ? [block.text] : block.items));
  }
  return parts.join("\n");
}
