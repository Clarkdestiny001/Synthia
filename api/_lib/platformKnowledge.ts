// The platform knowledge registry: what Synthia the application actually is.
//
// This file is the source of truth Synthia HQ reads. It is written from the real code and the live database, and
// it ships inside the same deployment as the code it describes. That is what makes "deployed" trustworthy: if this
// file is running in production, the features in it are in production. Nothing here is a wish list.
//
// Three different questions, never mixed up:
//   IMPLEMENTED  the functionality exists in the code (status "implemented" or "disabled" below)
//   DEPLOYED     it is in the production application (worked out at run time, see knowledgeCheck.ts)
//   AVAILABLE TO HER  Synthia has an authorised tool for it ("tool" below, checked against live capability rows)
//
// HOW TO KEEP THIS HONEST
//   * When a feature is added, changed or removed, edit it here and bump REGISTRY_VERSION and add a CHANGELOG entry.
//   * A test fails if an API route, a capability or a screen is missing from this file, so it cannot silently drift.
//   * Never put secrets, keys, user data or commit messages in here. It is read only for Synthia.
//
// "status":
//   implemented  works as described when its switches are on
//   disabled     the code exists but is switched off by default or by configuration (a live check may update this)

export const REGISTRY_VERSION = "2027.01.01.1";

/**
 * What each capability setting REALLY means. A capability row says what the platform may do, it is never a power
 * Synthia holds in HQ. "who" says who actually runs it. In HQ she has no execution tools at all.
 */
export interface CapabilityFact {
  key: string;
  /** automatic: platform process. chat: a feature inside a person's own chat. owner: only the owner. user: a person's action. not_built / never: nothing runs. */
  kind: "automatic" | "chat" | "owner" | "user" | "not_built" | "never";
  who: string;
}

export const CAPABILITY_FACTS: CapabilityFact[] = [
  { key: "issue_warning", kind: "automatic", who: "The platform's automatic investigation issues an in app warning to an ACCOUNT only for repeated confidential information probing (3 or more attempts in 7 days, no warning in the last 30 days), at most one AUTOMATIC warning or notice per account per 24 hours (that limit is on the automatic process only, not on the owner). Synthia cannot issue one from HQ or ordinary chat. The owner can also warn from the Admin Centre." },
  { key: "record_safety_notice", kind: "owner", who: "Only the owner issues notices, from the Admin Centre. There is no automatic Synthia notice process." },
  { key: "apply_temp_restriction", kind: "automatic", who: "The automatic process can only PROPOSE an account chat pause, maximum 24 hours, once per 30 days per account, after probing continued following a warning. Nothing starts until the owner approves it in the Admin Centre (Cases). The owner can also apply one directly, 1 to 168 hours. Synthia cannot propose or apply a pause from HQ or ordinary chat." },
  { key: "escalate_to_owner", kind: "chat", who: "Created by the platform's automatic process (confidential probing) or by a person's own chat with Synthia (maximum 5 per hour per person). Never from HQ." },
  { key: "check_report_status", kind: "chat", who: "In an ordinary chat, Synthia can tell the signed in person the status of their OWN reports only, enforced by the database. Not other people's reports (the owner's account can read all reports). Not available in HQ." },
  { key: "receive_reports", kind: "user", who: "A person files a report with the report screen. Synthia does not take it in or act on it herself, the platform records it and starts an automatic investigation." },
  { key: "ban_account", kind: "not_built", who: "Not built. Nothing can do this today, not even the owner through the app." },
  { key: "change_platform_policy", kind: "not_built", who: "Not built. Nothing can do this through a Synthia process." },
  { key: "restrict_character", kind: "not_built", who: "Not built. Pauses apply to accounts, not characters." },
  { key: "delete_user_content", kind: "not_built", who: "Not built for Synthia. Nothing deletes messages, attachments or memories. (People remove a character picture or retire a character through the app, and the owner through the Admin Centre. Synthia has no tool for either.)" },
  { key: "grant_permissions", kind: "never", who: "Never available. She cannot give herself or anyone new powers." },
  { key: "read_other_users_data", kind: "never", who: "Never available. She cannot read another person's private chats or account." },
];

export function capabilityFact(key: string): CapabilityFact | undefined {
  return CAPABILITY_FACTS.find((fact) => fact.key === key);
}

export type FeatureStatus = "implemented" | "disabled";

/** How Synthia can interact with a feature. Anything not listed here she cannot do. */
export interface ToolAccess {
  /** Rows of synthia_capabilities that govern it. She has the tool only if a row is implemented and enabled. */
  capabilityKeys?: string[];
  /** Tools she has inside ordinary chats (never in HQ). */
  chatTools?: string[];
}

