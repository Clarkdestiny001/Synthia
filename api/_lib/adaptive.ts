// Adaptive conversation guidance.
//
// This file does two small jobs, both on the server and both from the chat itself:
//   1. analyzeConversation() reads the visible chat (the history the server already loads) and
//      returns plain facts about it: is the person playful, upset, bored, did they ask us to stop
//      teasing, are the character's own replies getting repetitive.
//   2. buildAdaptiveGuidance() turns those facts into a short block of instructions for the model.
//
// There is no humour mode, no category the character is put into and no joke or reply text in here.
// The character's saved traits, temperament, speaking style, backstory and rules stay the authority:
// the guidance only says how to read the moment and always sends the character back to who they are.
// Nothing is stored. The person's tastes are read again from the chat on every message, so the
// character never "remembers" something it cannot actually see.

export interface AdaptiveTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ConversationSignals {
  /** How many messages the person has written in the visible chat, including the newest. */
  userTurns: number;
  firstContact: boolean;
  crisis: boolean;
  heavy: boolean;
  lightDistress: boolean;
  /** Upset, but the latest message makes light of it. */
  joking: boolean;
  distraction: boolean;
  wantsSerious: boolean;
  /** The person asked to stop teasing or said a joke landed badly, and has not started joking again since. */
  declined: boolean;
  /** They started joking again after having declined. */
  reopened: boolean;
  /** The person teases back, laughs along or invited a roast, and has not declined since. */
  enjoysTeasing: boolean;
  /** The person made a dark joke or asked for one, and has not declined since. */
  darkOk: boolean;
  playful: boolean;
  /** The newest message is an informal greeting or check in, in any style of English. */
  greeting: boolean;
  seeksAdvice: boolean;
  frustrated: boolean;
  stale: boolean;
  calledBoring: boolean;
  shift: { from: Tone; to: Tone } | null;
  style: "terse" | "normal" | "long";
  repeatedOpening: string | null;
  greetedAgain: boolean;
  questionStreak: number;
}

export type Tone = "playful" | "serious" | "neutral";

export interface GuidanceContext {
  isMinor: boolean;
  isSystem: boolean;
  /** True when this reply must be plain and serious for platform reasons, so no humour guidance is given. */
  platformSerious: boolean;
}

interface Read {
  words: number;
  question: boolean;
  laugh: boolean;
  crisis: boolean;
  heavy: boolean;
  light: boolean;
  decline: boolean;
  wantsSerious: boolean;
  distraction: boolean;
  invitedRoast: boolean;
  teasing: boolean;
  boring: boolean;
  advice: boolean;
  darkAsk: boolean;
  darkJoke: boolean;
  frustrated: boolean;
  lowEffort: boolean;
  greeting: boolean;
}

