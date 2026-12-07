import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { getLocalDateString } from '../../lib/dates';
import { applyTheme, getStoredTheme, type ThemeMode } from '../../lib/theme';
import {
  getBibleId,
  getDailyGameCap,
  setBibleId,
  setBibleTranslation,
  setDailyGameCap,
} from '../../lib/settings';
import { DEFAULT_BIBLES, fetchAvailableBibles } from '../../lib/bibleApi';
import {
  BUILT_IN_PLANS,
  findBuiltInPlanByNameOrSlug,
  getLocalPlanSelection,
  setLocalPlanSelection,
} from '../../lib/readingPlans';

export function SettingsPage() {
  const { user, signOut } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const today = getLocalDateString();

  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme());
  const [gameCap, setGameCapState] = useState<number>(getDailyGameCap());
  const [bibleId, setBibleIdState] = useState<string>(getBibleId());
  const [localPlanSlug, setLocalPlanSlug] = useState<string>(
    () => getLocalPlanSelection()?.slug ?? '',
  );

  const { data: availableBibles = DEFAULT_BIBLES } = useQuery({
    queryKey: ['api_bibles'],
    queryFn: fetchAvailableBibles,
    staleTime: 1000 * 60 * 60 * 24,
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

  const activePlanKey = useMemo(() => {
    if (localPlanSlug) return localPlanSlug;
    const rp = userPlan?.reading_plans;
    const dbName = Array.isArray(rp) ? rp[0]?.name : rp?.name;
    if (dbName) {
      const match = findBuiltInPlanByNameOrSlug(dbName);
      if (match) return match.slug;
      return `db:${userPlan?.plan_id}`;
    }
    return '';
  }, [localPlanSlug, userPlan]);

  const planOptions = useMemo(() => {
    const builtInNames = new Set(BUILT_IN_PLANS.map((p) => p.name.toLowerCase()));
    const extraDb = dbPlans
      .filter((p) => !builtInNames.has(p.name.toLowerCase()))
      .map((p) => ({
        key: `db:${p.id}`,
        name: p.name,
        description: p.description ?? '',
        dbId: p.id,
      }));
    return [
      ...BUILT_IN_PLANS.map((p) => ({
        key: p.slug,
        name: p.name,
        description: p.description,
        dbId: dbPlans.find((d) => d.name.toLowerCase() === p.name.toLowerCase())?.id,
      })),
      ...extraDb,
    ];
  }, [dbPlans]);

  const updatePlanMutation = useMutation({
    mutationFn: async (selectedKey: string) => {
      const opt = planOptions.find((o) => o.key === selectedKey);
      if (!opt) return;

      if (opt.dbId) {
        const { error } = await supabase
          .from('user_plan')
          .upsert({ plan_id: opt.dbId, start_date: today }, { onConflict: 'user_id' });
        if (error) throw error;
      }

      if (!selectedKey.startsWith('db:')) {
        setLocalPlanSelection({ slug: selectedKey, start_date: today });
        setLocalPlanSlug(selectedKey);
      } else {
        setLocalPlanSelection(null);
        setLocalPlanSlug('');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user_plan'] });
      showToast('Reading plan updated (starts Day 1 today)', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not update plan', 'error');
    },
  });

  const handleThemeChange = (next: ThemeMode) => {
    setTheme(next);
    applyTheme(next);
  };

  const handleCapChange = (next: number) => {
    setGameCapState(next);
    setDailyGameCap(next);
    showToast(`Daily game cap set to ${next}`, 'success');
  };

  const handleTranslationChange = (nextId: string) => {
    const found = availableBibles.find((b) => b.id === nextId);
    if (!found) return;
    setBibleIdState(found.id);
    setBibleId(found.id);
    setBibleTranslation(found.abbreviation);
    queryClient.invalidateQueries({ queryKey: ['bible_chapter'] });
    showToast(`Bible version set to ${found.abbreviation}`, 'success');
  };

  return (
    <Layout title="Settings" showBack>
      <div className="space-y-6">
        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
          <h2 className="text-sm font-semibold">Theme</h2>
          <div className="grid grid-cols-3 gap-2">
            {(['system', 'light', 'dark'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleThemeChange(mode)}
                className={`min-h-[44px] rounded-xl border text-sm font-medium capitalize ${
                  theme === mode
                    ? 'bg-stone-900 text-stone-50 border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100'
                    : 'border-stone-200 dark:border-stone-700'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
          <h2 className="text-sm font-semibold">Reading plan</h2>
          <select
            value={activePlanKey}
            onChange={(e) => {
              if (e.target.value) updatePlanMutation.mutate(e.target.value);
            }}
            className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
          >
            <option value="">Select a reading plan...</option>
            {planOptions.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="pt-2">
            <label htmlFor="translation" className="block text-xs font-medium text-stone-500 mb-1.5">
              Bible translation
            </label>
            <select
              id="translation"
              value={bibleId}
              onChange={(e) => handleTranslationChange(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
            >
              {availableBibles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.abbreviation} — {b.name}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Daily game cap</h2>
            <span className="text-sm font-semibold">{gameCap} rounds</span>
          </div>
          <input
            type="range"
            min={1}
            max={5}
            value={gameCap}
            onChange={(e) => handleCapChange(Number(e.target.value))}
            className="w-full accent-amber-600"
          />
        </section>

        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            Signed in as{' '}
            <span className="font-medium text-stone-800 dark:text-stone-200">{user?.email}</span>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="w-full min-h-[44px] rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </section>
      </div>
    </Layout>
  );
}