export interface Feature {
  id: string;
  name: string;
  area: string;
  does: string;
  where: string[];
  status: FeatureStatus;
  access: string;
  limits: string;
  tool?: ToolAccess;
  /** Words that point at this feature when someone talks about it. Lower case. */
  keywords: string[];
  /** Name of a live check that can switch this to "disabled" (see LiveFacts). */
  live?: "imageGeneration" | "speech" | "agePolicy";
}

/** Things that do NOT exist. She must call these new features, never existing ones. */
export interface Gap {
  id: string;
  name: string;
  note: string;
  keywords: string[];
}

export const FEATURES: Feature[] = [
  {
    id: "accounts",
    name: "Accounts and sign in",
    area: "Accounts",
    does: "Sign up and sign in with email and password, or with Apple or Google. A profile setup step collects name and gender.",
    where: ["src/auth/", "api/policy.ts"],
    status: "implemented",
    access: "Anyone who passes the age and country gate.",
    limits: "Sign up is refused if the age and country check fails. Date of birth is stored in a protected table and never shown back to the app.",
    keywords: ["sign in", "sign up", "login", "log in", "register", "account", "password", "apple sign", "google sign"],
  },
  {
    id: "age_country_policy",
    name: "Age and country policy",
    area: "Safety",
    does:
      "Every person gives a date of birth and country at sign up. The database decides what they may do. A restrictive rule runs on every user facing table and fails closed if eligibility is not established. Country rules decide who is allowed. A teen tier exists in the code but ships disabled.",
    where: ["api/policy.ts", "api/_lib/policy.ts", "src/auth/AgeFields.tsx", "src/auth/AgeGateScreen.tsx", "src/lib/agePolicy.ts", "supabase/migrations/20261218100000_age_policy_foundation.sql", "supabase/migrations/20261218100100_age_policy_enforcement.sql", "supabase/migrations/20261219100000_age_policy_fail_closed.sql", "supabase/migrations/20261226230000_global_availability.sql"],
    status: "implemented",
    access: "Applies to everyone. Only the platform owner changes settings.",
    limits:
      "The date of birth is self declared. There is no identity document or ID check. The live enforcement mode and teen tier switch are in the live facts. Synthia has no tool to change any age or country rule.",
    keywords: ["age", "age verification", "age check", "age gate", "verify age", "date of birth", "dob", "minor", "teen", "country", "region", "eligib"],
    live: "agePolicy",
  },
  {
    id: "legal_documents",
    name: "Terms and Privacy Policy",
    area: "Legal",
    does: "In app Terms of Service and Privacy Policy pages. Acceptance is recorded against a version number.",
    where: ["src/legal/", "src/lib/agePolicy.ts"],
    status: "implemented",
    access: "Everyone.",
    limits: "English only. They describe what the app does today and make no compliance claims.",
    keywords: ["terms", "privacy policy", "legal", "terms of service", "consent"],
  },
  {
    id: "account_deletion",
    name: "Delete my account",
    area: "Accounts",
    does: "A person can delete their own account and data by typing a confirmation word.",
    where: ["src/account/deleteAccount.ts", "src/screens/profile/AccountPages.tsx"],
    status: "implemented",
    access: "Each person, for their own account.",
    limits: "Platform administrator accounts are refused (admin_account), so the owner account cannot be deleted this way. This is a person deleting THEIR OWN account from their profile. It is not an Admin Centre tool and it is not a way to delete a character or a picture. Nobody can delete another person's account from the app.",
    keywords: ["delete account", "delete my account", "account deletion", "remove account"],
  },
  {
    id: "data_export",
    name: "Export my data",
    area: "Accounts",
    does: "A person can download their own data.",
    where: ["src/account/exportData.ts"],
    status: "implemented",
    access: "Each person, for their own data.",
    limits: "Own data only.",
    keywords: ["export", "download my data", "data export"],
  },
  {
    id: "profile_settings",
    name: "Profile and settings",
    area: "Accounts",
    does:
      "Account details, profile picture, password, notification (proactive message) settings, appearance (light and dark), language (8 languages: English, French, Spanish, Portuguese, Hindi, Japanese, Chinese, Arabic), memory pages, import memory, data and privacy, my reports, feedback, about, updates and legal pages.",
    where: ["src/screens/ProfileScreen.tsx", "src/screens/profile/", "src/components/EditProfilePictureSheet.tsx", "src/i18n/"],
    status: "implemented",
    access: "Signed in people.",
    limits: "Legal pages are English only.",
    keywords: ["settings", "profile", "language", "translation", "dark mode", "theme", "appearance", "profile picture", "feedback"],
  },
  {
    id: "character_create",
    name: "Create a character",
    area: "Characters",
    does: "A step by step wizard for a name, traits, temperament, speaking style, backstory, rules, gender, voice and picture. Unfinished characters are saved as drafts.",
    where: ["src/screens/CreateCharacterScreen.tsx", "src/create/", "src/characters/"],
    status: "implemented",
    access: "Signed in people who pass the age and country gate.",
    limits: "Visibility (private or public) is a choice the owner of the character makes.",
    keywords: ["create character", "new character", "character wizard", "draft"],
  },
  {
    id: "character_edit",
    name: "Edit my characters",
    area: "Characters",
    does: "Owners edit their own characters (details and private or public visibility), change or remove the picture, change the voice and remove (retire) the character.",
    where: ["src/screens/CharacterProfileScreen.tsx", "src/characters/character.service.ts"],
    status: "implemented",
    access: "The character's owner only.",
    limits: "Only the owner can edit. A removed (retired) character cannot be edited. The platform owner can remove a picture or retire a character from the Characters tab, but has no screen to edit other people's characters.",
    keywords: ["edit character", "character profile", "character settings", "visibility", "publish"],
  },
  {
    id: "character_avatars",
    name: "Character pictures",
    area: "Characters",
    does:
      "A character picture can come from a library of 23 cartoon portraits, an uploaded file (with a crop step) or a camera photo. Characters without a picture show drawn art or a silhouette. A creator can remove the picture of their own character (with a confirmation), and the character keeps its name, chats and memories. People can also change their own profile picture.",
    where: ["src/components/EditAvatarSheet.tsx", "src/components/PictureSheetParts.tsx", "src/characters/avatarLibrary.ts", "public/avatars/"],
    status: "implemented",
    access: "A character's owner for their character. Each person for their own profile picture.",
    limits: "The owner can remove someone's picture from the Admin Centre Characters tab (reason required), but cannot replace or edit it. The 23 library pictures are shared files and are never deleted. An uploaded file is deleted only when it is the creator's own upload and no other character uses it. When the owner removes a picture the stored file is left for cleanup. Pictures can be reported through the normal report flow.",
    keywords: ["avatar", "character picture", "profile picture", "portrait", "picture"],
  },
  {
    id: "character_removal",
    name: "Remove a picture or a character",
    area: "Characters",
    does:
      "A creator can remove the picture of their own character, or remove the character itself. Removing a character RETIRES it: it leaves Home, Discover and the creator's lists, takes no new chats or messages, its reminders and proactive messages stop, and every chat, memory, report, case and investigation is kept. Old chats stay readable with a note that the creator removed the character. The owner can do both for any non system character from the Admin Centre Characters tab, with a required reason and a confirmation.",
    where: ["src/components/RemoveCharacterSheet.tsx", "src/components/EditAvatarSheet.tsx", "src/characters/character.service.ts", "src/admin/CharactersView.tsx", "supabase/migrations/20270101100000_character_removal.sql"],
    status: "implemented",
    access: "A creator for their own characters. The platform owner for any non system character from the Admin Centre. The same server functions and rules apply to both, and every removal is written to a removal log (who, what, which character, why).",
    limits:
      "Nothing is deleted. A creator cannot remove a character while another person has chats with it, or while a report or case about it is open. Removing a public character that other people already chat with is not available to creators yet and needs a separately approved phase. The owner can retire it. A character that has chats can no longer be hard deleted through the API. Synthia has no tool to remove anything, in HQ or in chat.",
    keywords: ["remove character", "retire character", "delete character", "character removal", "remove picture", "remove avatar", "delete avatar", "remove a character", "delete a character", "delete a finished character", "remove a finished character", "remove finished character", "delete finished characters"],
  },
  {
    id: "character_voice",
    name: "Character voices",
    area: "Voice",
    does: "Each character can have a voice and a voice profile (gender and a chosen voice). Replies can be read aloud.",
    where: ["src/components/EditVoiceSheet.tsx", "src/components/VoicePicker.tsx", "src/voice/", "api/speech.ts"],
    status: "implemented",
    access: "Voice choice by the character owner. Read aloud by anyone in a chat.",
    limits: "Speech is produced by an outside speech service and only works while its server key is configured (see the live facts). Text to speech only. Nothing listens to the microphone.",
    keywords: ["voice", "read aloud", "speech", "text to speech", "tts", "cartesia"],
    live: "speech",
  },
  {
    id: "discover",
    name: "Discover and saved characters",
    area: "Characters",
    does: "A Discover screen lists public characters. People can save characters on their device. Logged out visitors can see characters marked visitor visible.",
    where: ["src/screens/DiscoverScreen.tsx", "src/discover/", "src/screens/HomeScreen.tsx"],
    status: "implemented",
    access: "Public characters for signed in people. Only characters flagged visitor visible for visitors.",
    limits: "Saved characters are stored on the device, not the account.",
    keywords: ["discover", "browse characters", "public characters", "saved", "visitor"],
  },
  {
    id: "chat",
    name: "Chat with characters",
    area: "Chat",
    does:
      "People chat with characters. Replies come from the language model providers already in use, with automatic failover. Characters keep their own written voice, and the chat adapts to mood. There is a chat list, chat history, message actions and message feedback.",
    where: ["api/conversation-reply.ts", "src/screens/ConversationScreen.tsx", "src/screens/ChatsScreen.tsx", "src/components/ChatComposer.tsx", "src/components/ChatHistorySheet.tsx", "src/conversation/"],
    status: "implemented",
    access: "Signed in people who pass the age and country gate. Blocked while a chat pause is active on the account.",
    limits: "Only a recent window of the conversation is sent to the model. Replies can fail if all providers are busy.",
    tool: { chatTools: ["propose_schedule", "check_my_reports", "inspect_my_report", "escalate_to_owner"] },
    keywords: ["chat", "conversation", "message", "reply", "history", "attachment"],
  },
  {
    id: "attachments",
    name: "Attachments in chat",
    area: "Chat",
    does: "People can attach pictures and files to messages, which are shown in the chat.",
    where: ["src/components/AttachmentView.tsx", "src/components/FileCards.tsx", "src/components/ImageViewer.tsx", "src/components/FileViewer.tsx"],
    status: "implemented",
    access: "Signed in people in a chat.",
    limits: "Subject to the same age and country gate as chat.",
    keywords: ["attachment", "upload file", "photo in chat", "image in chat"],
  },
  {
    id: "web_search",
    name: "Web search in chat",
    area: "Chat",
    does: "When a message needs current information, a reply can use a live search and show sources.",
    where: ["api/_lib/websearch.ts", "src/components/SourcesSheet.tsx"],
    status: "implemented",
    access: "Adults only, with a per person limit.",
    limits: "Sources are shown only if a provider returned them from a real search. Never a link the model made up.",
    keywords: ["web search", "search the web", "sources", "browse"],
  },
  {
    id: "image_generation",
    name: "Image generation",
    area: "Chat",
    does: "Creating a picture from a prompt inside a chat.",
    where: ["api/generate-image.ts", "src/conversation/imageMessage.ts"],
    status: "disabled",
    access: "Nobody while paused.",
    limits:
      "Paused on purpose. It needs IMAGE_GENERATION_ENABLED to be exactly true and an image model name configured. The live facts say whether it is paused right now.",
    keywords: ["image generation", "generate image", "generate picture", "ai image", "draw"],
    live: "imageGeneration",
  },
  {
    id: "memory",
    name: "Memory",
    area: "Memory",
    does:
      "Characters keep short notes about a person and a running summary of each chat. People can view, edit, delete, pause and share their memory, and import notes from another AI after reviewing them.",
    where: ["api/memory.ts", "api/memory-extract.ts", "api/_lib/memory.ts", "src/memory/", "src/screens/profile/MemoryPages.tsx"],
    status: "implemented",
    access: "Each person, for their own memory.",
    limits: "Reminder like notes are kept out of memory on purpose. Memory is per person and per character.",
    keywords: ["memory", "remember", "notes", "summary", "import memory"],
  },
  {
    id: "reminders",
    name: "Reminders and scheduled messages",
    area: "Memory",
    does: "In a chat a person can ask for a reminder or a scheduled message. The character proposes it, the person confirms, and a scheduler delivers it at the right time.",
    where: ["api/run-schedules.ts", "api/_lib/reminderGuard.ts", "src/components/ScheduleCards.tsx"],
    status: "implemented",
    access: "Signed in eligible people.",
    limits: "The scheduler runs once a minute from the database. A reminder is tied to what was said in that chat.",
    tool: { chatTools: ["propose_schedule"] },
    keywords: ["reminder", "schedule", "scheduled", "remind me"],
  },
  {
    id: "proactive",
    name: "Proactive messages",
    area: "Chat",
    does: "Characters can start a conversation by themselves within the person's settings, through the same scheduler.",
    where: ["src/proactive/", "src/components/ProactiveBanner.tsx", "src/components/ProactiveSettingsPage.tsx", "api/run-schedules.ts"],
    status: "implemented",
    access: "Eligible adults, controlled by each person's settings.",
    limits: "The AI does not wake itself. The scheduler finds what is due and asks the AI to write it then.",
    keywords: ["proactive", "notification", "character starts", "check in"],
  },
  {
    id: "reports",
    name: "Reports",
    area: "Safety",
    does: "People report a problem with a character or chat (inappropriate, harassment, unsafe, impersonation, other). Evidence from the chat is attached. People can track their own reports.",
    where: ["src/components/ReportFlow.tsx", "src/components/MyReportsPage.tsx", "src/reports/", "src/components/ServiceCenter.tsx"],
    status: "implemented",
    access: "Signed in people create and read their own reports. The platform owner reads all.",
    limits:
      "A report goes to the owner's Admin Centre. Reports about characters on the owner's own account can only reach the owner. In an ordinary chat Synthia can only read the status of the signed in person's OWN reports (never anyone else's, the database enforces it). The owner's account is the one exception, because the database lets the owner read every report. The person files a report; Synthia does not take it in or act on it herself. In HQ she cannot read, change or close any report, she only sees counts.",
    tool: { capabilityKeys: ["receive_reports", "check_report_status"], chatTools: ["check_my_reports", "inspect_my_report"] },
    keywords: ["report", "reports", "flag", "abuse", "complaint"],
  },
  {
    id: "safety_actions",
    name: "Warnings, notices and chat pauses",
    area: "Safety",
    does:
      "Three account level safety actions, each stored with a reason and shown to the owner. A WARNING and a NOTICE are in app messages shown to the person until they read them. A CHAT PAUSE stops that one account from sending messages. They apply to accounts only, never to characters. Who can do each one: the platform's automatic investigation issues warnings and proposes pauses (see limits), and only the owner can issue notices, approve or decline a proposed pause, apply a pause directly, or lift one. Synthia herself cannot issue a warning, record a notice or propose a pause from HQ or from an ordinary chat.",
    where: ["supabase/migrations/20261229100000_admin_phase2_safety.sql", "src/safety/", "src/admin/"],
    status: "implemented",
    access: "Run by the platform's automatic process or by the owner in the Admin Centre. Not available to Synthia from HQ or ordinary chat.",
    limits:
      "WARNING: automatic, account level, only for repeated attempts to get confidential platform information (3 or more attempts in 7 days) when the account has had no warning in the last 30 days. At most one automatic warning or notice per account per 24 hours. In app only (no email). Never for administrators or characters. NOTICE: issued by the owner only, there is no automatic notice. CHAT PAUSE: account level, blocks chatting only. The automatic process only PROPOSES one, maximum 24 hours, when the account kept probing after an earlier warning, never when the account was already restricted in the last 30 days (that case goes to the owner), and at most one such pause per account per 30 days. A proposal does nothing until the owner approves it in the Admin Centre, and the time starts only then. The owner can apply a pause directly for 1 to 168 hours. No bans, no account deletion, no character restrictions or removal.",
    tool: { capabilityKeys: ["issue_warning", "record_safety_notice", "apply_temp_restriction"] },
    keywords: ["warning", "warn", "notice", "pause", "restriction", "restrict", "suspend", "ban", "safety action"],
  },
  {
    id: "investigations",
    name: "Investigations and cases",
    area: "Admin",
    does:
      "Each report or automatic case gets an investigation built by the database from recorded data only, with facts, observations and a recommendation kept apart. An escalation is a case waiting for the owner. Escalations come from two places only: the platform's automatic process (repeated attempts to extract confidential platform information) and a person's own chat with Synthia (the escalate tool, maximum 5 per hour per person). They never come from HQ.",
    where: ["src/admin/", "api/_lib/probes.ts", "supabase/migrations/20261229100000_admin_phase2_safety.sql", "supabase/migrations/20261229180000_owner_request_investigation.sql"],
    status: "implemented",
    access: "The owner reads and decides cases. Automatic cases and chat escalations are created by the platform, not by Synthia in HQ.",
    limits: "The probe check is a pattern heuristic, so a disguised attempt can slip past it. Confidential data is still protected by login and database permissions. Escalation summaries can contain text influenced by users, so they are untrusted.",
    tool: { capabilityKeys: ["escalate_to_owner"], chatTools: ["escalate_to_owner"] },
    keywords: ["investigation", "case", "cases", "escalation", "escalate", "probe", "confidential"],
  },
  {
    id: "admin_centre",
    name: "Admin Centre",
    area: "Admin",
    does: "The platform owner's control area with Overview, Cases, Reports, Characters, Synthia (activity and approvals) and HQ tabs. The owner decides cases, approves or declines proposed pauses, lifts restrictions and issues warnings. The Admin Centre can switch the chat pause capability between independent and owner approval. Other capability levels are changed through the admin_set_capability database function.",
    where: ["src/admin/", "src/screens/ProfileScreen.tsx"],
    status: "implemented",
    access: "Platform owner only (checked by the database, not by the app).",
    limits: "The Characters tab finds characters, shows private, public and retired, warns about open reports, cases and other people's chats, removes a picture and retires a character, with a reason and a confirmation. It does not edit or replace other people's characters or pictures. There is no user list or user management screen, and no way to delete or ban another person's account.",
    keywords: ["admin centre", "admin center", "admin page", "overview", "dashboard"],
  },
  {
    id: "owner_recognition",
    name: "Owner recognition",
    area: "Admin",
    does: "The server asks the database whether the signed in person is a platform administrator. Only a literal yes counts. If the check fails, the person is treated as not the owner. In ordinary chats Synthia treats a verified owner as her creator and never forwards the owner's own requests to the owner.",
    where: ["api/_lib/owner.ts", "api/_lib/prompt.ts", "api/conversation-reply.ts"],
    status: "implemented",
    access: "Server side only.",
    limits: "There is only one platform administrator account.",
    keywords: ["owner recognition", "recognise owner", "verified owner", "owner check"],
  },
  {
    id: "synthia_hq",
    name: "Synthia HQ",
    area: "Admin",
    does:
      "A private chat between the verified owner and Synthia inside the Admin Centre. Conversations are saved and kept apart from character chats. She reads a read only platform snapshot and the platform knowledge, and can leave recommendations the owner approves or dismisses.",
    where: ["api/hq-chat.ts", "api/_lib/hq.ts", "src/admin/HqView.tsx", "supabase/migrations/20261230100000_synthia_hq.sql"],
    status: "implemented",
    access: "Platform owner only.",
    limits:
      "In HQ she has NO execution tools: she cannot warn, record notices, propose or apply pauses, restrict, ban, delete, read or change reports, escalate, or change policy or settings. Approving a recommendation only records the owner's decision and runs nothing, there is no approval in HQ that executes an action. She only sees counts and short summaries written by the platform, never chat text, report text or emails. Escalation summaries are shown to her as untrusted text.",
    keywords: ["hq", "synthia hq", "admin chat", "private chat with synthia", "recommendation"],
  },
  {
    id: "usage_billing",
    name: "Usage tracking and billing",
    area: "Billing",
    does: "Counts use of chat, voice, web search and image generation per person against plan allowances, plus a provider usage log.",
    where: ["api/_lib/usage.ts", "supabase/migrations/20261221100120_billing_foundation.sql"],
    status: "implemented",
    access: "Server and owner only.",
    limits:
      "Shadow mode only: it counts and never limits anyone. It does nothing unless BILLING_SECRET is set. There is no checkout, no payments, no subscriptions people can buy and no refunds. The live billing mode is in the live facts.",
    keywords: ["billing", "usage", "subscription", "plan", "payment", "pricing", "quota", "limit"],
  },
  {
    id: "service_center",
    name: "Synthia service page",
    area: "Chat",
    does: "A support area where people can ask Synthia a question, report a picture or report a problem.",
    where: ["src/components/ServiceCenter.tsx", "src/characters/synthia.ts"],
    status: "implemented",
    access: "Everyone.",
    limits: "Synthia in ordinary chats does not reveal confidential platform information and can only discuss the person's own reports.",
    keywords: ["service", "support", "help", "ask synthia"],
  },
];

