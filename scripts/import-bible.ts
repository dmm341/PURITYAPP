/**
 * One-time local Bible import script (never shipped to the frontend).
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SECRET_KEY=... npx tsx scripts/import-bible.ts ./path/to/kjv.json [KJV]
 *
 * Expected JSON format: array of books:
 *   [{ "name": "Genesis", "chapters": [["In the beginning...", ...], ...] }, ...]
 * or object keyed by book name.
 */

import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const BIBLE_BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
  '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
  'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon',
  'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah',
  'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians',
  '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians',
  '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation',
];

interface VerseRow {
  translation: string;
  book: string;
  book_order: number;
  chapter: number;
  verse: number;
  text: string;
}

async function main() {
  const filePath = process.argv[2];
  const translation = process.argv[3] || 'KJV';
  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!filePath || !url || !secretKey) {
    console.error('Usage: SUPABASE_URL=... SUPABASE_SECRET_KEY=... npx tsx scripts/import-bible.ts <kjv.json> [KJV]');
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const books: Array<{ name: string; chapters: string[][] }> = Array.isArray(raw)
    ? raw
    : Object.entries(raw).map(([name, chapters]) => ({ name, chapters: chapters as string[][] }));

  const rows: VerseRow[] = [];
  books.forEach((b, idx) => {
    const orderIdx = BIBLE_BOOKS.indexOf(b.name);
    const book_order = orderIdx >= 0 ? orderIdx + 1 : idx + 1;
    b.chapters.forEach((verses, chIdx) => {
      verses.forEach((text, vIdx) => {
        rows.push({
          translation,
          book: b.name,
          book_order,
          chapter: chIdx + 1,
          verse: vIdx + 1,
          text: String(text).trim(),
        });
      });
    });
  });

  console.log(`Prepared ${rows.length} verses for ${translation}. Inserting in batches of 500...`);
  const supabase = createClient(url, secretKey);

  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    const { error } = await supabase
      .from('bible_verses')
      .upsert(batch, { onConflict: 'translation,book,chapter,verse' });
    if (error) {
      console.error(`Batch ${i} failed:`, error.message);
      process.exit(1);
    }
    if ((i / 500) % 10 === 0) {
      console.log(`Inserted ${Math.min(i + 500, rows.length)} / ${rows.length}`);
    }
  }

  console.log('Done! Verify count:', rows.length);
}

main();
