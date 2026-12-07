export interface PlanDayReading {
  day_no: number;
  book: string;
  chapter_from: number;
  chapter_to: number;
  secondary?: { book: string; chapter: number };
}

export interface BuiltInPlan {
  slug: string;
  name: string;
  description: string;
  days: PlanDayReading[];
}

export const BUILT_IN_PLANS: BuiltInPlan[] = [
  {
    slug: 'john-21',
    name: 'Gospel of John in 21 days',
    description: 'One chapter of John each day',
    days: Array.from({ length: 21 }, (_, i) => ({
      day_no: i + 1,
      book: 'John',
      chapter_from: i + 1,
      chapter_to: i + 1,
    })),
  },
  {
    slug: 'psalms-proverbs-31',
    name: 'Psalms and Proverbs',
    description: 'A Psalm and a Proverb each day for 31 days',
    days: Array.from({ length: 31 }, (_, i) => ({
      day_no: i + 1,
      book: 'Psalms',
      chapter_from: i + 1,
      chapter_to: i + 1,
      secondary: { book: 'Proverbs', chapter: i + 1 },
    })),
  },
  {
    slug: 'mind-renewal-14',
    name: 'Mind Renewal & Freedom (14 days)',
    description: 'Key chapters on purity, peace, self-control, and walking in the Spirit',
    days: [
      { day_no: 1, book: 'Romans', chapter_from: 6, chapter_to: 6 },
      { day_no: 2, book: 'Romans', chapter_from: 8, chapter_to: 8 },
      { day_no: 3, book: 'Romans', chapter_from: 12, chapter_to: 12 },
      { day_no: 4, book: 'Galatians', chapter_from: 5, chapter_to: 5 },
      { day_no: 5, book: 'Ephesians', chapter_from: 4, chapter_to: 4 },
      { day_no: 6, book: 'Ephesians', chapter_from: 6, chapter_to: 6 },
      { day_no: 7, book: 'Philippians', chapter_from: 4, chapter_to: 4 },
      { day_no: 8, book: 'Colossians', chapter_from: 3, chapter_to: 3 },
      { day_no: 9, book: '1 Thessalonians', chapter_from: 4, chapter_to: 4 },
      { day_no: 10, book: '2 Timothy', chapter_from: 2, chapter_to: 2 },
      { day_no: 11, book: 'James', chapter_from: 1, chapter_to: 1 },
      { day_no: 12, book: '1 Peter', chapter_from: 2, chapter_to: 2 },
      { day_no: 13, book: 'Psalms', chapter_from: 51, chapter_to: 51 },
      { day_no: 14, book: '1 John', chapter_from: 1, chapter_to: 1 },
    ],
  },
  {
    slug: 'romans-16',
    name: 'Romans in 16 days',
    description: 'Walk through Paul’s letter to the Romans, one chapter a day',
    days: Array.from({ length: 16 }, (_, i) => ({
      day_no: i + 1,
      book: 'Romans',
      chapter_from: i + 1,
      chapter_to: i + 1,
    })),
  },
  {
    slug: 'sermon-mount-philippians-7',
    name: 'Sermon on the Mount & Philippians (7 days)',
    description: 'Jesus’ Kingdom teaching (Matthew 5–7) followed by Philippians 1–4',
    days: [
      { day_no: 1, book: 'Matthew', chapter_from: 5, chapter_to: 5 },
      { day_no: 2, book: 'Matthew', chapter_from: 6, chapter_to: 6 },
      { day_no: 3, book: 'Matthew', chapter_from: 7, chapter_to: 7 },
      { day_no: 4, book: 'Philippians', chapter_from: 1, chapter_to: 1 },
      { day_no: 5, book: 'Philippians', chapter_from: 2, chapter_to: 2 },
      { day_no: 6, book: 'Philippians', chapter_from: 3, chapter_to: 3 },
      { day_no: 7, book: 'Philippians', chapter_from: 4, chapter_to: 4 },
    ],
  },
];

const LOCAL_PLAN_KEY = 'imfree_local_plan';

export interface LocalPlanSelection {
  slug: string;
  start_date: string;
}

export function getLocalPlanSelection(): LocalPlanSelection | null {
  try {
    const raw = localStorage.getItem(LOCAL_PLAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.slug && parsed?.start_date) return parsed as LocalPlanSelection;
  } catch {
    return null;
  }
  return null;
}

export function setLocalPlanSelection(sel: LocalPlanSelection | null): void {
  if (!sel) {
    localStorage.removeItem(LOCAL_PLAN_KEY);
  } else {
    localStorage.setItem(LOCAL_PLAN_KEY, JSON.stringify(sel));
  }
}

export function findBuiltInPlanByNameOrSlug(key: string): BuiltInPlan | undefined {
  const lower = key.toLowerCase().trim();
  return BUILT_IN_PLANS.find(
    (p) => p.slug.toLowerCase() === lower || p.name.toLowerCase() === lower,
  );
}