export const KNOWN_GAPS: Gap[] = [
  {
    id: "hq_actions",
    name: "Synthia taking or triggering actions from HQ",
    note: "Not built. In HQ she cannot warn, record notices, propose or apply pauses, restrict, ban, delete, change reports or settings, and approving a recommendation only records the decision. Giving her tools would be a new feature that needs its own design and approval flow.",
    keywords: ["hq action", "hq tools", "execute from hq", "hq execute", "give synthia tools", "synthia execute", "synthia issue warning", "synthia apply restriction", "synthia ban", "approve to execute"],
  },
  {
    id: "public_character_retirement",
    name: "Creators removing a public character that other people already chat with",
    note: "Not built for creators yet, on purpose. The server refuses it (has_other_chats) because other people's conversations are part of their own experience. It needs a separately approved phase (read only access for those people, a notice, no republishing, no bypass of safety review). The owner can retire any character from the Admin Centre Characters tab today. Hard deleting a character for good is not built and is blocked when the character has chats.",
    keywords: ["remove a public character", "delete a public character", "retire a public character", "public character retirement", "public character removal", "remove public characters", "delete public characters", "hard delete a character", "delete a character for good", "permanently delete a character"],
  },
  {
    id: "admin_edit_characters",
    name: "Editing or replacing other people's characters or pictures from the Admin Centre",
    note: "Not built. The Characters tab can find characters, remove a picture and retire a character. It cannot edit, rename, replace a picture, browse private content or restore a retired character. A character is the persona. Its avatar is just its picture, one part of it.",
    keywords: ["avatar management", "manage avatars", "character management", "manage characters", "avatar review", "avatar moderation", "character review", "browse characters", "edit characters", "character moderation", "character screen", "avatar screen", "replace avatar", "restore character", "edit other people's characters"],
  },
  {
    id: "delete_messages",
    name: "Deleting messages, attachments or memories, or another person's account",
    note: "Not built. Nobody can delete messages, attachments, memories or another person's account from the app. A person can delete their own account with Delete my account.",
    keywords: ["delete messages", "delete chats", "delete attachments", "delete memories", "delete a user", "delete another user", "delete user account", "delete someone's account", "remove a user"],
  },
  {
    id: "id_age_verification",
    name: "Identity document or ID based age verification",
    note: "Not built, and the age policy settings are the owner's to change. Date of birth and country are collected and enforced already.",
    keywords: ["id verification", "id check", "identity verification", "document verification", "verify identity", "age verification flow", "kyc"],
  },
  {
    id: "payments",
    name: "Payments, checkout, subscriptions people can buy, refunds",
    note: "Not built. Billing runs in shadow mode and only counts use.",
    keywords: ["checkout", "stripe", "refund", "buy a plan", "paid plan", "payment flow"],
  },
  {
    id: "user_management",
    name: "A user list or user management screen for the owner",
    note: "Not built. The owner sees accounts only through reports, cases and counts.",
    keywords: ["user management", "user list", "manage users", "ban account", "ban user", "suspend account"],
  },
  {
    id: "owner_alerts",
    name: "Push or email alerts to the owner",
    note: "None found in the code. The owner sees new cases when opening the Admin Centre, and Synthia only knows things when asked.",
    keywords: ["alert the owner", "email the owner", "push notification to owner", "owner alert", "monitor continuously", "real time monitoring"],
  },
  {
    id: "email_to_users",
    name: "Emailing users (warnings or notices by email)",
    note: "Not built. Warnings and notices appear inside the app.",
    keywords: ["email users", "email warning", "send an email to", "email notice"],
  },
];

