// The platform knowledge registry: what Synthia the application actually is.
//
// This file is the source of truth Synthia HQ reads. It is written from the real code and the live database, and
// it ships inside the same deployment as the code it describes. That is what makes "deployed" trustworthy: if this
// file is running in production, the features in it are in production. Nothing here is a wish list.
//
// Three different questions, never mixed up:
//   IMPLEMENTED  the functionality exists in the code (status "implemented" or "disabled" below)
//   DEPLOYED     it is in the production application (worked out at run time, see platformKnowledgeView.ts)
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

export const REGISTRY_VERSION = "2026.12.30.1";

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
    limits: "Platform administrator accounts are refused (admin_account), so the owner account cannot be deleted this way.",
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
    does: "Owners edit their own characters (details and private or public visibility), change the picture and change the voice.",
    where: ["src/screens/CharacterProfileScreen.tsx", "src/characters/character.service.ts"],
    status: "implemented",
    access: "The character's owner only.",
    limits: "Only the owner can edit. The platform owner has no edit screen for other people's characters.",
    keywords: ["edit character", "character profile", "character settings", "visibility", "publish"],
  },
  {
    id: "character_avatars",
    name: "Character pictures",
    area: "Characters",
    does:
      "A character picture can come from a library of 23 cartoon portraits, an uploaded file (with a crop step) or a camera photo. Characters without a picture show drawn art or a silhouette. People can also change their own profile picture.",
    where: ["src/components/EditAvatarSheet.tsx", "src/components/PictureSheetParts.tsx", "src/characters/avatarLibrary.ts", "public/avatars/"],
    status: "implemented",
    access: "A character's owner for their character. Each person for their own profile picture.",
    limits: "There is no admin screen for managing, reviewing or replacing other people's pictures. Pictures can be reported through the normal report flow.",
    keywords: ["avatar", "character picture", "profile picture", "portrait", "picture"],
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
    limits: "A report goes to the owner's Admin Centre. Reports about characters on the owner's own account can only reach the owner.",
    tool: { capabilityKeys: ["receive_reports", "check_report_status"], chatTools: ["check_my_reports", "inspect_my_report"] },
    keywords: ["report", "reports", "flag", "abuse", "complaint"],
  },
  {
    id: "safety_actions",
    name: "Warnings, notices and chat pauses",
    area: "Safety",
    does:
      "Synthia can issue an in app warning or record a safety notice to an account, each with a reason. A chat pause stops that account from sending messages only. Notices are shown inside the app until read.",
    where: ["supabase/migrations/20261229100000_admin_phase2_safety.sql", "src/safety/", "src/admin/"],
    status: "implemented",
    access: "Synthia acts within her capability levels. The owner decides everything above them.",
    limits:
      "Warnings and notices are in app only (no email). A pause blocks chatting only, maximum 24 hours when Synthia applies it and once per 30 days per account, and starts as a proposal the owner must approve. Longer or repeated pauses are the owner's decision (admin maximum 168 hours). No bans, no account deletion, no character removal. She never warns or pauses an administrator account.",
    tool: { capabilityKeys: ["issue_warning", "record_safety_notice", "apply_temp_restriction"] },
    keywords: ["warning", "warn", "notice", "pause", "restriction", "restrict", "suspend", "ban", "safety action"],
  },
  {
    id: "investigations",
    name: "Investigations and cases",
    area: "Admin",
    does:
      "Each report or automatic case gets an investigation built by the database from recorded data only, with facts, observations and a recommendation kept apart. An escalation is a case waiting for the owner. Repeated attempts to extract confidential platform information are noticed automatically.",
    where: ["src/admin/", "api/_lib/probes.ts", "supabase/migrations/20261229100000_admin_phase2_safety.sql", "supabase/migrations/20261229180000_owner_request_investigation.sql"],
    status: "implemented",
    access: "Platform owner.",
    limits: "The probe check is a pattern heuristic, so a disguised attempt can slip past it. Confidential data is still protected by login and database permissions.",
    tool: { capabilityKeys: ["escalate_to_owner"], chatTools: ["escalate_to_owner"] },
    keywords: ["investigation", "case", "cases", "escalation", "escalate", "probe", "confidential"],
  },
  {
    id: "admin_centre",
    name: "Admin Centre",
    area: "Admin",
    does: "The platform owner's control area with Overview, Cases, Reports, Synthia (activity and approvals) and HQ tabs. The owner decides cases, approves or declines proposed pauses, lifts restrictions and issues warnings. The Admin Centre can switch the chat pause capability between independent and owner approval. Other capability levels are changed through the admin_set_capability database function.",
    where: ["src/admin/", "src/screens/ProfileScreen.tsx"],
    status: "implemented",
    access: "Platform owner only (checked by the database, not by the app).",
    limits: "There is no section for managing characters or pictures, no user list or user management screen, and no character removal.",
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
      "In HQ she has no tools. She cannot change anything. Approving a recommendation only records the decision. She only sees counts and short system written summaries, never chat text, report text or emails.",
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
    id: "admin_character_removal",
    name: "Removing a character from the Admin Centre or by Synthia",
    note: "Not built. The data layer allows an owner to delete their own character, but no screen calls it, and neither the Admin Centre nor Synthia has a removal tool.",
    keywords: ["remove character", "delete character", "character removal", "delete avatar", "remove avatar"],
  },
  {
    id: "admin_avatar_management",
    name: "An Admin Centre section for managing avatars or characters",
    note: "Not built. The Admin Centre has Overview, Cases, Reports, Synthia and HQ only.",
    keywords: ["avatar management", "manage avatars", "character management", "manage characters", "avatar review", "avatar moderation"],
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

export interface ChangelogEntry {
  version: string;
  date: string;
  summary: string[];
}

/** Newest first. Written by hand with each release, never taken from commit messages. */
export const CHANGELOG: ChangelogEntry[] = [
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
