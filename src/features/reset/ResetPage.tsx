import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pause, Play, RefreshCw, ShieldCheck, Wind } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { logActivity } from '../../lib/activity';

interface ResetScripture {
  reference: string;
  text: string;
  focus: string;
}

const RESET_SCRIPTURES: ResetScripture[] = [
  {
    reference: '1 Corinthians 10:13',
    focus: 'Way of escape',
    text: 'There hath no temptation taken you but such as is common to man: but God is faithful, who will not suffer you to be tempted above that ye are able; but will with the temptation also make a way to escape, that ye may be able to bear it.',
  },
  {
    reference: 'Psalm 46:10',
    focus: 'Stillness over noise',
    text: 'Be still, and know that I am God: I will be exalted among the heathen, I will be exalted in the earth.',
  },
  {
    reference: 'Galatians 5:16',
    focus: 'Walk in the Spirit',
    text: 'This I say then, Walk in the Spirit, and ye shall not fulfil the lust of the flesh.',
  },
  {
    reference: '2 Timothy 1:7',
    focus: 'Sound mind',
    text: 'For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.',
  },
  {
    reference: 'Psalm 119:9, 11',
    focus: 'Guarding the heart',
    text: 'Wherewithal shall a young man cleanse his way? by taking heed thereto according to thy word. Thy word have I hid in mine heart, that I might not sin against thee.',
  },
  {
    reference: 'Philippians 4:6-7',
    focus: 'Peace over anxiety',
    text: 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God. And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.',
  },
  {
    reference: 'James 4:7-8',
    focus: 'Draw near to God',
    text: 'Submit yourselves therefore to God. Resist the devil, and he will flee from you. Draw nigh to God, and he will draw nigh to you.',
  },
  {
    reference: 'John 8:36',
    focus: 'True freedom',
    text: 'If the Son therefore shall make you free, ye shall be free indeed.',
  },
];

const BREATH_SECONDS = 20;

export function ResetPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [verseIdx, setVerseIdx] = useState(() => Math.floor(Math.random() * RESET_SCRIPTURES.length));
  const [secondsLeft, setSecondsLeft] = useState(BREATH_SECONDS);
  const [timerRunning, setTimerRunning] = useState(false);
  const [breathDone, setBreathDone] = useState(false);
  const [prayerLine, setPrayerLine] = useState('');
  const [completed, setCompleted] = useState(false);

  const scripture = RESET_SCRIPTURES[verseIdx];

  useEffect(() => {
    if (!timerRunning) return;
    if (secondsLeft <= 0) {
      setTimerRunning(false);
      setBreathDone(true);
      return;
    }
    const id = window.setTimeout(() => {
      setSecondsLeft((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [timerRunning, secondsLeft]);

  const breathPhase = (() => {
    const elapsed = BREATH_SECONDS - secondsLeft;
    const cycle = elapsed % 10;
    if (!timerRunning && !breathDone) return 'Tap Start for a 20-second stillness pause';
    if (breathDone) return 'Pause complete — your mind is anchored';
    if (cycle < 4) return 'Breathe in slowly…';
    if (cycle < 6) return 'Hold gently…';
    return 'Breathe out & release the urge…';
  })();

  const finishResetMutation = useMutation({
    mutationFn: async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (prayerLine.trim()) {
        const { error } = await supabase
          .from('prayers')
          .insert({ text: `[Reset] ${prayerLine.trim()}` });
        if (error) throw error;
      }
      await logActivity('pray');
    },
    onSuccess: () => {
      setPrayerLine('');
      setCompleted(true);
      queryClient.invalidateQueries({ queryKey: ['prayers'] });
      queryClient.invalidateQueries({ queryKey: ['prayers_active_count'] });
      queryClient.invalidateQueries({ queryKey: ['activity_today'] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not save prayer', 'error');
    },
  });

  const nextVerse = () => {
    setVerseIdx((i) => (i + 1) % RESET_SCRIPTURES.length);
  };

  return (
    <Layout title="Reset my mind" showBack>
      {completed ? (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-6 text-center space-y-4">
          <CheckCircle2 className="w-11 h-11 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold">The urge doesn&apos;t own you.</h2>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              You paused, chose truth over impulse, and brought it to God. Lock your screen now and
              step back into what matters.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCompleted(false);
              setSecondsLeft(BREATH_SECONDS);
              setBreathDone(false);
              nextVerse();
            }}
            className="px-4 py-2.5 min-h-[44px] rounded-xl border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-900 dark:text-emerald-200"
          >
            Do another reset
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>1. Anchor in truth • {scripture.focus}</span>
              </span>
              <button
                type="button"
                onClick={nextVerse}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Another</span>
              </button>
            </div>

            <blockquote className="font-scripture text-lg leading-relaxed text-stone-800 dark:text-stone-100">
              &ldquo;{scripture.text}&rdquo;
            </blockquote>
            <p className="text-xs font-semibold text-stone-500 dark:text-stone-400">
              {scripture.reference} (KJV) — read slowly out loud
            </p>
          </section>

          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold text-sky-700 dark:text-sky-400">
                <Wind className="w-3.5 h-3.5" />
                <span>2. 20-second stillness</span>
              </span>
              <span className="text-sm font-mono font-semibold text-stone-600 dark:text-stone-300">
                0:{String(secondsLeft).padStart(2, '0')}
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
              <div
                className="h-full bg-sky-600 dark:bg-sky-400 transition-all duration-700"
                style={{
                  width: `${((BREATH_SECONDS - secondsLeft) / BREATH_SECONDS) * 100}%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">{breathPhase}</p>
              {!breathDone && (
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-sky-600 text-white text-xs font-semibold shrink-0 hover:bg-sky-700"
                >
                  {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>{timerRunning ? 'Pause' : secondsLeft < BREATH_SECONDS ? 'Resume' : 'Start'}</span>
                </button>
              )}
            </div>
          </section>

          <form
            onSubmit={(e) => finishResetMutation.mutate(e)}
            className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 space-y-3"
          >
            <label htmlFor="reset-prayer" className="block text-xs uppercase tracking-wider font-semibold text-violet-700 dark:text-violet-400">
              3. One honest line to God (optional)
            </label>
            <input
              id="reset-prayer"
              type="text"
              value={prayerLine}
              onChange={(e) => setPrayerLine(e.target.value)}
              placeholder="Lord, right now turn my eyes away from..."
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
            />
            <button
              type="submit"
              disabled={finishResetMutation.isPending}
              className="w-full min-h-[48px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-semibold hover:opacity-90"
            >
              {prayerLine.trim()
                ? 'Pray & step back into life'
                : "I'm reset — go back to life"}
            </button>
          </form>
        </div>
      )}
    </Layout>
  );
}