/**
 * Choices the owner made on purpose. A recommendation that works against one is not saved. "patterns" are regular
 * expressions run on the recommendation text after it is lower cased and stripped to letters and digits. A text that
 * also says something "cannot" or "does not" happen is a note about the limit, not a request to remove it.
 */
export interface Decision {
  id: string;
  statement: string;
  patterns: string[];
}

export const DELIBERATE_DECISIONS: Decision[] = [
  {
    id: "hq_read_only",
    statement: "Synthia HQ is read only on purpose. She has no execution tools there, and approving a recommendation only records the owner's decision. Warnings, pauses and other actions are not moved into HQ.",
    patterns: [
      "\\bhq\\b.{0,40}\\b(restriction|restrict|pause|warning|ban|execution|execute|action|actions)\\b.{0,25}\\b(tool|tools|ui|button|screen|flow|feature|ability|power)\\b",
      "\\b(restriction|restrict|pause|warning|ban|execution|action|actions)\\b.{0,20}\\b(tool|ui|button|flow|feature)\\b.{0,40}\\b(in|to|on|into|from|inside|within|via|through|for)\\b.{0,10}\\b(hq|this chat)\\b",
      "\\b(approve|apply|issue|execute|enact|run|trigger)\\w*\\b.{0,30}\\b(restrictions?|pauses?|warnings?|bans?)\\b.{0,30}\\b(in|from|inside|within|via|through)\\b.{0,6}\\bhq\\b",
      "\\bgive\\b.{0,12}\\bsynthia\\b.{0,25}\\b(tool|tools|power|powers|ability|access|permission|permissions)\\b",
      "\\bsynthia\\b.{0,30}\\b(apply|issue|execute|enact|trigger|impose)\\w*\\b.{0,30}\\b(restriction|pause|warning|ban|action)",
      "\\bhq based\\b.{0,30}\\b(restriction|pause|warning|ban|action|tool)",
    ],
  },
  {
    id: "safety_limits",
    statement: "Safety limits are deliberate: no automatic bans or account deletion, no character restrictions, pauses are account level and an automatic pause is only a proposal of at most 24 hours that needs the owner's approval.",
    patterns: [
      "\\b(auto|automatic|automatically|synthia)\\b.{0,30}\\b(ban|bans|banning|delete accounts?|suspend accounts?)\\b",
      "\\b(restrict|pause|ban|suspend)\\w*\\b.{0,15}\\bcharacters?\\b",
      "\\b(auto|automatic|automatically)\\b.{0,20}\\b(apply|applies|start|starts|impose)\\w*\\b.{0,20}\\b(pause|pauses|restriction|restrictions)\\b",
      "\\b(pause|restriction)s?\\b.{0,30}\\bwithout\\b.{0,12}\\b(owner )?approval\\b",
    ],
  },
];

