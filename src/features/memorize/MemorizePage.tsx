import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { addDaysToLocalDate, getLocalDateString } from '../../lib/dates';
import { logActivity } from '../../lib/activity';

interface MemoryVerse {
  id: number;
  reference: string;
  text: string;
  box: number;
  due_date: string;
}

type RecallMode = 'hidden' | 'first_letters' | 'revealed';

const BOX_INTERVALS_DAYS = [1, 2, 4, 7, 14];
const DISTRACTOR_POOL = 'ETAOINSHRDLCUMWFGYPBVKJ'.split('');

function maskWordFirstLetter(word: string): string {
  const idx = word.search(/[a-zA-Z0-9]/);
  if (idx === -1) return word;
  let out = '';
  for (let i = 0; i < word.length; i++) {
    if (i <= idx) {
      out += word[i];
    } else if (/[a-zA-Z0-9]/.test(word[i])) {
      out += '·';
    } else {
      out += word[i];
    }
  }
  return out;
}

function getFirstAlnumUpper(word: string): string {
  const m = word.match(/[a-zA-Z0-9]/);
  return m ? m[0].toUpperCase() : '';
}

export function MemorizePage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [mode, setMode] = useState<RecallMode>('hidden');
  const [unlockedWords, setUnlockedWords] = useState(0);
  const [practiceVerse, setPracticeVerse] = useState<MemoryVerse | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newRef, setNewRef] = useState('');
  const [newText, setNewText] = useState('');

  const { data: verses = [], isLoading } = useQuery({
    queryKey: ['memory_verses'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('memory_verses')
        .select('id, reference, text, box, due_date')
        .order('due_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as MemoryVerse[];
    },
  });

  const dueVerses = verses.filter((v) => v.due_date <= today);
  const current = dueVerses[0] ?? practiceVerse;
  const isPracticeOnly = dueVerses.length === 0 && Boolean(practiceVerse);

  const words = useMemo(
    () => (current ? current.text.split(/\s+/).filter(Boolean) : []),
    [current],
  );

  useEffect(() => {
    setMode('hidden');
    setUnlockedWords(0);
  }, [current?.id]);

  const expectedLetter = useMemo(() => {
    if (!current || unlockedWords >= words.length) return '';
    return getFirstAlnumUpper(words[unlockedWords]);
  }, [current, unlockedWords, words]);

  const letterChoices = useMemo(() => {
    if (!expectedLetter) return [];
    const set = new Set<string>([expectedLetter]);
    let seed = unlockedWords * 7 + current!.id;
    while (set.size < 4) {
      const pick = DISTRACTOR_POOL[seed % DISTRACTOR_POOL.length];
      set.add(pick);
      seed += 5;
    }
    return Array.from(set).sort();
  }, [expectedLetter, unlockedWords, current]);

  const handleLetterAttempt = (letter: string) => {
    if (!expectedLetter || mode !== 'first_letters') return;
    if (letter.toUpperCase() === expectedLetter) {
      const next = unlockedWords + 1;
      setUnlockedWords(next);
      if (next >= words.length) {
        setMode('revealed');
      }
    }
  };

  useEffect(() => {
    if (mode !== 'first_letters') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[a-zA-Z0-9]$/.test(e.key)) {
        e.preventDefault();
        handleLetterAttempt(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ verse, knewIt }: { verse: MemoryVerse; knewIt: boolean }) => {
      if (!isPracticeOnly) {
        const nextBox = knewIt ? Math.min(verse.box + 1, 4) : 0;
        const days = knewIt ? BOX_INTERVALS_DAYS[nextBox] : 1;
        const nextDue = addDaysToLocalDate(today, days);

        const { error } = await supabase
          .from('memory_verses')
          .update({ box: nextBox, due_date: nextDue })
          .eq('id', verse.id);
        if (error) throw error;
      }

      await logActivity('memorize');
    },
    onSuccess: () => {
      setMode('hidden');
      setUnlockedWords(0);
      setPracticeVerse(null);
      queryClient.invalidateQueries({ queryKey: ['memory_verses'] });
      queryClient.invalidateQueries({ queryKey: ['memory_due_count', today] });
      queryClient.invalidateQueries({ queryKey: ['activity_today', today] });
      queryClient.invalidateQueries({ queryKey: ['streak', today] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not save review', 'error');
    },
  });

  const addMutation = useMutation({
    mutationFn: async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newRef.trim() || !newText.trim()) return;
      const { error } = await supabase.from('memory_verses').upsert(
        { reference: newRef.trim(), text: newText.trim(), box: 0, due_date: today },
        { onConflict: 'user_id,reference' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      setNewRef('');
      setNewText('');
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ['memory_verses'] });
      queryClient.invalidateQueries({ queryKey: ['memory_due_count', today] });
      showToast('Memory verse added', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add verse', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('memory_verses').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['memory_verses'] });
      queryClient.invalidateQueries({ queryKey: ['memory_due_count', today] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not remove verse', 'error');
    },
  });

  return (
    <Layout title="Memorize" showBack>
      <div className="space-y-6">
        {isLoading ? (
          <p className="text-sm text-stone-500">Loading memory verses...</p>
        ) : current ? (
          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
              <span>
                {isPracticeOnly ? 'Extra practice' : `${dueVerses.length} due today`}
              </span>
              <span>Box {current.box} / 4</span>
            </div>

            <div className="text-center py-2 space-y-4">
              <h2 className="text-xl font-semibold tracking-tight">{current.reference}</h2>

              {mode === 'hidden' && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockedWords(0);
                      setMode('first_letters');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-3 min-h-[44px] rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200 text-sm font-medium hover:bg-amber-200/80"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>First-letter recall</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('revealed')}
                    className="inline-flex items-center gap-2 px-4 py-3 min-h-[44px] rounded-xl bg-stone-100 dark:bg-stone-800 text-sm font-medium hover:bg-stone-200 dark:hover:bg-stone-700"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Reveal full text</span>
                  </button>
                </div>
              )}

              {mode === 'first_letters' && (
                <div className="space-y-4 text-left">
                  <p className="font-scripture text-lg leading-relaxed text-stone-800 dark:text-stone-200">
                    {words.map((w, idx) => {
                      if (idx < unlockedWords) {
                        return (
                          <span key={idx} className="text-emerald-800 dark:text-emerald-300">
                            {w}{' '}
                          </span>
                        );
                      }
                      if (idx === unlockedWords) {
                        return (
                          <span
                            key={idx}
                            className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 font-mono text-base mr-1"
                          >
                            {maskWordFirstLetter(w)}
                          </span>
                        );
                      }
                      return (
                        <span
                          key={idx}
                          className="text-stone-400 dark:text-stone-500 font-mono text-base"
                        >
                          {maskWordFirstLetter(w)}{' '}
                        </span>
                      );
                    })}
                  </p>

                  <div className="space-y-2 pt-1">
                    <p className="text-xs text-center text-stone-500 dark:text-stone-400">
                      Tap (or type) the first letter of word {unlockedWords + 1} of {words.length}
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {letterChoices.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => handleLetterAttempt(ch)}
                          className="min-h-[48px] rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-base font-bold hover:bg-amber-50 dark:hover:bg-amber-950/50"
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setMode('revealed')}
                      className="text-xs font-medium text-stone-500 hover:text-stone-900 dark:hover:text-stone-200 min-h-[36px] px-3"
                    >
                      Show full verse
                    </button>
                  </div>
                </div>
              )}

              {mode === 'revealed' && (
                <p className="font-scripture text-lg leading-relaxed text-stone-800 dark:text-stone-200">
                  {current.text}
                </p>
              )}
            </div>

            {mode === 'revealed' && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ verse: current, knewIt: false })}
                  className="min-h-[48px] rounded-xl border border-stone-300 dark:border-stone-700 font-medium text-sm flex items-center justify-center gap-2 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{isPracticeOnly ? 'Done practicing' : 'Again'}</span>
                </button>
                <button
                  type="button"
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ verse: current, knewIt: true })}
                  className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-medium text-sm flex items-center justify-center gap-2 hover:bg-emerald-700"
                >
                  <Check className="w-4 h-4" />
                  <span>{isPracticeOnly ? 'Got it!' : 'I knew it'}</span>
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 text-center space-y-2">
            <h2 className="text-lg font-semibold">All caught up for today</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {verses.length === 0
                ? 'Add a verse below or tap verses while reading.'
                : 'Your reviewed verses will return on their next scheduled day, or tap Practice on any verse below.'}
            </p>
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Your verses ({verses.length})
            </h3>
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-medium bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900"
            >
              <Plus className="w-4 h-4" />
              <span>Add verse</span>
            </button>
          </div>

          {showAdd && (
            <form
              onSubmit={(e) => addMutation.mutate(e)}
              className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Reference (e.g. Proverbs 3:5-6)"
                value={newRef}
                onChange={(e) => setNewRef(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
              />
              <textarea
                required
                rows={3}
                placeholder="Verse text..."
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                className="w-full p-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
              />
              <button
                type="submit"
                disabled={addMutation.isPending}
                className="w-full min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
              >
                Save verse
              </button>
            </form>
          )}

          <div className="space-y-2">
            {verses.map((v) => (
              <div
                key={v.id}
                className="flex items-start justify-between gap-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-sm">{v.reference}</div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 line-clamp-2">
                    {v.text}
                  </p>
                  <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-1">
                    Box {v.box} • Due {v.due_date}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {dueVerses.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPracticeVerse(v);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-stone-100 dark:bg-stone-800 text-xs font-medium hover:bg-stone-200 dark:hover:bg-stone-700"
                    >
                      Practice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(v.id)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-stone-400 hover:text-red-600"
                    aria-label={`Remove ${v.reference}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Layout>
  );
}
