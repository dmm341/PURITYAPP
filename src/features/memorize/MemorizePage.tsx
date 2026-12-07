import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Plus, RotateCcw, Trash2 } from 'lucide-react';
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

const BOX_INTERVALS_DAYS = [1, 2, 4, 7, 14];

export function MemorizePage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [revealed, setRevealed] = useState(false);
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
  const current = dueVerses[0] ?? null;

  const reviewMutation = useMutation({
    mutationFn: async ({ verse, knewIt }: { verse: MemoryVerse; knewIt: boolean }) => {
      const nextBox = knewIt ? Math.min(verse.box + 1, 4) : 0;
      const days = knewIt ? BOX_INTERVALS_DAYS[nextBox] : 1;
      const nextDue = addDaysToLocalDate(today, days);

      const { error } = await supabase
        .from('memory_verses')
        .update({ box: nextBox, due_date: nextDue })
        .eq('id', verse.id);
      if (error) throw error;

      await logActivity('memorize');
    },
    onSuccess: () => {
      setRevealed(false);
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
              <span>{dueVerses.length} due today</span>
              <span>Box {current.box} / 4</span>
            </div>

            <div className="text-center py-4 space-y-4">
              <h2 className="text-xl font-semibold tracking-tight">{current.reference}</h2>

              {revealed ? (
                <p className="font-scripture text-lg leading-relaxed text-stone-800 dark:text-stone-200">
                  {current.text}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-stone-100 dark:bg-stone-800 text-sm font-medium hover:bg-stone-200 dark:hover:bg-stone-700"
                >
                  <Eye className="w-4 h-4" />
                  <span>Tap to reveal</span>
                </button>
              )}
            </div>

            {revealed && (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ verse: current, knewIt: false })}
                  className="min-h-[48px] rounded-xl border border-stone-300 dark:border-stone-700 font-medium text-sm flex items-center justify-center gap-2 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Again</span>
                </button>
                <button
                  type="button"
                  disabled={reviewMutation.isPending}
                  onClick={() => reviewMutation.mutate({ verse: current, knewIt: true })}
                  className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-medium text-sm flex items-center justify-center gap-2 hover:bg-emerald-700"
                >
                  <Check className="w-4 h-4" />
                  <span>I knew it</span>
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 text-center space-y-2">
            <h2 className="text-lg font-semibold">All caught up for today</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {verses.length === 0
                ? 'Add a verse below or tap any verse while reading.'
                : 'Your reviewed verses will return on their next scheduled day.'}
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
                placeholder="Reference (e.g. John 3:16)"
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
                <div className="min-w-0">
                  <div className="font-medium text-sm">{v.reference}</div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 line-clamp-2">
                    {v.text}
                  </p>
                  <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-1">
                    Box {v.box} • Due {v.due_date}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(v.id)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-stone-400 hover:text-red-600"
                  aria-label={`Remove ${v.reference}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Layout>
  );
}