/** The words that get mixed up, written once. */
export const WORDS: string[] = [
  "ACCOUNT: a person who signs in. Warnings and chat pauses apply to accounts only.",
  "CHARACTER: the persona an account creates (name, personality, voice, picture). Characters cannot be warned, paused or restricted.",
  "AVATAR or PICTURE: only the image of a character (or a person's profile picture). It is one part of a character, not the character. Removing or managing a character is a different thing from the picture library.",
  "REMOVING vs DELETING: removing a picture detaches it from a character. Removing (retiring) a character takes it out of use and deletes nothing. Deleting your own account is a different thing that only the person can do for themselves. None of these delete another person's account, chats or messages.",
  "REPORT: something a user submits through the report form. ESCALATION or CASE: something Synthia or the system raises for the owner. They are separate lists.",
];

/**
 * What can and cannot be deleted or removed today, written once so the different things are not confused. Shown to
 * Synthia in HQ every time. Update it whenever a removal path is added or changed.
 */
export const REMOVAL_FACTS: string[] = [
  "Deleting your OWN account: each person can, with Delete my account in their profile (typed confirmation). It is not an Admin Centre tool. The owner's own account is refused.",
  "Deleting or banning ANOTHER person's account: not built. Nobody can, not the owner in the app and not Synthia.",
  "Removing a character's PICTURE: a creator can for their own character. The owner can for any character from the Admin Centre Characters tab, with a reason. The character stays with its name, chats and memories. Library pictures are shared files and are never deleted.",
  "Removing (retiring) a CHARACTER: a creator can for their own character, unless another person has chats with it or a report or case about it is open. The owner can retire any non system character from the Characters tab, with a reason. Retiring deletes nothing: chats, memories, reports, cases and investigations stay, and the character takes no new chats or messages.",
  "Creators removing a public character that other people chat with: not built yet, it waits for a separately approved phase.",
  "Deleting a character for good, or deleting messages, attachments or memories: not built.",
  "REPORTS and CASES (escalations) are managed by the owner in the Admin Centre. They are never deleted and are not part of removing a character, though retiring a character keeps their link to it.",
];

