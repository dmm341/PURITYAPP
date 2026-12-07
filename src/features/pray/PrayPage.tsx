import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Save, Trash2 } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { getLocalDateString } from '../../lib/dates';
import { logActivity } from '../../lib/activity';

interface Prayer {
  id: number;
  text: string;
  answered: boolean;
  created_at: string;
}

export function PrayPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [newPrayer, setNewPrayer] = useState('');
  const [journalBody, setJournalBody] = useState('');

  const { data: prayers = [], isLoading } = useQuery({
    queryKey: ['prayers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('prayers')
        .select('id, text, answered, created_at')
        .order('answered', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Prayer[];
    },
  });

  const { data: journalRow } = useQuery({
    queryKey: ['journal_today', today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('journal_entries')
        .select('body')
        .eq('entry_date', today)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (journalRow?.body !== undefined) {
      setJournalBody(journalRow.body);
    }
  }, [journalRow]);

  const addPrayerMutation = useMutation({
    mutationFn: async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newPrayer.trim()) return;
      const { error } = await supabase.from('prayers').insert({ text: newPrayer.trim() });
      if (error) throw error;
      await logActivity('pray');
    },
    onSuccess: () => {
      setNewPrayer('');
      queryClient.invalidateQueries({ queryKey: ['prayers'] });
      queryClient.invalidateQueries({ queryKey: ['prayers_active_count'] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add prayer', 'error');
    },
  });

  const togglePrayerMutation = useMutation({
    mutationFn: async (p: Prayer) => {
      const { error } = await supabase
        .from('prayers')
        .update({ answered: !p.answered })
        .eq('id', p.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prayers'] });
      queryClient.invalidateQueries({ queryKey: ['prayers_active_count'] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not update prayer', 'error');
    },
  });

  const deletePrayerMutation = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('prayers').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prayers'] });
      queryClient.invalidateQueries({ queryKey: ['prayers_active_count'] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not delete prayer', 'error');
    },
  });

  const saveJournalMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from('journal_entries')
        .upsert(
          { entry_date: today, body: journalBody },
          { onConflict: 'user_id,entry_date' },
        );
      if (error) throw error;
      await logActivity('pray');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['journal_today', today] });
      showToast('Journal saved', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not save journal', 'error');
    },
  });

  return (
    <Layout title="Pray" showBack>
      <div className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Prayer list
          </h2>

          <form onSubmit={(e) => addPrayerMutation.mutate(e)} className="flex gap-2">
            <input
              type="text"
              placeholder="Add a prayer request..."
              value={newPrayer}
              onChange={(e) => setNewPrayer(e.target.value)}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm"
            />
            <button
              type="submit"
              disabled={addPrayerMutation.isPending}
              className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 flex items-center justify-center"
              aria-label="Add prayer"
            >
              <Plus className="w-5 h-5" />
            </button>
          </form>

          {isLoading ? (
            <p className="text-sm text-stone-500">Loading prayers...</p>
          ) : prayers.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Your prayer list is empty.
            </p>
          ) : (
            <div className="space-y-2">
              {prayers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-3.5"
                >
                  <button
                    type="button"
                    onClick={() => togglePrayerMutation.mutate(p)}
                    className={`min-w-[36px] min-h-[36px] rounded-xl border flex items-center justify-center shrink-0 ${
                      p.answered
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-stone-300 dark:border-stone-700'
                    }`}
                    aria-label={p.answered ? 'Mark unanswered' : 'Mark answered'}
                  >
                    {p.answered && <Check className="w-4 h-4" />}
                  </button>
                  <span
                    className={`flex-1 text-sm ${
                      p.answered ? 'line-through text-stone-400 dark:text-stone-500' : ''
                    }`}
                  >
                    {p.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => deletePrayerMutation.mutate(p.id)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-stone-400 hover:text-red-600"
                    aria-label="Remove prayer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Daily journal
            </h2>
            <p className="text-sm font-medium mt-1">What did God show me today?</p>
          </div>

          <textarea
            rows={5}
            value={journalBody}
            onChange={(e) => setJournalBody(e.target.value)}
            placeholder="Write a brief reflection..."
            className="w-full p-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm leading-relaxed"
          />

          <button
            type="button"
            onClick={() => saveJournalMutation.mutate()}
            disabled={saveJournalMutation.isPending}
            className="w-full min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>{saveJournalMutation.isPending ? 'Saving...' : 'Save note'}</span>
          </button>
        </section>
      </div>
    </Layout>
  );
}
