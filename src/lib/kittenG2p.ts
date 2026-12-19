import { phonemize as espeakPhonemize } from 'phonemizer';

const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];
const ORDINALS: Record<string, string> = {
  one: 'first',
  two: 'second',
  three: 'third',
  four: 'fourth',
  five: 'fifth',
  six: 'sixth',
  seven: 'seventh',
  eight: 'eighth',
  nine: 'ninth',
  twelve: 'twelfth',
};
const ABBREV: Record<string, string> = {
  mr: 'Mister',
  mrs: 'Missus',
  ms: 'Miss',
  dr: 'Doctor',
  prof: 'Professor',
  rev: 'Reverend',
  hon: 'Honourable',
  sr: 'Senior',
  jr: 'Junior',
  vs: 'versus',
  etc: 'et cetera',
  approx: 'approximately',
  dept: 'department',
  fig: 'figure',
  vol: 'volume',
  pp: 'pages',
  inc: 'Incorporated',
  ltd: 'Limited',
  corp: 'Corporation',
  st: 'Saint',
};

const CURRENCY: Record<string, [string, string]> = {
  $: ['dollar', 'cent'],
  '€': ['euro', 'cent'],
  '£': ['pound', 'penny'],
  '¥': ['yen', 'sen'],
  '₹': ['rupee', 'paisa'],
};

function chunkToWords(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rem < 20) {
    if (rem) parts.push(ONES[rem]);
  } else {
    const t = TENS[Math.floor(rem / 10)];
    const o = ONES[rem % 10];
    parts.push(o ? `${t} ${o}` : t);
  }
  return parts.join(' ');
}

function intToWords(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'zero';
  if (n < 0) return `minus ${intToWords(-n)}`;
  let num = Math.floor(n);
  const parts: string[] = [];
  let scaleIdx = 0;
  while (num > 0 && scaleIdx < SCALES.length) {
    const chunk = num % 1000;
    if (chunk > 0) {
      const words = chunkToWords(chunk);
      parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    num = Math.floor(num / 1000);
    scaleIdx++;
  }
  return parts.join(' ');
}

function numberStringToWords(raw: string): string {
  const clean = raw.replace(/,/g, '');
  if (clean.includes('.')) {
    const [intPart, decPart] = clean.split('.');
    const left = intPart ? intToWords(Number(intPart)) : 'zero';
    const right = decPart
      .split('')
      .map((d) => intToWords(Number(d)))
      .join(' ');
    return `${left} point ${right}`;
  }
  const n = Number(clean);
  // Natural spoken years like 1984 or 2026
  if (/^\d{4}$/.test(clean) && n >= 1100 && n <= 2099 && n % 1000 !== 0) {
    const hi = Math.floor(n / 100);
    const lo = n % 100;
    if (lo === 0) return `${intToWords(hi)} hundred`;
    if (lo < 10) return `${intToWords(hi)} oh ${intToWords(lo)}`;
    return `${intToWords(hi)} ${intToWords(lo)}`;
  }
  return intToWords(n);
}

function toOrdinalWords(n: number): string {
  const w = intToWords(n);
  const tokens = w.split(' ');
  const last = tokens[tokens.length - 1] || '';
  if (ORDINALS[last]) {
    tokens[tokens.length - 1] = ORDINALS[last];
  } else if (last.endsWith('y')) {
    tokens[tokens.length - 1] = `${last.slice(0, -1)}ieth`;
  } else {
    tokens[tokens.length - 1] = `${last}th`;
  }
  return tokens.join(' ');
}

/**
 * Expands numbers, times, currency, abbreviations, and symbols into spoken English
 * while preserving prosody punctuation (. , ! ? ; :).
 */
export function normalizeTextForKitten(input: string): string {
  let text = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, ', ')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove URLs/emails cleanly
  text = text.replace(/https?:\/\/\S+/gi, ' link ');

  // Time like 3:45 pm
  text = text.replace(/\b(\d{1,2}):(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?/gi, (_, hStr, mStr, ap) => {
    const h = Number(hStr);
    const m = Number(mStr);
    const minWords = m === 0 ? "o'clock" : m < 10 ? `oh ${intToWords(m)}` : intToWords(m);
    const apWords = ap ? ` ${ap.replace(/\./g, '').toUpperCase().split('').join(' ')}` : '';
    return `${intToWords(h)} ${minWords}${apWords}`;
  });

  // Currency like $24.50 or $5M
  text = text.replace(/([$€£¥₹])\s*([\d,]+(?:\.\d+)?)\s*([KMBT])?\b/gi, (_, sym, num, mag) => {
    const [unit, sub] = CURRENCY[sym] || ['dollar', 'cent'];
    if (mag) {
      const magMap: Record<string, string> = { k: 'thousand', m: 'million', b: 'billion', t: 'trillion' };
      return `${numberStringToWords(num)} ${magMap[mag.toLowerCase()] || ''} ${unit}s`;
    }
    const clean = num.replace(/,/g, '');
    if (clean.includes('.')) {
      const [d, c] = clean.split('.');
      const dollars = Number(d);
      const cents = Number(c.padEnd(2, '0').slice(0, 2));
      const dPart = `${intToWords(dollars)} ${dollars === 1 ? unit : `${unit}s`}`;
      return cents > 0 ? `${dPart} and ${intToWords(cents)} ${cents === 1 ? sub : `${sub}s`}` : dPart;
    }
    const val = Number(clean);
    return `${intToWords(val)} ${val === 1 ? unit : `${unit}s`}`;
  });

  // Percentages
  text = text.replace(/(-?[\d,]+(?:\.\d+)?)\s*%/g, (_, n) => `${numberStringToWords(n)} percent`);

  // Ordinals like 1st, 22nd
  text = text.replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n) => toOrdinalWords(Number(n)));

  // Abbreviations
  text = text.replace(/\b([A-Za-z]{2,6})\./g, (full, word) => {
    const hit = ABBREV[word.toLowerCase()];
    return hit || full;
  });

  // Symbols
  text = text
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/=/g, ' equals ')
    .replace(/°/g, ' degrees ');

  // Generic numbers
  text = text.replace(/(?<![A-Za-z])-?\d[\d,]*(?:\.\d+)?/g, (num) => {
    if (num.startsWith('-')) return `minus ${numberStringToWords(num.slice(1))}`;
    return numberStringToWords(num);
  });

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Converts eSpeak-NG IPA output to Misaki's 178-token IPA inventory.
 */
