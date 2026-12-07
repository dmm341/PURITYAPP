const CAP_KEY = 'imfree_daily_game_cap';
const TRANSLATION_KEY = 'imfree_bible_translation';
const BIBLE_ID_KEY = 'imfree_bible_id';

export function getDailyGameCap(): number {
  const raw = Number(localStorage.getItem(CAP_KEY));
  if (Number.isInteger(raw) && raw >= 1 && raw <= 10) return raw;
  return 3;
}

export function setDailyGameCap(cap: number): void {
  localStorage.setItem(CAP_KEY, String(Math.min(10, Math.max(1, Math.round(cap)))));
}

export function getBibleTranslation(): string {
  return localStorage.getItem(TRANSLATION_KEY) || 'KJV';
}

export function setBibleTranslation(translation: string): void {
  localStorage.setItem(TRANSLATION_KEY, translation);
}

export function getBibleId(): string {
  return localStorage.getItem(BIBLE_ID_KEY) || 'de4e12af7f28f599-02';
}

export function setBibleId(id: string): void {
  localStorage.setItem(BIBLE_ID_KEY, id);
}
