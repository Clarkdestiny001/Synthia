/**
 * The Terms of Service and the Privacy Policy, as data. English only.
 *
 * Rules for this file:
 *  - Every statement about data describes what the app and its backend do today (see the delivery report for where each
 *    one comes from). Nothing here promises a feature, a period or a legal status that the implementation cannot support.
 *  - Business and legal facts that were not provided are NOT invented. They are written with pending(...), which shows
 *    a highlighted "[To be added by the operator: ...]" marker. Replace the marker text in the PENDING table below, in
 *    one place, once the real fact exists.
 *  - The version shown on each document is TERMS_VERSION / PRIVACY_VERSION from lib/agePolicy, the same values recorded
 *    in legal_acceptances. Change the text materially, then bump the version there and in policy_settings together.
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
  operatorName: pending("legal name of the person or company that runs Synthia"),
  operatorAddress: pending("postal address of the operator"),
  contactEmail: pending("contact email for legal and privacy requests"),
  governingLaw: pending("governing law and the courts that handle disputes"),
  euRepresentative: pending("EU or UK representative, if one is required"),
  legalBases: pending("legal basis for each use of personal data, to be confirmed with a qualified adviser"),
  retention: pending("how long each kind of data is kept"),
  transferMechanism: pending("the legal mechanism used for transfers outside the country where you live"),
  supervisoryAuthority: pending("the data protection authority the operator is registered with, if any"),
} as const;

const UPDATED = "26 December 2026";

const terms: LegalDocument = {
  id: "terms",
  title: "Terms of Service",
  version: TERMS_VERSION,
  updated: UPDATED,
  intro: [
    "These Terms of Service explain the rules for using Synthia, an app where you chat with AI characters. Please read them before you create an account. By ticking the Terms box when you register, you agree to them.",
    "Synthia is run by " + PENDING.operatorName + ", of " + PENDING.operatorAddress + ". In these Terms, \"we\", \"us\" and \"Synthia\" mean the operator.",
  ],
  sections: [
    {
      id: "registration",
      heading: "1. Eligibility and registering an account",
      blocks: [
        {
          kind: "p",
          text: "When you register, Synthia asks for your date of birth and the country or region where you live, and then for an email address and a password. You can also sign in with Google or Apple, in which case Synthia asks for your date of birth and country afterwards, before you can use the app.",
        },
        {
          kind: "p",
          text: "Synthia applies an age requirement and a country availability rule. At the time of writing, the minimum age to use Synthia is 18, and Synthia is not open in every country or region. These rules are checked on our servers, and they can change. If you do not meet them, you cannot create or keep an account.",
        },
        {
          kind: "p",
          text: "You must give your real date of birth and the country where you actually live. Giving false information to get around the age or country rules is a breach of these Terms, and we may close the account.",
        },
        {
          kind: "p",
          text: "Synthia records which version of these Terms and of the Privacy Policy you accepted, and when. If we publish a new version, we may ask you to accept it again before you continue.",
        },
      ],
    },
    {
      id: "account",
      heading: "2. Your account and your responsibilities",
      blocks: [
        {
          kind: "list",
          items: [
            "Keep your password and your sign-in methods to yourself. You are responsible for what happens under your account.",
            "Give us an email address you can receive mail at. Synthia sends a verification message to it.",
            "Tell us if you think someone else has used your account.",
            "One person should use one account. Do not let other people use yours.",
          ],
        },
      ],
    },
    {
      id: "use",
      heading: "3. Acceptable use",
      blocks: [
        { kind: "p", text: "You agree not to use Synthia to:" },
        {
          kind: "list",
          items: [
            "break the law or help someone else break it;",
            "create, request or share sexual content involving minors, or any content that sexualises or endangers children;",
            "harass, threaten, bully or target another person, or create content meant to do so;",
            "pretend to be a real person, or build a character that presents itself as a real, identifiable person in order to deceive;",
            "share other people's private information without their permission;",
            "get around Synthia's age, country, safety or usage restrictions, or help someone else do so;",
            "probe, attack, overload or disrupt Synthia or its servers, or try to reach data that is not yours;",
            "collect data from Synthia in bulk by automated means, or copy the service;",
            "use the AI's replies as a basis for decisions where a wrong answer could cause serious harm, without checking them elsewhere.",
          ],
        },
        {
          kind: "p",
          text: "Synthia may filter, refuse or limit some requests and may remove content that breaks these rules. The report tools in the app (Report an avatar, Report a problem) are there for you to flag content that is not okay.",
        },
      ],
    },
    {
      id: "ai",
      heading: "4. AI-generated content and character interactions",
      blocks: [
        {
          kind: "list",
          items: [
            "Characters on Synthia are AI. They are not real people, even when a character is described as one, and they do not have real feelings, experiences or relationships.",
            "Replies are generated automatically and can be wrong, out of date, invented or inappropriate. Check anything important somewhere reliable.",
            "A character is not a doctor, lawyer, financial adviser, therapist or emergency service, and its replies are not professional advice. If you are in danger or in crisis, contact local emergency services or a person you trust.",
            "Do not share passwords, financial details or other sensitive secrets in a chat.",
            "When a message needs current information, Synthia can run a live web lookup through an AI provider. Links shown as sources come from that lookup, and we cannot promise that the pages are accurate.",
            "Characters can remember things about you, as described in section 7 and in the Privacy Policy.",
          ],
        },
        {
          kind: "p",
          text: "Your messages are sent to AI providers so that a character can reply. The Privacy Policy says which providers and what they receive.",
        },
      ],
    },
    {
      id: "content",
      heading: "5. Characters and content you create",
      blocks: [
        {
          kind: "p",
          text: "You can create characters (name, avatar, personality, backstory and rules) and set each one to private or public. You keep whatever rights you have in what you create.",
        },
        {
          kind: "p",
          text: "You give Synthia permission to store your characters, chats and uploads, to show a public character to other people in the app, and to send the relevant text to AI providers so that the character can work. This permission is only for running and improving the safety of the service, and it lasts while the content is on Synthia.",
        },
        {
          kind: "p",
          text: "You are responsible for your characters and for what you upload. Only upload pictures and text you have the right to use. A public character, and the avatar picture of a character, can be seen by other people, and an avatar is held at an address that anyone who has the link can open.",
        },
        {
          kind: "p",
          text: "We may remove or restrict a character or a piece of content that breaks these Terms, and we may act on reports we receive.",
        },
      ],
    },
    {
      id: "features",
      heading: "6. Reminders and other features",
      blocks: [
        {
          kind: "p",
          text: "A character can create a reminder or a scheduled message when you ask for one in a chat. Reminders are delivered inside Synthia. They can arrive late or not at all, for example if the service is down or your settings, such as quiet hours, hold them back. Do not rely on them for anything urgent or safety-critical, such as medication or emergencies.",
        },
        {
          kind: "p",
          text: "Other features include read-aloud voices for character messages, attachments in chats, reports and feedback. Image generation exists in the code but is switched off at the time of writing. Features can change, pause or be removed.",
        },
      ],
    },
    {
      id: "memory",
      heading: "7. Memories",
      blocks: [
        {
          kind: "p",
          text: "Characters may keep short memories about you and notes about past chats, so that conversations can continue naturally. You can view and delete memories on the Memory page in your Profile. Deleting a memory does not delete the chat messages it came from.",
        },
      ],
    },
    {
      id: "payments",
      heading: "8. Subscriptions, payments and usage limits",
      blocks: [
        {
          kind: "p",
          text: "At the time of writing, Synthia does not take payments and there are no paid plans. If paid plans are introduced, the price and the main terms will be shown to you before you pay, and these Terms will be updated.",
        },
        {
          kind: "p",
          text: "Synthia already limits some actions, for example the number of live web lookups per person, and may limit messages, voice, uploads or other features to keep the service available and to control cost. Limits can change without notice.",
        },
      ],
    },
    {
      id: "suspension",
      heading: "9. Suspension and ending your account",
      blocks: [
        {
          kind: "p",
          text: "We may restrict, suspend or close an account if you break these Terms, if the age or country rules do not allow the account, if we are required to by law, or if your use puts other people or the service at risk. If an account is found not to meet the age requirement, it can be removed.",
        },
        {
          kind: "p",
          text: "You can stop using Synthia at any time. Synthia does not yet have a button to delete your account or to export your data. To ask for your account or data to be deleted, contact us using the details in section 14, and see the Privacy Policy for what happens to your data.",
        },
      ],
    },
    {
      id: "availability",
      heading: "10. Availability and limitations of the service",
      blocks: [
        {
          kind: "p",
          text: "Synthia depends on third parties, such as hosting, a database and AI providers. It may be slow, unavailable, wrong or changed at any time. We do not promise that it will be uninterrupted or error-free, and we may add, change or remove features.",
        },
        {
          kind: "p",
          text: "Synthia is provided as it is. To the extent the law allows, we are not responsible for losses that come from using or not being able to use Synthia, or from AI-generated content. Nothing in these Terms limits any right that the law gives you and that cannot be limited, including rights you may have as a consumer where you live.",
        },
      ],
    },
    {
      id: "ip",
      heading: "11. Intellectual property",
      blocks: [
        {
          kind: "p",
          text: "The Synthia app, its design, its built-in characters and its software belong to the operator or its licensors. These Terms give you the right to use the app for yourself, and nothing more.",
        },
        {
          kind: "p",
          text: "You keep the rights in your own content, subject to section 5. If you send feedback or ideas, we may use them without owing you anything.",
        },
      ],
    },
    {
      id: "changes",
      heading: "12. Changes to these Terms",
      blocks: [
        {
          kind: "p",
          text: "We may change these Terms, for example when features or the law change. The version number and the date at the top show which text applies. If a change matters, we will tell you in the app and may ask you to accept the new version. If you keep using Synthia after a change takes effect, the new Terms apply to you, unless the law requires something else.",
        },
      ],
    },
    {
      id: "disputes",
      heading: "13. Disputes",
      blocks: [
        {
          kind: "p",
          text: "If something goes wrong, please contact us first so we can try to fix it. These Terms are governed by: " + PENDING.governingLaw + ". If you are a consumer, you keep the rights that the mandatory law of the place where you live gives you.",
        },
      ],
    },
    {
      id: "contact",
      heading: "14. Contact",
      blocks: [
        { kind: "p", text: "Operator: " + PENDING.operatorName },
        { kind: "p", text: "Address: " + PENDING.operatorAddress },
        { kind: "p", text: "Email: " + PENDING.contactEmail },
        { kind: "p", text: "You can also use the report tools inside the app for content and safety problems." },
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
    "This Privacy Policy explains what personal information Synthia handles, why, who receives it and what choices you have. It describes how the app and its servers work at the time of writing. We have tried to say only what is true today, and where something is not decided yet, we say so.",
    "The operator of Synthia, who decides how your personal information is used, is " + PENDING.operatorName + ", of " + PENDING.operatorAddress + ". Contact: " + PENDING.contactEmail + ".",
  ],
  sections: [
    {
      id: "registration",
      heading: "1. What we collect when you register",
      blocks: [
        {
          kind: "list",
          items: [
            "Your date of birth and the country or region where you live, which you enter during registration.",
            "Your email address and password if you register with email. Passwords are handled by the sign-in service (Supabase Auth). Synthia's own code does not read or store your password.",
            "If you sign in with Google or Apple, the account details that provider shares with the sign-in service, such as your email address.",
            "A record that you accepted the Terms of Service and the Privacy Policy: which document, which version, when, and where in the app (registration or the age check).",
            "Optional profile details you add later, such as your name and gender. Your name and pronouns are given to characters so they can talk to you properly.",
          ],
        },
      ],
    },
    {
      id: "age",
      heading: "2. Date of birth, country and eligibility checks",
      blocks: [
        {
          kind: "list",
          items: [
            "Your date of birth is kept in a protected age record on our servers. It is used to decide whether you meet the age requirement. It cannot be edited from the app after registration.",
            "Characters and AI providers are not given your date of birth. Characters are only told an age band, for example whether you are an adult.",
            "The country you declare is stored, together with a history of changes to it. Our servers also read the country that the hosting platform infers from your network connection (an approximate, country-level hint) and compare it with what you declared.",
            "Each eligibility decision is written to a decision log with your account identifier, the decision, the reason, the country involved and the policy version. A separate audit record keeps a one-way hash of your identifier rather than the identifier itself.",
            "If you ask for a review of an age or country decision, we store that request, your reason and the outcome.",
            "If your account is found not to meet the age requirement, it can be removed.",
          ],
        },
      ],
    },
    {
      id: "chats",
      heading: "3. Conversations, attachments and character memories",
      blocks: [
        {
          kind: "list",
          items: [
            "Your chats are stored: the messages you send, the replies, the time, the character and the chat session, and any thumbs feedback you give on a reply.",
            "Files you attach to a message are uploaded to private storage, in a folder named with your account identifier, and sent along with the message to the AI provider so the character can respond.",
            "Characters keep memories about you and short summaries of past chats. A memory is a short note, with the character it belongs to. These are produced by an AI provider from your conversation, and you can view and delete them on the Memory page. You can also import memories there.",
            "Your memory setting (whether characters may keep new memories, which you can pause on the Memory page) is stored with your account. Some memories are given an expiry date.",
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
          text: "A character you create stores its name, avatar, personality, backstory, rules, voice choice, gender, visibility and your account as its owner. Private characters are for you. Public characters, including their name, avatar and description, are visible to other people in the app. Avatar pictures are held in a public storage area, so anyone who has the picture's address can open it.",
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
            "Read aloud: when you ask for a character message to be read aloud, the text of that message (up to 1,000 characters), the chosen voice and the language are sent to Cartesia, which returns the audio. Synthia does not log the text. If the voice service is unavailable or the language is not supported, the app can use your device's own voice instead, which stays on your device.",
            "Synthia does not record your microphone. There is no voice input in the app at the time of writing.",
            "Image generation is switched off at the time of writing. If it is switched on in the future, the text of your request would be sent to a Google image model, and this policy will be updated first.",
          ],
        },
      ],
    },
    {
      id: "reminders",
      heading: "6. Reminders and scheduled messages",
      blocks: [
        {
          kind: "p",
          text: "When you ask a character for a reminder, Synthia stores it: the chat and character it belongs to, its title, the time of the event and the time it should be sent, and its status. Your proactive message settings, including your time zone, quiet hours, a daily maximum and per-character settings, are stored as well. A scheduled job on our servers checks for reminders that are due and creates the message inside the app. Reminders are delivered in the app. Synthia does not send them by email or phone notification at the time of writing.",
        },
      ],
    },
    {
      id: "reports",
      heading: "7. Reports and feedback",
      blocks: [
        {
          kind: "p",
          text: "If you report an avatar or a problem, or send feedback, we store your report, the category, the details you wrote and, if you choose to attach them, a copy of the messages you selected. Reports are for Synthia's operator and are not shown to the character. Authorised administrators of the service can read reports and the actions taken on them.",
        },
      ],
    },
    {
      id: "providers",
      heading: "8. AI providers and other service providers",
      blocks: [
        { kind: "p", text: "Synthia uses these providers to run. Each one receives only what it needs for its job, and each has its own privacy terms that apply to what it receives." },
        {
          kind: "list",
          items: [
            "Google (Gemini): receives your recent messages, character details, your name, gender and age band, and relevant memories, to write replies and to work out memories. It also runs live web lookups, where parts of your message are used as search queries, and it is the provider for image generation if that is switched on.",
            "Groq: receives the same kind of content when it writes a reply or works out memories, and runs a browser search as a backup for live lookups. It may be used when another provider is busy or fails.",
            "Cartesia: receives the text to be read aloud, as described above.",
            "Supabase: hosts the database, sign-in and file storage. The database for Synthia is located in the UK (London) region.",
            "Vercel: hosts the app and the server code that talks to the providers. It processes requests, including your network address and the country it infers from it.",
            "Google and Apple: if you choose to sign in with them.",
          ],
        },
        {
          kind: "p",
          text: "Synthia's server routes are written not to log your messages, API keys or personal details. The providers and the hosting platform keep their own technical logs under their own rules.",
        },
        {
          kind: "p",
          text: "At the time of writing, Synthia has no advertising or analytics tools built into the app.",
        },
      ],
    },
    {
      id: "device",
      heading: "9. What stays on your device",
      blocks: [
        {
          kind: "p",
          text: "Your theme, background, text size, font and voice choices are saved in your browser on your device only. The sign-in service keeps your signed-in session in your browser's storage, and the app keeps the email address of a sign-up that is waiting for verification, so that the verify page can continue after a reload.",
        },
      ],
    },
    {
      id: "security",
      heading: "10. Storage and security",
      blocks: [
        {
          kind: "list",
          items: [
            "Tables that hold your data have row-level access rules, so signed-in people can only reach their own rows through the app.",
            "The age, country, acceptance and decision records are not reachable from the browser at all. They are read and written only through protected server functions.",
            "Provider keys are held on the server and are never sent to your browser.",
            "No system is perfectly secure. We cannot guarantee that your information will never be accessed without permission.",
          ],
        },
      ],
    },
    {
      id: "retention",
      heading: "11. How long we keep information",
      blocks: [
        {
          kind: "p",
          text: "Synthia has not yet set a general retention schedule. In practice, chats, memories, characters, reminders and reports are kept until they are deleted. You can delete memories and your own characters in the app. The database includes routines meant to delete unfinished social sign-ups and old eligibility decision logs after a set time, but we have not confirmed that they run on a schedule, so please do not treat them as a promise.",
        },
        { kind: "p", text: "Retention periods: " + PENDING.retention },
      ],
    },
    {
      id: "sharing",
      heading: "12. Who else can see your information",
      blocks: [
        {
          kind: "list",
          items: [
            "The providers in section 8, as described there.",
            "Other users, for what you make public: public characters and their avatars.",
            "The operator and authorised administrators, for running the service, handling reports and keeping it safe.",
            "Authorities or other parties, if the law requires it or to protect people from serious harm.",
          ],
        },
      ],
    },
    {
      id: "transfers",
      heading: "13. International transfers",
      blocks: [
        {
          kind: "p",
          text: "Our database is in the UK, but the providers and hosting platform in section 8 may process information in other countries, including outside the European Economic Area and the UK. This means your information can leave the country where you live. Mechanism for these transfers: " + PENDING.transferMechanism,
        },
      ],
    },
    {
      id: "rights",
      heading: "14. Your rights and choices",
      blocks: [
        {
          kind: "p",
          text: "Depending on where you live, including in the EU and the UK under the GDPR, you may have the right to ask for access to your personal data, to correct it, to delete it, to restrict or object to its use, to receive it in a portable form, and to withdraw consent where we rely on it. You can also complain to a data protection authority.",
        },
        {
          kind: "p",
          text: "What you can do in the app today: view and delete memories, delete your own characters, and edit your profile details. What you cannot do yet in the app: delete your account, or download a copy of your data. For those, and for any other request, contact us using the details below. We will handle requests as the law requires. Legal bases for our processing: " + PENDING.legalBases,
        },
        { kind: "p", text: "Representative: " + PENDING.euRepresentative },
        { kind: "p", text: "Supervisory authority: " + PENDING.supervisoryAuthority },
      ],
    },
    {
      id: "children",
      heading: "15. Children",
      blocks: [
        {
          kind: "p",
          text: "Synthia is currently only for adults (18 and over), and we do not knowingly want accounts from anyone younger. If we learn that an account does not meet the age requirement, it can be removed. If you think a child is using Synthia, please tell us.",
        },
      ],
    },
    {
      id: "changes",
      heading: "16. Changes to this policy",
      blocks: [
        {
          kind: "p",
          text: "We will update this policy when our practices change, for example when a feature such as image generation is switched on or a new provider is added. The version number and date at the top show which text applies, and we may ask you to confirm a new version.",
        },
      ],
    },
    {
      id: "contact",
      heading: "17. Contact",
      blocks: [
        { kind: "p", text: "Operator: " + PENDING.operatorName },
        { kind: "p", text: "Address: " + PENDING.operatorAddress },
        { kind: "p", text: "Email: " + PENDING.contactEmail },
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
