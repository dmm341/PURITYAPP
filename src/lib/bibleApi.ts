export interface BibleVersion {
  id: string;
  abbreviation: string;
  name: string;
}

export interface ParsedVerse {
  id: number;
  book: string;
  chapter: number;
  verse: number;
  text: string;
}

const BOOK_TO_USFM: Record<string, string> = {
  Genesis: 'GEN',
  Exodus: 'EXO',
  Leviticus: 'LEV',
  Numbers: 'NUM',
  Deuteronomy: 'DEU',
  Joshua: 'JOS',
  Judges: 'JDG',
  Ruth: 'RUT',
  '1 Samuel': '1SA',
  '2 Samuel': '2SA',
  '1 Kings': '1KI',
  '2 Kings': '2KI',
  '1 Chronicles': '1CH',
  '2 Chronicles': '2CH',
  Ezra: 'EZR',
  Nehemiah: 'NEH',
  Esther: 'EST',
  Job: 'JOB',
  Psalms: 'PSA',
  Psalm: 'PSA',
  Proverbs: 'PRO',
  Ecclesiastes: 'ECC',
  'Song of Solomon': 'SNG',
  Isaiah: 'ISA',
  Jeremiah: 'JER',
  Lamentations: 'LAM',
  Ezekiel: 'EZK',
  Daniel: 'DAN',
  Hosea: 'HOS',
  Joel: 'JOL',
  Amos: 'AMO',
  Obadiah: 'OBA',
  Jonah: 'JON',
  Micah: 'MIC',
  Nahum: 'NAM',
  Habakkuk: 'HAB',
  Zephaniah: 'ZEP',
  Haggai: 'HAG',
  Zechariah: 'ZEC',
  Malachi: 'MAL',
  Matthew: 'MAT',
  Mark: 'MRK',
  Luke: 'LUK',
  John: 'JHN',
  Acts: 'ACT',
  Romans: 'ROM',
  '1 Corinthians': '1CO',
  '2 Corinthians': '2CO',
  Galatians: 'GAL',
  Ephesians: 'EPH',
  Philippians: 'PHP',
  Colossians: 'COL',
  '1 Thessalonians': '1TH',
  '2 Thessalonians': '2TH',
  '1 Timothy': '1TI',
  '2 Timothy': '2TI',
  Titus: 'TIT',
  Philemon: 'PHM',
  Hebrews: 'HEB',
  James: 'JAS',
  '1 Peter': '1PE',
  '2 Peter': '2PE',
  '1 John': '1JN',
  '2 John': '2JN',
  '3 John': '3JN',
  Jude: 'JUD',
  Revelation: 'REV',
};

export const DEFAULT_BIBLES: BibleVersion[] = [
  { id: 'de4e12af7f28f599-02', abbreviation: 'KJV', name: 'King James (Authorised) Version' },
  { id: 'bba9f40183526463-01', abbreviation: 'BSB', name: 'Berean Standard Bible' },
  { id: '9879dbb7cfe39e4d-01', abbreviation: 'WEB', name: 'World English Bible' },
  { id: '06125adad2d5898a-01', abbreviation: 'ASV', name: 'American Standard Version' },
];

export async function fetchAvailableBibles(): Promise<BibleVersion[]> {
  const res = await fetch('/api/bible/bibles?language=eng');
  if (!res.ok) {
    throw new Error(`Bible API error (${res.status})`);
  }
  const json = await res.json();
  const list = (json.data ?? []) as Array<{
    id: string;
    abbreviation?: string;
    abbreviationLocal?: string;
    name: string;
  }>;

  const seen = new Set<string>();
  const versions: BibleVersion[] = [];
  for (const item of list) {
    const abbr = (item.abbreviationLocal || item.abbreviation || item.name).trim();
    if (seen.has(abbr)) continue;
    seen.add(abbr);
    versions.push({ id: item.id, abbreviation: abbr, name: item.name });
  }

  return versions.sort((a, b) => a.abbreviation.localeCompare(b.abbreviation));
}

export async function fetchChapterFromApi(
  bibleId: string,
  book: string,
  chapter: number,
): Promise<ParsedVerse[]> {
  const usfm = BOOK_TO_USFM[book];
  if (!usfm) {
    throw new Error(`Unknown book: ${book}`);
  }

  const chapterId = `${usfm}.${chapter}`;
  const url = `/api/bible/bibles/${encodeURIComponent(bibleId)}/chapters/${encodeURIComponent(chapterId)}?content-type=text&include-verse-numbers=true&include-titles=false`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not load ${book} ${chapter} (${res.status})`);
  }

  const json = await res.json();
  const content: string = json?.data?.content ?? '';
  if (!content.trim()) return [];

  const verses: ParsedVerse[] = [];
  const regex = /\[(\d+)\]\s*([\s\S]*?)(?=\[\d+\]|$)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const verseNum = Number(match[1]);
    const text = match[2].replace(/\s+/g, ' ').trim();
    if (verseNum && text) {
      verses.push({
        id: chapter * 1000 + verseNum,
        book,
        chapter,
        verse: verseNum,
        text,
      });
    }
  }

  return verses;
}
