import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  Brain,
  Flame,
  Gamepad2,
  HeartHandshake,
  LogOut,
  PlayCircle,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { formatReadableDate, getGreeting, getLocalDateString } from '../../lib/dates';
import { getVerseOfTheDay } from '../../lib/fallbackVerses';
import { getDailyGameCap } from '../../lib/settings';

export function HomePage() {
  const { signOut } = useAuth();
  const { showToast } = useToast();
  const today = getLocalDateString();
  const votd = getVerseOfTheDay(today);
  const gameCap = getDailyGameCap();

  const { data: streak = 0 } = useQuery({
    queryKey: ['streak', today],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_streak');
      if (error) throw error;
      return (data as number) ?? 0;
    },
  });

  const { data: todayActivity = [] } = useQuery({
    queryKey: ['activity_today', today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activity_log')
        .select('kind, count')
        .eq('day', today);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: dueCount = 0 } = useQuery({
    queryKey: ['memory_due_count', today],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('memory_verses')
        .select('id', { count: 'exact', head: true })
        .lte('due_date', today);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const { data: prayerCount = 0 } = useQuery({
    queryKey: ['prayers_active_count'],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('prayers')
        .select('id', { count: 'exact', head: true })
        .eq('answered', false);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const readDone = todayActivity.some((a) => a.kind === 'read');
  const memorizeDone = todayActivity.some((a) => a.kind === 'memorize');
  const gamesPlayed = todayActivity.find((a) => a.kind === 'game')?.count ?? 0;
  const gamesUnlocked = readDone || memorizeDone;
  const gamesRemaining = Math.max(0, gameCap - gamesPlayed);

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign out failed', 'error');
    }
  };

  return (
    <Layout title="I'm free">
      <div className="space-y-6">
        <section className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400 font-medium">
              {formatReadableDate()}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight mt-0.5">{getGreeting()}</h2>
          </div>

          <div
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-sm font-semibold border border-amber-200 dark:border-amber-800/80"
            title="Current reading & memorization streak"
          >
            <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>{streak}d</span>
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 shadow-xs">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400 mb-2">
            Verse of the day
          </p>
          <blockquote className="font-scripture text-base leading-relaxed text-stone-800 dark:text-stone-200">
            &ldquo;{votd.text}&rdquo;
          </blockquote>
          <p className="mt-2.5 text-xs font-medium text-stone-500 dark:text-stone-400">
            {votd.reference} (KJV)
          </p>
        </section>

        <section aria-label="I'm free options" className="space-y-3">
          <p className="text-xs font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Choose one good thing
          </p>

          <Link
            to="/read"
            className="flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-400 dark:hover:border-amber-700 transition-colors min-h-[72px]"
          >
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-base">Read</div>
              <div className="text-sm text-stone-500 dark:text-stone-400">
                {readDone ? 'Done today — keep reading if you like' : "Today's Scripture passage"}
              </div>
            </div>
            {readDone && <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
          </Link>

          <Link
            to="/watch"
            className="flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-400 dark:hover:border-amber-700 transition-colors min-h-[72px]"
          >
            <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
              <PlayCircle className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-base">Watch &amp; listen</div>
              <div className="text-sm text-stone-500 dark:text-stone-400">
                Curated daily picks, sermons &amp; worship
              </div>
            </div>
          </Link>

          <Link
            to="/memorize"
            className="flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-400 dark:hover:border-amber-700 transition-colors min-h-[72px]"
          >
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Brain className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-base">Memorize</div>
              <div className="text-sm text-stone-500 dark:text-stone-400">
                {dueCount > 0 ? `${dueCount} verse${dueCount === 1 ? '' : 's'} due today` : 'All caught up for today'}
              </div>
            </div>
            {dueCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                {dueCount}
              </span>
            )}
          </Link>

          <Link
            to="/pray"
            className="flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-400 dark:hover:border-amber-700 transition-colors min-h-[72px]"
          >
            <div className="w-11 h-11 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-400 flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-base">Pray</div>
              <div className="text-sm text-stone-500 dark:text-stone-400">
                {prayerCount > 0
                  ? `${prayerCount} active prayer${prayerCount === 1 ? '' : 's'} & daily journal`
                  : 'Prayer list & daily journal'}
              </div>
            </div>
          </Link>

          <Link
            to="/play"
            className="flex items-center gap-4 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-400 dark:hover:border-amber-700 transition-colors min-h-[72px]"
          >
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-base">Play</div>
              <div className="text-sm text-stone-500 dark:text-stone-400">
                {!gamesUnlocked
                  ? 'Locked — read or memorize first today'
                  : gamesRemaining > 0
                  ? `${gamesRemaining} of ${gameCap} rounds left today`
                  : 'Done for today'}
              </div>
            </div>
            {!gamesUnlocked && <Lock className="w-4 h-4 text-stone-400 shrink-0" />}
          </Link>
        </section>

        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-800/60 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </Layout>
  );
}
