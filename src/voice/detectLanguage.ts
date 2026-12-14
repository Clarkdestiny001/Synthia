/**
 * Works out which language a piece of text is written in, so the voice can read it in that language.
 * It looks only at the text itself (never the app or phone language) and never translates anything.
 *
 * Other scripts are told apart by their letters. Latin-script languages are told apart by common words and
 * a few telling letters. It is a light check, not a full detector: when it cannot tell, it says English.
 * Returns a base language code that Cartesia and the browser both understand.
 */

const SCRIPTS: { lang: string;test: RegExp } [] = [
  { lang: "kana", test: /[぀-ヿ]/g },
  { lang: "han", test: /[㐀-䶿一-鿿]/g },
  { lang: "ko", test: /[가-힯ᄀ-ᇿ]/g },
  { lang: "hi", test: /[ऀ-ॿ]/g },
  { lang: "arabic", test: /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g },
  { lang: "cyrillic", test: /[Ѐ-ӿ]/g },
  { lang: "el", test: /[Ͱ-Ͽ]/g },
  { lang: "he", test: /[֐-׿]/g },
  { lang: "th", test: /[฀-๿]/g },
  { lang: "bn", test: /[ঀ-৿]/g },
  { lang: "pa", test: /[਀-੿]/g },
  { lang: "gu", test: /[઀-૿]/g },
  { lang: "ta", test: /[஀-௿]/g },
  { lang: "te", test: /[ఀ-౿]/g },
  { lang: "kn", test: /[ಀ-೿]/g },
  { lang: "ml", test: /[ഀ-ൿ]/g },
  { lang: "ka", test: /[Ⴀ-ჿ]/g },
];

const WORDS: Record < string, string > = {
  en: "the and is are you your to of that it in for with this what my have not was but just can will do i'm don't it's i",
  fr: "le la les des est et je tu vous pas un une que pour avec c'est ça mais suis nous il elle dans sur très bonjour merci oui non",
  es: "el los las de que y es en un una por para con no pero estoy muy te me lo se su más está hola gracias cómo qué",
  pt: "o os as de que e é em um uma para com não mas você estou muito está ele ela uma olá obrigado obrigada também",
  de: "der die das und ist nicht ich du sie wir ein eine mit für auf auch aber wie was hallo danke",
  it: "il lo gli di che e è in un una per con non ma sono molto ciao grazie come cosa anche",
};
const WORD_SETS: Record < string, Set < string >> = Object.fromEntries(Object.entries(WORDS).map(([lang, list]) => [lang, new Set(list.split(" "))]));

const COUNTS = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;

export function detectSpeechLanguage(text: string): string {
  const letters = COUNTS(text, /\p{L}/gu);
  if (letters === 0) return "en";
  
  const counts = SCRIPTS.map((script) => ({ lang: script.lang, n: COUNTS(text, script.test) }));
  const top = counts.reduce((a, b) => (b.n > a.n ? b : a));
  // A script wins when it is a real share of the letters, so a few foreign words inside English do not flip it.
  if (top.n > 0 && top.n / letters >= 0.3) {
    const kana = counts.find((c) => c.lang === "kana")?.n ?? 0;
    if (top.lang === "kana" || (top.lang === "han" && kana > 0)) return "ja";
    if (top.lang === "han") return "zh";
    if (top.lang === "arabic") return /[ٹڈڑںےھہ]/.test(text) ? "ur" : "ar";
    if (top.lang === "cyrillic") return /[іїєґ]/i.test(text) ? "uk" : "ru";
    return top.lang;
  }
  
  const lower = text.toLowerCase();
  const scores: Record < string, number > = { en: 0, fr: 0, es: 0, pt: 0, de: 0, it: 0 };
  for (const word of lower.match(/[\p{L}']+/gu) ?? []) {
    for (const lang of Object.keys(scores))
      if (WORD_SETS[lang].has(word)) scores[lang] += 1;
  }
  if (/[¿¡ñ]/.test(lower)) scores.es += 3;
  if (/[ãõ]/.test(lower)) scores.pt += 3;
  if (/[œêèàùâîôû]/.test(lower)) scores.fr += 1;
  if (/[äöüß]/.test(lower)) scores.de += 2;
  
  let best = "en";
  let bestScore = 0;
  for (const [lang, score] of Object.entries(scores)) {
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return best;
}