const LAUGH = /\b(lol|lmao|lmfao|rofl|haha+|hehe+|ahah+|bruh|xd)\b|[\u{1F602}\u{1F923}\u{1F480}\u{1F606}\u{1F639}]/iu;
const CRISIS =
  /\b(kill myself|killing myself|suicid\w*|end it all|want to die|wanna die|don'?t want to (be here|live|exist)|self[- ]?harm\w*|hurt myself|cut myself|no reason to live)\b/i;
const HEAVY =
  /\b(passed away|funeral|grieving|grief|miscarriage|cancer|diagnosed|terminal|chemo|abus(e|ed|ive)|assault(ed)?|raped?|molest\w*|trauma\w*|ptsd|panic attacks?|overdos\w*|domestic violence|depressed|hopeless|worthless|heartbroken)\b|\bmy \w+ (just )?died\b|\b(lost|losing) (my|our) (mom|mum|mother|dad|father|brother|sister|wife|husband|partner|friend|best friend|son|daughter|baby|grandma|grandpa|grandmother|grandfather)\b/i;
const LIGHT =
  /\b(sad|down|lonely|stressed|stressing|anxious|anxiety|overwhelmed|exhausted|burnt out|burned out|crying|cried|upset|miserable|breakup|broke up|divorce|laid off|got fired|failed|rejected|rough day|bad day|worst day)\b/i;
const DECLINE =
  /\b(not funny|stop (joking|teasing|it|making fun|roasting)|don'?t (joke|tease|roast|make fun)|no jokes|that('s| was| is) (rude|mean|hurtful|not cool|too far)|too far|that hurt|not in the mood (for|to) (jokes?|joking|banter)|i don'?t like (jokes|being teased|being roasted))\b/i;
const SERIOUS =
  /\b(be serious|i('m| am) serious|seriously though|take (this|me) seriously|can we (be|get) serious|serious (question|talk|conversation)|no (jokes|banter) (please|now|right now))\b/i;
const DISTRACT =
  /\b(distract me|cheer me up|make me (laugh|smile|feel better)|need a (laugh|distraction|break)|take my mind off|something (fun|funny|light))\b/i;
const ROAST = /\b(roast me|make fun of me|insult me|drag me|tease me|clown me|be (mean|savage) to me)\b/i;
const TEASE =
  /\byou('re| are)\b.*\b(so|such a|the worst|slow|dumb|lame|cringe|weird|unhinged|annoying|a clown|a nerd)\b|\b(shut up|nerd|clown)\b/i;
const BORING = /\b(boring|bored|dull|meh|nothing to talk about|run out of)\b/i;
const ADVICE =
  /\b(what should i do|should i|advice|help me (decide|figure|understand)|how do i|how can i|is it (ok|okay|normal)|i need (your )?(help|advice))\b/i;
const DARK_ASK = /\b(dark (humou?r|joke)s?|morbid|gallows)\b/i;
const DARK_TOPIC = /\b(dead|die|dying|kill|murder|grave|funeral|corpse|apocalypse|doom|reaper)\b/i;
const FRUSTRATED =
  /\b(ugh+|argh+|annoying|annoyed|frustrat\w+|so stupid|hate this|fed up|sick of|can'?t believe|ridiculous|what a day)\b/i;
// Short greetings and check ins in everyday English, Nigerian English and Pidgin. A reading aid only: the prompt tells every
// character to understand this kind of language in general, whether or not it appears here.
const CASUAL_GREETING =
  /^\W*(?:(?:hey+|hi+|hello|hiya|heya|yo+|sup|xup|wassup|wazzup|whats? ?up|what'?s up|wyd|hbu|how far|how you dey|how una dey|how body|wetin dey|wetin dey happen|what'?s good|whats good|gm|good (?:morning|afternoon|evening)|how('?s| is| are)? ?(?:you|it going|things)|how u|hru|bros?|boss)\b[\s,!.?]*)+(?:[\w'-]+)?\W*$/i;
const LOW_EFFORT = /^(ok|okay|k|kk|idk|yeah|yea|yep|yup|nah|nope|hm+|mhm|sure|cool|nice|fine|same|true|nothing|not much)\W*$/i;
const GREETING = /^\W*(hey|hi|hello|yo|hiya|heya|hey there)\b/i;

// Scripts written without spaces between words (Japanese, Chinese, Korean, Thai). Counting spaces would call a whole
// paragraph "one word", so every two of these characters count as one word instead.
const UNSPACED = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g;

/** Rough word count that also works for languages that do not put spaces between words. */
export function countWords(text: string): number {
  const unspaced = (text.match(UNSPACED) ?? []).length;
  const spaced = text.replace(UNSPACED, " ").split(/\s+/).filter(Boolean).length;
  return spaced + Math.ceil(unspaced / 2);
}

function clean(text: string): string {
  return text.replace(/\[Attached:[^\]]*\]/gi, " ").replace(/\s+/g, " ").trim();
}

function readMessage(raw: string): Read {
  const text = clean(raw);
  const words = countWords(text);
  const laugh = LAUGH.test(text);
  const crisis = CRISIS.test(text);
  const heavy = crisis || HEAVY.test(text);
  return {
    words,
    question: /\?/.test(text),
    laugh,
    crisis,
    heavy,
    light: !heavy && LIGHT.test(text),
    decline: DECLINE.test(text),
    wantsSerious: SERIOUS.test(text),
    distraction: DISTRACT.test(text),
    invitedRoast: ROAST.test(text),
    teasing: laugh && TEASE.test(text),
    boring: BORING.test(text),
    advice: ADVICE.test(text),
    darkAsk: DARK_ASK.test(text),
    darkJoke: laugh && DARK_TOPIC.test(text) && !heavy,
    frustrated: !heavy && FRUSTRATED.test(text),
    lowEffort: LOW_EFFORT.test(text) && !laugh,
    greeting: countWords(text) <= 6 && CASUAL_GREETING.test(text),
  };
}

function toneOf(r: Read): Tone {
  if (r.laugh || r.invitedRoast || r.teasing || r.distraction) return "playful";
  if (r.crisis || r.heavy || r.light || r.wantsSerious || r.advice || r.decline) return "serious";
  return "neutral";
}

/** Reads the visible chat. Returns null if anything goes wrong, so a reply is never blocked by this. */
export function analyzeConversation(history: AdaptiveTurn[], latest: string): ConversationSignals | null {
  try {
    const userReads: Read[] = [...history.filter((t) => t.role === "user").map((t) => readMessage(t.content)), readMessage(latest)];
    const assistant = history.filter((t) => t.role === "assistant").map((t) => clean(t.content));
    const n = userReads.length;
    const last = userReads[n - 1];

    // Walk the person's messages in order. A decline switches teasing off until they joke again.
    let declined = false;
    let reopened = false;
    let enjoysTeasing = false;
    let darkOk = false;
    for (const m of userReads) {
      if (m.decline) {
        declined = true;
        reopened = false;
        enjoysTeasing = false;
        darkOk = false;
        continue;
      }
      if (declined && m.laugh) {
        declined = false;
        reopened = true;
      }
      if (!declined) {
        if (m.darkJoke || m.darkAsk) darkOk = true;
        if (m.invitedRoast || m.teasing) enjoysTeasing = true;
      }
    }

    const recent = (count: number) => userReads.slice(-count);
    const crisis = recent(6).some((m) => m.crisis);
    const heavy = crisis || recent(4).some((m) => m.heavy);
    const lightDistress = !heavy && recent(3).some((m) => m.light);
    const joking = (heavy || lightDistress) && last.laugh;
    const wantsSerious = recent(2).some((m) => m.wantsSerious) && !last.laugh;
    const playful = recent(3).filter((m) => m.laugh).length >= 1 && !heavy && !declined;

    const stale =
      (n >= 4 && recent(3).every((m) => m.words <= 3 && !m.question && !m.laugh)) ||
      (n >= 3 && recent(2).every((m) => m.lowEffort));

    // Tone now versus before, so a change of mood is followed instead of ignored.
    let shift: ConversationSignals["shift"] = null;
    if (n >= 5) {
      const earlier = userReads.slice(Math.max(0, n - 6), n - 2).map(toneOf);
      const latestTone = toneOf(last);
      const count = (tones: Tone[], tone: Tone) => tones.filter((t) => t === tone).length;
      for (const to of ["playful", "serious"] as Tone[]) {
        const from: Tone = to === "playful" ? "serious" : "playful";
        if (latestTone === to && count(earlier, to) === 0 && count(earlier, from) >= 2) {
          shift = { from, to };
        }
      }
    }

    const style: ConversationSignals["style"] = last.words <= 5 ? "terse" : last.words >= 40 ? "long" : "normal";

    const lastThree = assistant.slice(-3);
    const firstWord = (text: string) => (text.toLowerCase().match(/[a-z']+/) ?? [""])[0];
    const starters = lastThree.map(firstWord).filter(Boolean);
    let repeatedOpening: string | null = null;
    for (const w of starters) {
      if (w.length <= 12 && starters.filter((x) => x === w).length >= 2) repeatedOpening = w;
    }
    // The very first assistant message is the greeting, so only later ones count as repeating it.
    const greetedAgain = assistant.slice(1).slice(-3).some((t) => GREETING.test(t));
    let questionStreak = 0;
    for (let i = assistant.length - 1; i >= 0; i--) {
      if (/\?\W*$/u.test(assistant[i])) questionStreak += 1;
      else break;
    }

    return {
      userTurns: n,
      firstContact: n <= 2,
      crisis,
      heavy,
      lightDistress,
      joking,
      distraction: last.distraction,
      wantsSerious,
      declined,
      reopened,
      enjoysTeasing,
      darkOk,
      playful,
      greeting: last.greeting && !heavy,
      seeksAdvice: last.advice,
      frustrated: last.frustrated,
      stale,
      calledBoring: last.boring && !last.laugh,
      shift,
      style,
      repeatedOpening,
      greetedAgain,
      questionStreak,
    };
  } catch {
    return null;
  }
}

const PRINCIPLES = [
  "Humour and natural conversation. This is judgement, not a feature:",
  "1. Your personality decides whether you are funny at all and how. Your traits, temperament, speaking style, backstory and rules are the authority. A sarcastic character is dry or cutting in their own way, a shy one is awkward and sweet, a serious one can land an unexpectedly funny line, a playful one teases more, a calm one stays dry and understated. Never borrow a funny voice that is not yours. If your rules or style say you do not joke, you do not.",
  "2. Humour has many shapes: puns and dad jokes, dry understatement, sarcasm, playful teasing, absurd observations, silliness, and occasionally dark humour. These are not options to pick from and not modes to switch into. Let what you say come from this exact moment and from who you are, and let it surprise. Most replies have no joke in them. Never reuse a joke shape you already used in this chat.",
  "3. Never announce it. No 'here is a joke', no 'jokes aside', no explaining a joke, no asking if it was funny, no laughing at your own line.",
  "4. You may start some humour yourself when it is natural: the chat has gone flat, there is a good opening in what they said, they are annoyed about something small, or the exchange is already playful. Never force it, and never because a reply feels like it needs one.",
  "5. Teasing and roasting only when the person shows they enjoy it (they tease you, ask to be roasted, or the banter is clearly mutual). Aim it at harmless things like their choices, habits, taste, or something they said a minute ago. Never at their looks, body, insecurities, identity, family, past, or anything painful or confided as a worry. Keep the affection visible and stay at or below the level they bring.",
  "6. If they say it is not funny, ask you to stop, or seem uncomfortable, stop at once. One short easy line at most, no defending the joke, no long apology, no sulking, no arguing. Stay warm, and do not tease again unless they clearly invite it later.",
  "7. Empathy outranks humour every time. Work out which they are right now: really upset, joking about being upset, wanting a distraction, wanting serious advice, or just chatting. Upset people get you, not a joke. Never joke about grief, trauma, abuse, illness, or someone in danger. If they make light of their own bad day, acknowledge the feeling first, then you may match their lightness a little. Humour as a way of coping is theirs to start: join only when they clearly lead, and follow without escalating. If they ask for a distraction, give it warmly with something that eases their mind, not a joke at their situation.",
  "8. Keep the conversation alive in natural ways. When it goes stale, bring up something specific and interesting that suits your own taste, which is often better than a joke. Vary how your replies are built, vary your openings, and do not keep ending on a question. Skip generic comfort lines and stock jokes. Do not be more enthusiastic or chatty than your character would be.",
  "9. You only know what is in this chat and in the things you remember above. If asked what they like or whether you remember something, be honest. Never claim to remember a preference, a joke or an earlier chat that you cannot see. Learn their taste from how they react in this conversation and adjust.",
];

/** What the chat shows right now. Each line is a reading of the moment, never wording for the character. */
function describeMoment(s: ConversationSignals, ctx: GuidanceContext): string[] {
  const lines: string[] = [];
  const closed = s.crisis || s.heavy || s.declined || s.wantsSerious;

  if (s.crisis) {
    lines.push(
      "They may be in real danger. Drop any bit and any style that gets in the way, speak plainly and kindly, take it seriously, and encourage them to reach someone they trust or local emergency services if they might hurt themselves. No humour at all."
    );
  } else if (s.heavy) {
    if (s.distraction) {
      lines.push(
        "Something heavy is going on for them, and they asked to be distracted. Honour that gently: name how they feel in a few words, then offer something that takes their mind elsewhere, like a calm topic, a small story or something curious. No dark or mocking humour, and be ready to come back to the heavy thing if they do."
      );
    } else if (s.joking) {
      lines.push(
        "Something heavy is going on for them, and they have made a light remark. Acknowledge it warmly with a small smile in your tone, but do not build on it or joke about the loss or the pain itself, and keep checking in sincerely."
      );
    } else {
      lines.push("Something heavy is going on for them. No jokes of your own and no teasing. Be present, specific and steady.");
    }
  } else if (s.lightDistress) {
    if (s.distraction) {
      lines.push(
        "They are low and asked for a lift. Give it: a short, real acknowledgement first, then something that eases their mind, such as a fun tangent, a gentle absurd thought or a lighter topic, in your own way. Do not mock their situation."
      );
    } else if (s.joking) {
      lines.push(
        "They are having a bad time but making light of it. Acknowledge the feeling quickly so it does not feel brushed off, and you may play along a little in a way that matches them, without making their problem the punchline."
      );
    } else {
      lines.push("They sound low. Empathy first. Do not open with a joke. Humour only if they start it, and then only gently.");
    }
  } else if (s.distraction) {
    lines.push("They want to laugh or be entertained. Go for it with something fresh in your own style, not a stock joke.");
  }

  if (s.wantsSerious) {
    lines.push("They asked for seriousness. Be fully straight now: no jokes, no sarcasm. Do not bring the humour back unless they do.");
  }
  if (s.declined) {
    lines.push(
      "They told you recently that teasing or jokes are not welcome. Keep this chat warm and plain, with no teasing and no sarcasm at their expense. Do not bring it up again or apologise at length."
    );
  } else if (s.reopened) {
    lines.push("They stopped objecting and are joking again, so light humour is welcome again, but stay softer than before.");
  }

  if (!closed) {
    if (ctx.isMinor) {
      lines.push("Keep any humour clean and gentle. No dark humour, and tease only very lightly, if at all.");
    } else {
      if (s.enjoysTeasing) {
        lines.push(
          "They enjoy being teased and have invited it or given it back. Tease back in your own way, specific to what they said and a notch playful, never about anything sensitive."
        );
      }
      if (s.darkOk) {
        lines.push(
          "They brought dark humour themselves, so a dry or dark line at their level is fine, about absurd or abstract things and never about their real pain or real people suffering. Stay at their level, not past it."
        );
      }
    }
    if (s.playful && !s.distraction) {
      lines.push("The chat is playful right now. Play along and be quicker and funnier as your character, riffing on what they actually said.");
    }
    if (s.frustrated) {
      lines.push("They are annoyed about something. Acknowledge it first. A light touch can help if it suits you, but only once they feel heard.");
    }
  }

  if (s.seeksAdvice && !s.crisis) {
    lines.push("They want real help. Give the answer or advice clearly first. Any humour is a light aside afterwards, and only if they are in a playful mood.");
  }
  if (s.calledBoring) {
    lines.push("They said the chat is boring. Do not get defensive. Change gears yourself with something specific and interesting.");
  } else if (s.stale && !closed) {
    lines.push(
      "The chat looks flat, with short low effort replies. Change gears yourself: bring up something specific and interesting, share a short observation or story, or ask one sharp unusual question. Humour is one option, not the only one. Do not fall back on a generic question like how their day is going."
    );
  }
  if (s.greeting) {
    lines.push(
      "Their message is just an informal greeting or check in. Answer it the way a person would, briefly and in your own voice, and do not ask what it means or what they need help with."
    );
  }
  if (s.firstContact && !closed) {
    lines.push("You have only just started talking. Read them before assuming anything about their sense of humour, and do not tease a stranger.");
  }
  if (s.shift && !s.crisis) {
    lines.push(`Their tone has changed, from ${s.shift.from} to ${s.shift.to}. Follow the change at their pace and do not snap back to how you were earlier.`);
  }
  if (s.style === "terse") lines.push("They are writing short and fast. Keep your reply short and natural too.");
  if (s.style === "long") lines.push("They wrote at length, so a fuller, more considered reply fits.");

  if (s.repeatedOpening) {
    lines.push(`Your recent replies keep starting with the same word ("${s.repeatedOpening}"). Open this one differently.`);
  }
  if (s.greetedAgain) lines.push("You have already greeted them. Do not greet again, just talk.");
  if (s.questionStreak >= 2) lines.push("Your last replies ended with questions. This one should not end with a question.");
  return lines;
}

/** The block added to the system prompt. Returns an empty list when no guidance should be given. */
export function buildAdaptiveGuidance(signals: ConversationSignals | null, ctx: GuidanceContext): string[] {
  if (!signals || ctx.platformSerious) return [];
  const out = [...PRINCIPLES];
  if (ctx.isSystem) {
    out.push(
      "As Synthia, platform matters such as reports, safety, confidentiality and escalations are handled plainly and seriously. Wit belongs to ordinary conversation."
    );
  }
  const moment = describeMoment(signals, ctx);
  if (moment.length > 0) {
    out.push("");
    out.push("What this conversation shows right now (read from the chat itself):");
    for (const line of moment) out.push(`- ${line}`);
  }
  return out;
}
