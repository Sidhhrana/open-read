export interface WordLookupResult {
  word: string;
  phonetic?: string;
  partOfSpeech?: string;
  definition: string;
  example?: string;
  offlineFallback?: boolean;
}

const OFFLINE_MINI_LEXICON: Record<string, Omit<WordLookupResult, 'word'>> = {
  acknowledged: {
    phonetic: '/əkˈnɒlɪdʒd/',
    partOfSpeech: 'adjective',
    definition: 'Recognized as being good, true, or existing by general consensus.',
  },
  possession: {
    phonetic: '/pəˈzɛʃən/',
    partOfSpeech: 'noun',
    definition: 'The state of having, owning, or controlling something.',
  },
  fortune: {
    phonetic: '/ˈfɔːtʃən/',
    partOfSpeech: 'noun',
    definition: 'A large amount of money or assets; chance or luck as an arbitrary force.',
  },
  neighbourhood: {
    phonetic: '/ˈneɪbəhʊd/',
    partOfSpeech: 'noun',
    definition: 'A district or community within a town or city.',
  },
  impatiently: {
    phonetic: '/ɪmˈpeɪʃəntli/',
    partOfSpeech: 'adverb',
    definition: 'In a way that shows irritation at waiting or delay.',
  },
  melancholy: {
    phonetic: '/ˈmɛlənkɒli/',
    partOfSpeech: 'noun',
    definition: 'A feeling of pensive sadness, typically with no obvious cause.',
  },
  countenance: {
    phonetic: '/ˈkaʊntɪnəns/',
    partOfSpeech: 'noun',
    definition: 'A person’s face or facial expression.',
  },
};

export async function lookupWord(rawWord: string): Promise<WordLookupResult> {
  const clean = rawWord
    .trim()
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z]+$/g, '');

  if (!clean) {
    return { word: rawWord, definition: 'Select a single word to look up its definition.' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      const first = data?.[0];
      const meaning = first?.meanings?.[0];
      const def = meaning?.definitions?.[0];
      if (def?.definition) {
        return {
          word: first.word || clean,
          phonetic: first.phonetic || first.phonetics?.find((p: { text?: string }) => p.text)?.text,
          partOfSpeech: meaning.partOfSpeech,
          definition: def.definition,
          example: def.example,
        };
      }
    }
  } catch {
    // Fall back gracefully offline
  }

  const local = OFFLINE_MINI_LEXICON[clean];
  if (local) {
    return { word: clean, ...local, offlineFallback: true };
  }

  return {
    word: clean,
    definition: 'Offline mode: connect to the internet to fetch full dictionary entries, or save this word to review later.',
    offlineFallback: true,
  };
}
