import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Layers, Link2, Lock, Shuffle, Type } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { getLocalDateString } from '../../lib/dates';
import { FALLBACK_VERSES, type FallbackVerse } from '../../lib/fallbackVerses';
import { getDailyGameCap } from '../../lib/settings';
import { logActivity } from '../../lib/activity';
import { BIBLE_BOOKS } from '../../lib/bibleBooks';

type GameKind = 'scramble' | 'fill' | 'order_books' | 'match';

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function PlayPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();
  const gameCap = getDailyGameCap();

  const [gameKind, setGameKind] = useState<GameKind>('scramble');
  const [roundSeed, setRoundSeed] = useState(0);
  const [finishedRound, setFinishedRound] = useState<'won' | 'revealed' | null>(null);

  // Scramble state
  const [placedIndices, setPlacedIndices] = useState<number[]>([]);

  // Fill-the-blanks state
  const [chosenWords, setChosenWords] = useState<string[]>([]);

  // Order-the-books state
  const [orderedBookIndices, setOrderedBookIndices] = useState<number[]>([]);

  // Verse-match state
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [matchedRefs, setMatchedRefs] = useState<string[]>([]);

  const { data: todayActivity = [], isLoading: loadingActivity } = useQuery({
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

  const { data: memoryVerses = [] } = useQuery({
    queryKey: ['memory_verses'],
    queryFn: async () => {
      const { data, error } = await supabase.from('memory_verses').select('reference, text');
      if (error) throw error;
      return (data ?? []) as FallbackVerse[];
    },
  });

  const unlocked = todayActivity.some((a) => a.kind === 'read' || a.kind === 'memorize');
  const gamesPlayed = todayActivity.find((a) => a.kind === 'game')?.count ?? 0;
  const capReached = gamesPlayed >= gameCap;

  const pool = memoryVerses.length > 0 ? memoryVerses : FALLBACK_VERSES;
  const activeVerse = pool[(roundSeed + gamesPlayed) % pool.length];

  const scrambleData = useMemo(() => {
    const words = activeVerse.text.split(/\s+/).filter(Boolean);
    const shuffled = shuffleArray(words.map((word, idx) => ({ word, idx })));
    return { words, shuffled };
  }, [activeVerse, roundSeed]);

  const fillData = useMemo(() => {
    const words = activeVerse.text.split(/\s+/).filter(Boolean);
    const candidates = words
      .map((w, idx) => ({ w, idx, clean: w.replace(/[^a-zA-Z]/g, '') }))
      .filter((x) => x.clean.length >= 4);
    const picked = shuffleArray(candidates)
      .slice(0, 4)
      .sort((a, b) => a.idx - b.idx);
    const blankIndices = new Set(picked.map((p) => p.idx));
    const expected = picked.map((p) => p.w);
    const choices = shuffleArray(expected);
    return { words, blankIndices, expected, choices };
  }, [activeVerse, roundSeed]);

  const booksData = useMemo(() => {
    const maxStart = BIBLE_BOOKS.length - 5;
    const startIdx = ((roundSeed + gamesPlayed) * 11) % (maxStart + 1);
    const slice = BIBLE_BOOKS.slice(startIdx, startIdx + 5);
    const shuffled = shuffleArray(slice.map((b, idx) => ({ name: b.name, order: b.order, idx })));
    return { expected: slice, shuffled };
  }, [roundSeed, gamesPlayed]);

  const matchData = useMemo(() => {
    const combined: FallbackVerse[] = [];
    const seen = new Set<string>();
    for (const v of [...memoryVerses, ...FALLBACK_VERSES]) {
      if (!seen.has(v.reference)) {
        seen.add(v.reference);
        combined.push(v);
      }
    }
    const picked = shuffleArray(combined).slice(0, 4);
    const shuffledTexts = shuffleArray(picked);
    return { pairs: picked, shuffledTexts };
  }, [memoryVerses, roundSeed]);

  const recordPlayMutation = useMutation({
    mutationFn: async ({ won, refOverride }: { won: boolean; refOverride?: string }) => {
      const reference =
        refOverride ??
        (gameKind === 'order_books'
          ? `${booksData.expected[0].name}–${booksData.expected[4].name}`
          : gameKind === 'match'
          ? matchData.pairs.map((p) => p.reference).join(', ')
          : activeVerse.reference);
      const { error } = await supabase.from('game_plays').insert({
        game: gameKind,
        reference,
        won,
      });
      if (error) throw error;
      await logActivity('game');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activity_today', today] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not save game round', 'error');
    },
  });

  const startNextRound = () => {
    setPlacedIndices([]);
    setChosenWords([]);
    setOrderedBookIndices([]);
    setSelectedRef(null);
    setMatchedRefs([]);
    setFinishedRound(null);
    setRoundSeed((s) => s + 1);
  };

  const switchGame = (next: GameKind) => {
    setGameKind(next);
    startNextRound();
  };

  const checkScramble = () => {
    const attempt = placedIndices.map((i) => scrambleData.shuffled[i].word).join(' ');
    if (attempt === scrambleData.words.join(' ')) {
      setFinishedRound('won');
      recordPlayMutation.mutate({ won: true });
      showToast('Correct!', 'success');
    } else {
      showToast('Not quite in order yet — try adjusting a word.', 'info');
    }
  };

  const checkFill = () => {
    const isCorrect =
      chosenWords.length === fillData.expected.length &&
      chosenWords.every((w, i) => w === fillData.expected[i]);
    if (isCorrect) {
      setFinishedRound('won');
      recordPlayMutation.mutate({ won: true });
      showToast('Well done!', 'success');
    } else {
      showToast('Some blanks do not match yet.', 'info');
    }
  };

  const checkOrderBooks = () => {
    if (orderedBookIndices.length !== booksData.expected.length) {
      showToast('Place all 5 books first.', 'info');
      return;
    }
    const isCorrect = orderedBookIndices.every(
      (shuffledIdx, pos) => booksData.shuffled[shuffledIdx].order === booksData.expected[pos].order,
    );
    if (isCorrect) {
      setFinishedRound('won');
      recordPlayMutation.mutate({ won: true });
      showToast('Books in exact canonical order!', 'success');
    } else {
      showToast('Order is slightly off — tap a placed book to remove & adjust.', 'info');
    }
  };

  const handleMatchAttempt = (targetVerse: FallbackVerse) => {
    if (!selectedRef) {
      showToast('Tap a reference above first.', 'info');
      return;
    }
    if (targetVerse.reference === selectedRef) {
      const nextMatched = [...matchedRefs, selectedRef];
      setMatchedRefs(nextMatched);
      setSelectedRef(null);
      if (nextMatched.length === matchData.pairs.length) {
        setFinishedRound('won');
        recordPlayMutation.mutate({ won: true });
        showToast('All 4 verses matched!', 'success');
      }
    } else {
      showToast('Not a match — try another verse.', 'info');
    }
  };

  const revealAnswer = () => {
    setFinishedRound('revealed');
    recordPlayMutation.mutate({ won: false });
  };

  return (
    <Layout title="Play" showBack>
      {loadingActivity ? (
        <p className="text-sm text-stone-500">Checking today&apos;s progress...</p>
      ) : !unlocked ? (
        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-stone-500" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Games are locked</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Read today&apos;s passage or review a memory verse first to unlock up to {gameCap}{' '}
              rounds.
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Link
              to="/read"
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium inline-flex items-center"
            >
              Go to Read
            </Link>
            <Link
              to="/memorize"
              className="px-4 py-2.5 min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium inline-flex items-center"
            >
              Go to Memorize
            </Link>
          </div>
        </div>
      ) : capReached && !finishedRound ? (
        <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-semibold">Done for today</h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            You&apos;ve completed your {gameCap} daily rounds. Go enjoy the rest of your day.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex flex-wrap rounded-xl bg-stone-200/70 dark:bg-stone-800 p-1 gap-0.5">
              {(
                [
                  ['scramble', 'Scramble', Shuffle],
                  ['fill', 'Blanks', Type],
                  ['order_books', 'Books', Layers],
                  ['match', 'Match', Link2],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => switchGame(key)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-medium ${
                    gameKind === key
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <span className="text-xs font-medium text-stone-500 dark:text-stone-400">
              {Math.min(gamesPlayed + (finishedRound ? 0 : 1), gameCap)} / {gameCap} today
            </span>
          </div>

          <section className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 space-y-4">
            <div className="text-xs uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
              {gameKind === 'order_books'
                ? 'Put these 5 Bible books in order'
                : gameKind === 'match'
                ? 'Pair each reference with its verse'
                : activeVerse.reference}
            </div>

            {finishedRound ? (
              <div className="space-y-4">
                {gameKind === 'order_books' ? (
                  <p className="text-base font-medium">
                    {booksData.expected.map((b) => b.name).join(' → ')}
                  </p>
                ) : gameKind === 'match' ? (
                  <div className="space-y-2">
                    {matchData.pairs.map((p) => (
                      <div key={p.reference} className="text-sm">
                        <span className="font-semibold">{p.reference}:</span>{' '}
                        <span className="font-scripture">{p.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-scripture text-lg leading-relaxed">{activeVerse.text}</p>
                )}

                {gamesPlayed < gameCap ? (
                  <button
                    type="button"
                    onClick={startNextRound}
                    className="w-full min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
                  >
                    Next round
                  </button>
                ) : (
                  <p className="text-sm text-center font-medium text-emerald-700 dark:text-emerald-400">
                    Daily limit reached — done for today!
                  </p>
                )}
              </div>
            ) : gameKind === 'scramble' ? (
              <div className="space-y-4">
                <div className="min-h-[88px] rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 p-3 flex flex-wrap gap-1.5 content-start">
                  {placedIndices.length === 0 && (
                    <span className="text-xs text-stone-400">Tap words below in order...</span>
                  )}
                  {placedIndices.map((shuffledIdx, pos) => (
                    <button
                      key={`${shuffledIdx}-${pos}`}
                      type="button"
                      onClick={() => setPlacedIndices((prev) => prev.filter((_, i) => i !== pos))}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 text-sm font-medium"
                    >
                      {scrambleData.shuffled[shuffledIdx].word}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {scrambleData.shuffled.map((item, idx) => {
                    const used = placedIndices.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={used}
                        onClick={() => setPlacedIndices((prev) => [...prev, idx])}
                        className={`px-2.5 py-1.5 min-h-[36px] rounded-lg border text-sm ${
                          used
                            ? 'opacity-25 border-stone-200 dark:border-stone-800'
                            : 'border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800'
                        }`}
                      >
                        {item.word}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={revealAnswer}
                    className="min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Show answer</span>
                  </button>
                  <button
                    type="button"
                    onClick={checkScramble}
                    className="min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
                  >
                    Check
                  </button>
                </div>
              </div>
            ) : gameKind === 'fill' ? (
              <div className="space-y-4">
                <p className="font-scripture text-lg leading-relaxed">
                  {(() => {
                    let blankIdx = 0;
                    return fillData.words.map((w, idx) => {
                      if (!fillData.blankIndices.has(idx)) {
                        return <span key={idx}>{w} </span>;
                      }
                      const currentBlank = blankIdx++;
                      const filled = chosenWords[currentBlank];
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            if (filled) {
                              setChosenWords((prev) => prev.filter((_, i) => i !== currentBlank));
                            }
                          }}
                          className="inline-block min-w-[64px] px-2 py-0.5 mx-1 rounded-lg border border-dashed border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-sans text-sm font-medium"
                        >
                          {filled || '_____'}
                        </button>
                      );
                    });
                  })()}
                </p>

                <div className="flex flex-wrap gap-2">
                  {fillData.choices.map((word, idx) => {
                    const usedCount = chosenWords.filter((w) => w === word).length;
                    const totalCount = fillData.choices.filter((w) => w === word).length;
                    const disabled =
                      usedCount >= totalCount || chosenWords.length >= fillData.expected.length;
                    return (
                      <button
                        key={`${word}-${idx}`}
                        type="button"
                        disabled={disabled}
                        onClick={() => setChosenWords((prev) => [...prev, word])}
                        className="px-3 py-2 min-h-[40px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium disabled:opacity-30"
                      >
                        {word}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={revealAnswer}
                    className="min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Show answer</span>
                  </button>
                  <button
                    type="button"
                    onClick={checkFill}
                    className="min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
                  >
                    Check
                  </button>
                </div>
              </div>
            ) : gameKind === 'order_books' ? (
              <div className="space-y-4">
                <div className="min-h-[72px] rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 p-3 flex flex-wrap gap-2 content-start">
                  {orderedBookIndices.length === 0 && (
                    <span className="text-xs text-stone-400">
                      Tap the 5 books below from earliest to latest in the Bible...
                    </span>
                  )}
                  {orderedBookIndices.map((shuffledIdx, pos) => (
                    <button
                      key={`${shuffledIdx}-${pos}`}
                      type="button"
                      onClick={() =>
                        setOrderedBookIndices((prev) => prev.filter((_, i) => i !== pos))
                      }
                      className="px-3 py-2 min-h-[40px] rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 text-xs font-semibold"
                    >
                      {pos + 1}. {booksData.shuffled[shuffledIdx].name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  {booksData.shuffled.map((b, idx) => {
                    const used = orderedBookIndices.includes(idx);
                    return (
                      <button
                        key={b.name}
                        type="button"
                        disabled={used}
                        onClick={() => setOrderedBookIndices((prev) => [...prev, idx])}
                        className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium disabled:opacity-25"
                      >
                        {b.name}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={revealAnswer}
                    className="min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Show answer</span>
                  </button>
                  <button
                    type="button"
                    onClick={checkOrderBooks}
                    className="min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
                  >
                    Check
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {matchData.pairs.map((p) => {
                    const done = matchedRefs.includes(p.reference);
                    const active = selectedRef === p.reference;
                    return (
                      <button
                        key={p.reference}
                        type="button"
                        disabled={done}
                        onClick={() => setSelectedRef(active ? null : p.reference)}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                          done
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300 opacity-60'
                            : active
                            ? 'bg-amber-600 border-amber-600 text-white'
                            : 'border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800'
                        }`}
                      >
                        {p.reference}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  {matchData.shuffledTexts.map((v) => {
                    const done = matchedRefs.includes(v.reference);
                    return (
                      <button
                        key={v.reference}
                        type="button"
                        disabled={done}
                        onClick={() => handleMatchAttempt(v)}
                        className={`w-full text-left p-3 rounded-xl border font-scripture text-sm leading-relaxed transition-colors ${
                          done
                            ? 'bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900 opacity-45'
                            : 'border-stone-200 dark:border-stone-800 hover:border-amber-400'
                        }`}
                      >
                        &ldquo;{v.text}&rdquo;
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={revealAnswer}
                  className="w-full min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Eye className="w-4 h-4" />
                  <span>Show answer</span>
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </Layout>
  );
}
