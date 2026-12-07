import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkPlus, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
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

interface PlanDay {
  day_no: number;
  book: string;
  chapter_from: number;
  chapter_to: number;
}

export function ReadPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [translation, setTranslation] = useState(getBibleTranslation());
  const [bibleId, setActiveBibleId] = useState(getBibleId());
  const [manualBook, setManualBook] = useState<string | null>(null);
  const [manualChapter, setManualChapter] = useState<number | null>(null);
  const [selectedVerse, setSelectedVerse] = useState<ParsedVerse | null>(null);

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
      return data;
    },
  });

  const { data: plans = [] } = useQuery({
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

  const dayNo = userPlan?.start_date
    ? Math.max(1, daysBetweenLocalDates(userPlan.start_date, today) + 1)
    : 1;

  const { data: planDay } = useQuery({
    queryKey: ['plan_day', userPlan?.plan_id, dayNo],
    enabled: Boolean(userPlan?.plan_id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('reading_plan_days')
        .select('day_no, book, chapter_from, chapter_to')
        .eq('plan_id', userPlan!.plan_id)
        .eq('day_no', dayNo)
        .maybeSingle();
      if (error) throw error;
      return data as PlanDay | null;
    },
  });

  const activeBook = manualBook ?? planDay?.book ?? 'John';
  const activeChapter = manualChapter ?? planDay?.chapter_from ?? 1;

  useEffect(() => {
    setSelectedVerse(null);
  }, [activeBook, activeChapter]);

  const cacheKey = `imfree_chapter_${bibleId}_${activeBook}_${activeChapter}`;

  const { data: verses = [], isLoading } = useQuery({
    queryKey: ['bible_chapter', bibleId, translation, activeBook, activeChapter],
    queryFn: async () => {
      try {
        // 1. Check local Supabase bible_verses table first (if populated)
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

        // 2. Fetch from API.Bible proxy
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

  const addToMemoryMutation = useMutation({
    mutationFn: async (v: ParsedVerse) => {
      const reference = `${v.book} ${v.chapter}:${v.verse}`;
      const { error } = await supabase.from('memory_verses').upsert(
        { reference, text: v.text, box: 0, due_date: today },
        { onConflict: 'user_id,reference' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['memory_due_count', today] });
      queryClient.invalidateQueries({ queryKey: ['memory_verses'] });
      showToast('Added to memory verses', 'success');
      setSelectedVerse(null);
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add verse', 'error');
    },
  });

  const selectPlanMutation = useMutation({
    mutationFn: async (planId: number) => {
      const { error } = await supabase.from('user_plan').upsert(
        { plan_id: planId, start_date: today },
        { onConflict: 'user_id' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      setManualBook(null);
      setManualChapter(null);
      queryClient.invalidateQueries({ queryKey: ['user_plan'] });
      showToast('Reading plan started!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not set plan', 'error');
    },
  });

  const handleVersionChange = (nextId: string) => {
    const found = availableBibles.find((b) => b.id === nextId);
    if (!found) return;
    setActiveBibleId(found.id);
    setTranslation(found.abbreviation);
    setBibleId(found.id);
    setBibleTranslation(found.abbreviation);
  };

  return (
    <Layout title="Read" showBack>
      <div className="space-y-5">
        {!userPlan && plans.length > 0 && (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-4 space-y-2">
            <p className="text-sm font-medium">Choose a reading plan</p>
            <div className="flex flex-wrap gap-2">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPlanMutation.mutate(p.id)}
                  className="px-3 py-2 min-h-[44px] rounded-xl bg-white dark:bg-stone-900 border border-amber-300 dark:border-amber-700 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900/50"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400 font-medium">
              {planDay ? `Day ${planDay.day_no}` : 'Scripture'}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight">
              {activeBook} {activeChapter}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Bible version"
              value={bibleId}
              onChange={(e) => handleVersionChange(e.target.value)}
              className="min-h-[44px] max-w-[110px] px-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-xs font-semibold"
            >
              {availableBibles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.abbreviation}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={activeChapter <= 1}
              onClick={() => {
                setManualBook(activeBook);
                setManualChapter(Math.max(1, activeChapter - 1));
              }}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-center disabled:opacity-40"
              aria-label="Previous chapter"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setManualBook(activeBook);
                setManualChapter(activeChapter + 1);
              }}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-center"
              aria-label="Next chapter"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-xs">
          {isLoading ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Loading passage...</p>
          ) : verses.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              No verses found for {activeBook} {activeChapter} ({translation}).
            </p>
          ) : (
            <div className="font-scripture text-lg leading-relaxed space-y-2">
              {verses.map((v) => {
                const isSelected = selectedVerse?.id === v.id;
                return (
                  <p
                    key={v.id}
                    onClick={() => setSelectedVerse(isSelected ? null : v)}
                    className={`cursor-pointer rounded-lg px-2 py-1 -mx-2 transition-colors ${
                      isSelected
                        ? 'bg-amber-100/80 dark:bg-amber-950/60'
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
          )}
        </div>

        {selectedVerse && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3.5">
            <span className="text-sm font-medium">
              {selectedVerse.book} {selectedVerse.chapter}:{selectedVerse.verse}
            </span>
            <button
              type="button"
              onClick={() => addToMemoryMutation.mutate(selectedVerse)}
              disabled={addToMemoryMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-medium"
            >
              <BookmarkPlus className="w-4 h-4" />
              <span>Add to memory</span>
            </button>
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
