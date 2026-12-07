import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { daysBetweenLocalDates, getLocalDateString } from '../../lib/dates';
import { logActivity } from '../../lib/activity';
import {
  getBibleId,
  getBibleTranslation,
  setBibleId,
  setBibleTranslation,
} from '../../lib/settings';
import {
  DEFAULT_BIBLES,
  fetchAvailableBibles,
  fetchChapterFromApi,
  type ParsedVerse,
} from '../../lib/bibleApi';
import { BIBLE_BOOKS, getBookMeta } from '../../lib/bibleBooks';
import {
  BUILT_IN_PLANS,
  findBuiltInPlanByNameOrSlug,
  getLocalPlanSelection,
  setLocalPlanSelection,
  type LocalPlanSelection,
} from '../../lib/readingPlans';

interface DbPlanDay {
  day_no: number;
  book: string;
  chapter_from: number;
  chapter_to: number;
}

function formatVerseRange(book: string, chapter: number, nums: number[]): string {
  const sorted = [...nums].sort((a, b) => a - b);
  if (sorted.length === 0) return `${book} ${chapter}`;
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${book} ${chapter}:${ranges.join(', ')}`;
}

export function ReadPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [translation, setTranslation] = useState(getBibleTranslation());
  const [bibleId, setActiveBibleId] = useState(getBibleId());
  const [localPlan, setLocalPlanState] = useState<LocalPlanSelection | null>(() =>
    getLocalPlanSelection(),
  );

  const [manualBook, setManualBook] = useState<string | null>(null);
  const [manualChapter, setManualChapter] = useState<number | null>(null);
  const [selectedVerseNums, setSelectedVerseNums] = useState<number[]>([]);

  // Book & Chapter picker drawer state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTestament, setPickerTestament] = useState<'OT' | 'NT'>('NT');
  const [pickerBook, setPickerBook] = useState<string | null>(null);

  const { data: availableBibles = DEFAULT_BIBLES } = useQuery({
    queryKey: ['api_bibles'],
    queryFn: fetchAvailableBibles,
    staleTime: 1000 * 60 * 60 * 24,
  });

  const { data: userPlan } = useQuery({
    queryKey: ['user_plan'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_plan')
        .select('plan_id, start_date, reading_plans(name)')
        .maybeSingle();
      if (error) throw error;
      return data as {
        plan_id: number;
        start_date: string;
        reading_plans: { name: string } | { name: string }[] | null;
      } | null;
    },
  });

  const { data: dbPlans = [] } = useQuery({
    queryKey: ['reading_plans'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reading_plans')
        .select('id, name, description')
        .order('id');
      if (error) throw error;
      return data ?? [];
    },
  });

  const dbPlanName = useMemo(() => {
    const rp = userPlan?.reading_plans;
    if (!rp) return null;
    return Array.isArray(rp) ? rp[0]?.name ?? null : rp.name;
  }, [userPlan]);

  // Prefer explicit local built-in plan selection if set, else resolve DB user_plan + built-in fallback
  const activeBuiltIn = useMemo(() => {
    if (localPlan) return findBuiltInPlanByNameOrSlug(localPlan.slug);
    if (dbPlanName) return findBuiltInPlanByNameOrSlug(dbPlanName);
    return undefined;
  }, [localPlan, dbPlanName]);

  const effectiveStartDate = localPlan?.start_date ?? userPlan?.start_date ?? today;
  const rawDayNo = Math.max(1, daysBetweenLocalDates(effectiveStartDate, today) + 1);

  const { data: dbPlanDay } = useQuery({
    queryKey: ['plan_day', userPlan?.plan_id, rawDayNo],
    enabled: Boolean(userPlan?.plan_id) && !localPlan,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reading_plan_days')
        .select('day_no, book, chapter_from, chapter_to')
        .eq('plan_id', userPlan!.plan_id)
        .eq('day_no', rawDayNo)
        .maybeSingle();
      if (error) throw error;
      return data as DbPlanDay | null;
    },
  });

  const builtInDay = useMemo(() => {
    if (!activeBuiltIn) return null;
    const clampedIdx = Math.min(rawDayNo, activeBuiltIn.days.length) - 1;
    return activeBuiltIn.days[clampedIdx] ?? null;
  }, [activeBuiltIn, rawDayNo]);

  const planBook = dbPlanDay?.book ?? builtInDay?.book ?? 'John';
  const planChapter = dbPlanDay?.chapter_from ?? builtInDay?.chapter_from ?? 1;
  const totalPlanDays = activeBuiltIn?.days.length ?? (dbPlanName?.includes('21') ? 21 : null);
  const currentPlanDayNo = totalPlanDays ? Math.min(rawDayNo, totalPlanDays) : rawDayNo;
  const activePlanTitle = activeBuiltIn?.name ?? dbPlanName;

  const activeBook = manualBook ?? planBook;
  const activeChapter = manualChapter ?? planChapter;
  const bookMeta = getBookMeta(activeBook);
  const maxChaptersInBook = bookMeta?.chapters ?? 150;

  const isBrowsingAwayFromPlan =
    Boolean(activePlanTitle) &&
    (activeBook !== planBook || activeChapter !== planChapter) &&
    !(
      builtInDay?.secondary &&
      activeBook === builtInDay.secondary.book &&
      activeChapter === builtInDay.secondary.chapter
    );

  useEffect(() => {
    setSelectedVerseNums([]);
  }, [activeBook, activeChapter, bibleId]);

  const cacheKey = `imfree_chapter_${bibleId}_${activeBook}_${activeChapter}`;

  const { data: verses = [], isLoading } = useQuery({
    queryKey: ['bible_chapter', bibleId, translation, activeBook, activeChapter],
    queryFn: async () => {
      try {
        const { data: dbRows, error: dbErr } = await supabase
          .from('bible_verses')
          .select('id, book, chapter, verse, text')
          .eq('translation', translation)
          .eq('book', activeBook)
          .eq('chapter', activeChapter)
          .order('verse');

        if (!dbErr && dbRows && dbRows.length > 0) {
          localStorage.setItem(cacheKey, JSON.stringify(dbRows));
          return dbRows as ParsedVerse[];
        }

        const apiRows = await fetchChapterFromApi(bibleId, activeBook, activeChapter);
        if (apiRows.length > 0) {
          localStorage.setItem(cacheKey, JSON.stringify(apiRows));
        }
        return apiRows;
      } catch (err) {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          return JSON.parse(cached) as ParsedVerse[];
        }
        throw err;
      }
    },
  });

  // Silently pre-cache tomorrow's / next chapter for instant offline reading
  useEffect(() => {
    if (!navigator.onLine || verses.length === 0) return;

    const targets: Array<{ book: string; chapter: number }> = [];
    if (builtInDay?.secondary) {
      targets.push(builtInDay.secondary);
    }
    if (activeBuiltIn && currentPlanDayNo < activeBuiltIn.days.length) {
      const tomorrow = activeBuiltIn.days[currentPlanDayNo];
      if (tomorrow) targets.push({ book: tomorrow.book, chapter: tomorrow.chapter_from });
    } else if (activeChapter < maxChaptersInBook) {
      targets.push({ book: activeBook, chapter: activeChapter + 1 });
    }

    for (const t of targets) {
      const nextKey = `imfree_chapter_${bibleId}_${t.book}_${t.chapter}`;
      if (localStorage.getItem(nextKey)) continue;
      fetchChapterFromApi(bibleId, t.book, t.chapter)
        .then((rows) => {
          if (rows.length > 0) {
            localStorage.setItem(nextKey, JSON.stringify(rows));
          }
        })
        .catch(() => {
          // Silent background pre-cache
        });
    }
  }, [
    verses.length,
    bibleId,
    activeBook,
    activeChapter,
    maxChaptersInBook,
    activeBuiltIn,
    currentPlanDayNo,
    builtInDay,
  ]);

  const { data: readToday = false } = useQuery({
    queryKey: ['read_today', today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activity_log')
        .select('count')
        .eq('day', today)
        .eq('kind', 'read')
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
  });

  const markReadMutation = useMutation({
    mutationFn: () => logActivity('read'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['read_today', today] });
      queryClient.invalidateQueries({ queryKey: ['activity_today', today] });
      queryClient.invalidateQueries({ queryKey: ['streak', today] });
      showToast('Marked as read. Streak & games updated!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not mark as read', 'error');
    },
  });

  const selectedVerses = useMemo(
    () =>
      verses
        .filter((v) => selectedVerseNums.includes(v.verse))
        .sort((a, b) => a.verse - b.verse),
    [verses, selectedVerseNums],
  );

  const selectedReference = useMemo(
    () => formatVerseRange(activeBook, activeChapter, selectedVerseNums),
    [activeBook, activeChapter, selectedVerseNums],
  );

  const addToMemoryMutation = useMutation({
    mutationFn: async () => {
      if (selectedVerses.length === 0) return;
      const combinedText = selectedVerses.map((v) => v.text).join(' ');
      const { error } = await supabase.from('memory_verses').upsert(
        { reference: selectedReference, text: combinedText, box: 0, due_date: today },
        { onConflict: 'user_id,reference' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['memory_due_count', today] });
      queryClient.invalidateQueries({ queryKey: ['memory_verses'] });
      showToast(`Saved ${selectedReference} to memory`, 'success');
      setSelectedVerseNums([]);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add verse', 'error');
    },
  });

  const startBuiltInOrDbPlan = async (slug: string) => {
    const plan = findBuiltInPlanByNameOrSlug(slug);
    if (!plan) return;
    const matchingDb = dbPlans.find((p) => p.name.toLowerCase() === plan.name.toLowerCase());
    if (matchingDb) {
      const { error } = await supabase
        .from('user_plan')
        .upsert({ plan_id: matchingDb.id, start_date: today }, { onConflict: 'user_id' });
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['user_plan'] });
    }
    const nextLocal = { slug: plan.slug, start_date: today };
    setLocalPlanSelection(nextLocal);
    setLocalPlanState(nextLocal);
    setManualBook(null);
    setManualChapter(null);
    showToast(`Started "${plan.name}"`, 'success');
  };

  const handleVersionChange = (nextId: string) => {
    const found = availableBibles.find((b) => b.id === nextId);
    if (!found) return;
    setActiveBibleId(found.id);
    setTranslation(found.abbreviation);
    setBibleId(found.id);
    setBibleTranslation(found.abbreviation);
  };

  const toggleVerseSelection = (verseNum: number) => {
    setSelectedVerseNums((prev) =>
      prev.includes(verseNum) ? prev.filter((n) => n !== verseNum) : [...prev, verseNum],
    );
  };

  const stepChapter = (delta: number) => {
    const nextCh = activeChapter + delta;
    if (nextCh >= 1 && nextCh <= maxChaptersInBook) {
      setManualBook(activeBook);
      setManualChapter(nextCh);
      return;
    }
    if (!bookMeta) return;
    if (delta < 0 && bookMeta.order > 1) {
      const prevBook = BIBLE_BOOKS.find((b) => b.order === bookMeta.order - 1);
      if (prevBook) {
        setManualBook(prevBook.name);
        setManualChapter(prevBook.chapters);
      }
    } else if (delta > 0 && bookMeta.order < 66) {
      const nextBook = BIBLE_BOOKS.find((b) => b.order === bookMeta.order + 1);
      if (nextBook) {
        setManualBook(nextBook.name);
        setManualChapter(1);
      }
    }
  };

  return (
    <Layout title="Read" showBack>
      <div className="space-y-4">
        {!activePlanTitle ? (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5">
            <p className="text-sm font-semibold">Start a structured reading plan</p>
            <div className="grid gap-2">
              {BUILT_IN_PLANS.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => startBuiltInOrDbPlan(p.slug)}
                  className="text-left px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white dark:bg-stone-900 border border-amber-300/80 dark:border-amber-700 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors"
                >
                  <div className="text-xs font-semibold">{p.name}</div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    {p.description}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-stone-700 dark:text-stone-200 truncate">
                {activePlanTitle}
              </span>
              <span className="text-stone-500 dark:text-stone-400 shrink-0">
                Day {currentPlanDayNo}
                {totalPlanDays ? ` of ${totalPlanDays}` : ''}
              </span>
            </div>
            {totalPlanDays && (
              <div className="w-full h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                <div
                  className="h-full bg-amber-600 dark:bg-amber-400 rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((currentPlanDayNo / totalPlanDays) * 100))}%`,
                  }}
                />
              </div>
            )}

            {builtInDay?.secondary && (
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setManualBook(builtInDay.book);
                    setManualChapter(builtInDay.chapter_from);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                    activeBook === builtInDay.book && activeChapter === builtInDay.chapter_from
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  {builtInDay.book} {builtInDay.chapter_from}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualBook(builtInDay.secondary!.book);
                    setManualChapter(builtInDay.secondary!.chapter);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                    activeBook === builtInDay.secondary.book &&
                    activeChapter === builtInDay.secondary.chapter
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  {builtInDay.secondary.book} {builtInDay.secondary.chapter}
                </button>
              </div>
            )}

            {isBrowsingAwayFromPlan && (
              <button
                type="button"
                onClick={() => {
                  setManualBook(null);
                  setManualChapter(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 pt-0.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  Return to today&apos;s plan ({planBook} {planChapter})
                </span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setPickerTestament(bookMeta?.testament ?? 'NT');
              setPickerBook(null);
              setPickerOpen((o) => !o);
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -ml-1 rounded-xl hover:bg-stone-200/60 dark:hover:bg-stone-800/60 text-left"
            aria-expanded={pickerOpen}
          >
            <h2 className="text-xl font-semibold tracking-tight">
              {activeBook} {activeChapter}
            </h2>
            <ChevronDown className="w-4 h-4 text-stone-500" />
          </button>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Bible version"
              value={bibleId}
              onChange={(e) => handleVersionChange(e.target.value)}
              className="min-h-[44px] max-w-[104px] px-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-xs font-semibold"
            >
              {availableBibles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.abbreviation}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bookMeta?.order === 1 && activeChapter <= 1}
              onClick={() => stepChapter(-1)}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-center disabled:opacity-40"
              aria-label="Previous chapter"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={bookMeta?.order === 66 && activeChapter >= maxChaptersInBook}
              onClick={() => stepChapter(1)}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-center disabled:opacity-40"
              aria-label="Next chapter"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {pickerOpen && (
          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              {pickerBook ? (
                <button
                  type="button"
                  onClick={() => setPickerBook(null)}
                  className="text-xs font-semibold text-amber-700 dark:text-amber-400 min-h-[36px] inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>All books ({pickerBook})</span>
                </button>
              ) : (
                <div className="inline-flex rounded-xl bg-stone-100 dark:bg-stone-800 p-1">
                  {(['NT', 'OT'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPickerTestament(t)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                        pickerTestament === t
                          ? 'bg-white dark:bg-stone-900 shadow-xs'
                          : 'text-stone-500'
                      }`}
                    >
                      {t === 'NT' ? 'New Testament' : 'Old Testament'}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700"
                aria-label="Close book picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pickerBook ? (
              <div className="grid grid-cols-6 gap-1.5 max-h-60 overflow-y-auto">
                {Array.from(
                  { length: getBookMeta(pickerBook)?.chapters ?? 1 },
                  (_, idx) => idx + 1,
                ).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setManualBook(pickerBook);
                      setManualChapter(ch);
                      setPickerOpen(false);
                    }}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
                      pickerBook === activeBook && ch === activeChapter
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                {BIBLE_BOOKS.filter((b) => b.testament === pickerTestament).map((b) => (
                  <button
                    key={b.name}
                    type="button"
                    onClick={() => {
                      if (b.chapters === 1) {
                        setManualBook(b.name);
                        setManualChapter(1);
                        setPickerOpen(false);
                      } else {
                        setPickerBook(b.name);
                      }
                    }}
                    className={`px-3 py-2 min-h-[40px] rounded-xl text-left text-xs font-medium border ${
                      b.name === activeBook
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                        : 'border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-xs">
          {isLoading ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Loading passage...</p>
          ) : verses.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              No verses found for {activeBook} {activeChapter} ({translation}).
            </p>
          ) : (
            <div className="space-y-1">
              <p className="text-[11px] text-stone-400 dark:text-stone-500 mb-2">
                Tap one or more verses to add them to Memory
              </p>
              <div className="font-scripture text-lg leading-relaxed space-y-2">
                {verses.map((v) => {
                  const isSelected = selectedVerseNums.includes(v.verse);
                  return (
                    <p
                      key={v.id}
                      onClick={() => toggleVerseSelection(v.verse)}
                      className={`cursor-pointer rounded-lg px-2 py-1 -mx-2 transition-colors ${
                        isSelected
                          ? 'bg-amber-100/90 dark:bg-amber-950/70'
                          : 'hover:bg-stone-100 dark:hover:bg-stone-800/50'
                      }`}
                    >
                      <sup className="text-xs font-sans font-semibold text-amber-700 dark:text-amber-400 mr-1.5 select-none">
                        {v.verse}
                      </sup>
                      {v.text}
                    </p>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {selectedVerses.length > 0 && (
          <div className="sticky bottom-20 z-20 flex items-center justify-between gap-2 rounded-2xl bg-amber-50/95 dark:bg-amber-950/95 backdrop-blur border border-amber-300 dark:border-amber-700 p-3 shadow-md">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-950 dark:text-amber-100 truncate">
                {selectedReference}
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-300">
                {selectedVerses.length} verse{selectedVerses.length === 1 ? '' : 's'} selected
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedVerseNums([])}
                className="px-2.5 py-2 min-h-[40px] rounded-xl text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-200/50"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => addToMemoryMutation.mutate()}
                disabled={addToMemoryMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-semibold"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Add to memory</span>
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => markReadMutation.mutate()}
          disabled={markReadMutation.isPending}
          className={`w-full min-h-[48px] rounded-2xl font-medium text-sm flex items-center justify-center gap-2 transition-colors ${
            readToday
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 hover:opacity-90'
          }`}
        >
          <CheckCircle2 className="w-5 h-5" />
          <span>{readToday ? 'Read today (tap to log again)' : 'Mark as read'}</span>
        </button>
      </div>
    </Layout>
  );
}