function espeakToMisakiIpa(espeak: string): string {
  return espeak
    .replace(/oː(?=ɹ)/g, 'ɔ')
    .replace(/tʃ/g, 'ʧ')
    .replace(/dʒ/g, 'ʤ')
    .replace(/eɪ/g, 'A')
    .replace(/aɪ/g, 'I')
    .replace(/oʊ/g, 'O')
    .replace(/aʊ/g, 'W')
    .replace(/ɔɪ/g, 'Y')
    .replace(/n̩/g, 'ən')
    .replace(/l̩/g, 'əl')
    .replace(/m̩/g, 'əm')
    .replace(/ɾ/g, 'T')
    .replace(/ʔ/g, 't')
    .replace(/g/g, 'ɡ')
    .replace(/ː/g, '')
    .replace(/[\u0329\u030d\u032f\u032a]/g, '');
}

const END_TOKEN = 10;
const MAX_PHONEMES = 340;
const oovCache = new Map<string, string>();

async function lookupWordMisaki(word: string, cmu: Record<string, string>): Promise<string> {
  const lower = word.toLowerCase();
  if (cmu[lower]) return cmu[lower];

  // Possessive / plural / suffix rules using CMU stems
  if (lower.endsWith("'s") && cmu[lower.slice(0, -2)]) {
    const stem = cmu[lower.slice(0, -2)];
    const last = stem[stem.length - 1] || '';
    const suffix = /[ptkfθ]/.test(last) ? 's' : /[szʃʒʧʤ]/.test(last) ? 'ᵻz' : 'z';
    return stem + suffix;
  }
  if (lower.endsWith('s') && lower.length > 3 && cmu[lower.slice(0, -1)]) {
    const stem = cmu[lower.slice(0, -1)];
    const last = stem[stem.length - 1] || '';
    const suffix = /[ptkfθ]/.test(last) ? 's' : /[szʃʒʧʤ]/.test(last) ? 'ᵻz' : 'z';
    return stem + suffix;
  }
  if (lower.endsWith('ly') && lower.length > 4 && cmu[lower.slice(0, -2)]) {
    return `${cmu[lower.slice(0, -2)]}li`;
  }
  if (lower.includes('-')) {
    const parts = lower.split('-').filter(Boolean);
    if (parts.length > 1) {
      const resolved = await Promise.all(parts.map((p) => lookupWordMisaki(p, cmu)));
      return resolved.join(' ');
    }
  }

  const cached = oovCache.get(lower);
  if (cached !== undefined) return cached;

  try {
    const out = await espeakPhonemize(word, 'en-us');
    const converted = espeakToMisakiIpa(out.join(' ').trim());
    oovCache.set(lower, converted);
    return converted;
  } catch {
    return '';
  }
}

export async function phonemizeToTokenChunks(
  rawText: string,
  vocab: Record<string, number>,
  cmu: Record<string, string>
): Promise<number[][]> {
  const normalized = normalizeTextForKitten(rawText);
  if (!normalized) return [];

  // Split into words, whitespace, and punctuation while keeping natural pauses
  const parts = normalized.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*|[,.;:!?]+|\s+/g) || [];
  let phonemeStr = '';

  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      if (phonemeStr && !phonemeStr.endsWith(' ')) phonemeStr += ' ';
    } else if (/^[,.;:!?]+$/.test(part)) {
      phonemeStr = phonemeStr.replace(/\s+$/, '') + part[0];
    } else {
      const ipa = await lookupWordMisaki(part, cmu);
      if (ipa) phonemeStr += ipa;
    }
  }

  phonemeStr = phonemeStr
    .replace(/\t/g, ' ')
    .replace(/['‘’]/g, '')
    .trim();

  // Filter strictly to model vocab
  let filtered = '';
  for (const ch of phonemeStr) {
    if (vocab[ch] !== undefined) filtered += ch;
    else if (ch === '(' || ch === ')') filtered += ',';
  }
  filtered = filtered.replace(/\s+/g, ' ').trim();
  if (!filtered) return [];

  const chunks: string[] = [];
  let rest = filtered;
  while (rest.length > MAX_PHONEMES) {
    let cut = rest.lastIndexOf(',', MAX_PHONEMES);
    if (cut < 60) cut = rest.lastIndexOf(' ', MAX_PHONEMES);
    if (cut < 40) cut = MAX_PHONEMES;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);

  return chunks.map((chunk) => {
    const ids: number[] = [0];
    for (const ch of chunk) {
      const id = vocab[ch];
      if (id !== undefined) ids.push(id);
    }
    ids.push(END_TOKEN, 0);
    return ids;
  });
}