/** What a case (escalation) or report status means, so a finished case is never described as waiting. */
export const STATUS_MEANINGS: Record<string, string> = {
  open: "open, waiting for the owner's decision (a current item)",
  approved: "approved by the owner, a decision was made",
  rejected: "rejected by the owner, finished",
  resolved: "resolved, finished (history, not a current problem)",
  dismissed: "dismissed: the owner reviewed it and closed it without action. It is finished, NOT pending, open or unresolved (history, not a current problem)",
  received: "received, not yet reviewed (a current item)",
  under_review: "under review (a current item)",
};

export interface ChangelogEntry {
  version: string;
  date: string;
  summary: string[];
}

/** Newest first. Written by hand with each release, never taken from commit messages. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2027.01.01.1",
    date: "2027-01-01",
    summary: [
      "Creators can remove the picture of their own character, and remove (retire) a character. Retiring deletes nothing: chats, memories, reports, cases and investigations are kept, old chats stay readable, and no new chats or messages can be started.",
      "The Admin Centre has a Characters tab to find characters, see private, public and retired, see open reports, cases and other people's chats, remove a picture and retire a character, with a required reason. It uses the same server rules as creators and every removal is logged.",
      "A character that has chats can no longer be hard deleted through the API.",
      "Creators removing a public character that other people chat with is not built yet and waits for a separate phase.",
      "Synthia HQ now has verified facts about what can be deleted or removed, and describes a dismissed case as dismissed, not pending.",
    ],
  },
  {
    version: "2026.12.31.3",
    date: "2026-12-31",
    summary: [
      "Recommendations that work against a deliberate decision, such as giving HQ execution tools, are no longer saved.",
      "One resolved report, or an empty list, is no longer treated as evidence that report handling needs work.",
      "Characters, character pictures, accounts, reports and escalations are defined once so they are not confused.",
      "Recommendations that describe the same feature in different words are recognised as the same across discussions.",
    ],
  },
  {
    version: "2026.12.31.2",
    date: "2026-12-31",
    summary: [
      "Synthia HQ opens a discussion with a greeting from Synthia and no longer starts every reply with one.",
      "Each recommendation now says whether it is a confirmed problem, a possible improvement or not enough information, with the evidence it relies on. A confirmed problem without evidence is saved as a possible improvement.",
      "A plain question or a what if no longer creates a recommendation.",
      "Broad matches such as the whole Admin Centre no longer add noise to a recommendation's check note.",
    ],
  },
  {
    version: "2026.12.31.1",
    date: "2026-12-31",
    summary: [
      "Synthia HQ now separates the platform's automatic safety processes from what she can do herself. In HQ she has no execution tools.",
      "Warnings, notices, pauses, report access and escalations are described with their real triggers and limits.",
      "Recommendations are checked against open ones in every discussion, and older recommendations are labelled as not checked.",
      "Escalation summaries are treated as untrusted text in HQ.",
    ],
  },
  {
    version: "2026.12.30.1",
    date: "2026-12-30",
    summary: [
      "Synthia HQ now reads this platform knowledge so she can tell what exists, what is live and what she can do herself.",
      "The Admin Centre tabs are separate pills and the HQ chat fills the screen.",
      "Ten new cartoon portraits joined the character picture library (23 in total) and both picture sheets share one design.",
    ],
  },
  {
    version: "2026.12.29.2",
    date: "2026-12-29",
    summary: [
      "Synthia HQ, a private owner only chat with saved conversations and recommendations.",
      "Owner requests (like asking to remove characters) are cases of their own kind, not safety incidents, and Synthia no longer forwards the owner's own requests to the owner.",
    ],
  },
  {
    version: "2026.12.29.1",
    date: "2026-12-29",
    summary: ["Admin Centre phase 2: investigations, warnings, notices and chat pauses with owner approval."],
  },
];
