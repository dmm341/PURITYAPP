import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Check,
  CheckCircle2,
  ExternalLink,
  Play,
  Plus,
  Radio,
  RefreshCw,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { useToast } from '../../components/Toast';
import { supabase } from '../../lib/supabase';
import { getLocalDateString } from '../../lib/dates';
import { logActivity } from '../../lib/activity';

type Tab = 'picks' | 'library' | 'review' | 'channels';
type ContentKind = 'sermon' | 'worship' | 'article' | 'devotional';
type SourceKind = 'youtube_channel' | 'podcast' | 'rss';

interface ContentItem {
  id: number;
  source_id: number | null;
  kind: ContentKind;
  title: string;
  url: string;
  external_id: string | null;
  description: string | null;
  duration_min: number | null;
  tags: string[];
  ai_score: number;
  status: 'pending' | 'approved' | 'rejected';
}

interface SourceRow {
  id: number;
  kind: SourceKind;
  name: string;
  url: string;
  active: boolean;
}

interface RatingRow {
  item_id: number;
  rating: number;
}

const SUGGESTED_SOURCES: Array<{ name: string; kind: SourceKind; url: string }> = [
  {
    name: 'BibleProject',
    kind: 'youtube_channel',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCVfwlh9XpX2Y_tQfjeln9QA',
  },
  {
    name: 'Desiring God',
    kind: 'youtube_channel',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCnrFlpro0xfYjz6s5Xa8WWw',
  },
  {
    name: 'Ligonier Ministries',
    kind: 'youtube_channel',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCut8939DdQsJI3Gw1ziAc4w',
  },
];

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.slice(1) || null;
    }
    if (u.hostname.includes('youtube.com')) {
      return u.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

export function WatchPage() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const today = getLocalDateString();

  const [tab, setTab] = useState<Tab>('picks');
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<ContentKind>('sermon');
  const [playingItem, setPlayingItem] = useState<ContentItem | null>(null);

  // New source state
  const [srcName, setSrcName] = useState('');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcKind, setSrcKind] = useState<SourceKind>('youtube_channel');

  const { data: ratings = [] } = useQuery({
    queryKey: ['ratings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('ratings').select('item_id, rating');
      if (error) throw error;
      return (data ?? []) as RatingRow[];
    },
  });

  const ratingMap = new Map(ratings.map((r) => [r.item_id, r.rating]));

  const { data: sources = [], isLoading: loadingSources } = useQuery({
    queryKey: ['sources'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sources')
        .select('id, kind, name, url, active')
        .order('id', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SourceRow[];
    },
  });

  const { data: dailyItems = [], isLoading: loadingBatch } = useQuery({
    queryKey: ['daily_batch', today],
    queryFn: async () => {
      const { data: batchRows, error: batchErr } = await supabase.rpc('build_daily_batch', {
        p_n: 8,
      });
      if (batchErr) throw batchErr;
      const ids = (batchRows ?? []).map((b: { item_id: number }) => b.item_id);
      if (ids.length === 0) return [];
      const { data: items, error: itemsErr } = await supabase
        .from('content_items')
        .select('*')
        .in('id', ids);
      if (itemsErr) throw itemsErr;
      const byId = new Map((items ?? []).map((i: ContentItem) => [i.id, i]));
      return ids.map((id: number) => byId.get(id)).filter(Boolean) as ContentItem[];
    },
  });

  const { data: libraryItems = [], isLoading: loadingLibrary } = useQuery({
    queryKey: ['content_library'],
    enabled: tab === 'library',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('content_items')
        .select('*')
        .eq('status', 'approved')
        .order('ai_score', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as ContentItem[];
    },
  });

  const { data: pendingItems = [], isLoading: loadingPending } = useQuery({
    queryKey: ['content_pending'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('content_items')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as ContentItem[];
    },
  });

  const rateMutation = useMutation({
    mutationFn: async ({ itemId, rating }: { itemId: number; rating: 1 | -1 }) => {
      const { error } = await supabase
        .from('ratings')
        .upsert({ item_id: itemId, rating }, { onConflict: 'user_id,item_id' });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['ratings'] });
      queryClient.invalidateQueries({ queryKey: ['content_library'] });
      if (vars.rating === -1) {
        showToast('Skipped. Similar sources will fade out.', 'info');
      } else {
        showToast('Liked!', 'success');
      }
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not save rating', 'error');
    },
  });

  const blockTopicMutation = useMutation({
    mutationFn: async (tag: string) => {
      const { error } = await supabase
        .from('blocked_topics')
        .upsert({ tag }, { onConflict: 'user_id,tag' });
      if (error) throw error;
    },
    onSuccess: (_d, tag) => {
      showToast(`Muted topic "${tag}"`, 'info');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not block topic', 'error');
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: 'approved' | 'rejected' }) => {
      const { error } = await supabase.from('content_items').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content_pending'] });
      queryClient.invalidateQueries({ queryKey: ['content_library'] });
      queryClient.invalidateQueries({ queryKey: ['daily_batch', today] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not update item', 'error');
    },
  });

  const addLinkMutation = useMutation({
    mutationFn: async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmedUrl = url.trim();
      const trimmedTitle = title.trim();
      if (!trimmedUrl || !trimmedTitle) return;
      const ytId = extractYouTubeId(trimmedUrl);
      const { error } = await supabase.from('content_items').insert({
        title: trimmedTitle,
        url: trimmedUrl,
        kind,
        external_id: ytId,
        status: 'approved',
        ai_score: 8,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setTitle('');
      setUrl('');
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ['content_library'] });
      queryClient.invalidateQueries({ queryKey: ['daily_batch', today] });
      showToast('Link added to your library', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add link', 'error');
    },
  });

  const addSourceMutation = useMutation({
    mutationFn: async (input: { name: string; kind: SourceKind; url: string }) => {
      const { error } = await supabase.from('sources').upsert(
        { name: input.name.trim(), kind: input.kind, url: input.url.trim(), active: true },
        { onConflict: 'kind,url' },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      setSrcName('');
      setSrcUrl('');
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      showToast('Trusted channel added', 'success');
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not add source', 'error');
    },
  });

  const deleteSourceMutation = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('sources').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sources'] });
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Could not remove source', 'error');
    },
  });

  const syncChannelsMutation = useMutation({
    mutationFn: async () => {
      const activeSources = sources.filter((s) => s.active);
      if (activeSources.length === 0) {
        throw new Error('Add at least one trusted channel first.');
      }

      const res = await fetch('/api/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sources: activeSources }),
      });
      if (!res.ok) {
        throw new Error(`Feed sync failed (${res.status})`);
      }
      const { items, resolvedUrls } = (await res.json()) as {
        items: Array<Omit<ContentItem, 'id' | 'status'>>;
        resolvedUrls: Record<string, string>;
      };

      // Update any @handle URLs to resolved canonical RSS URLs for faster future syncs
      for (const [srcId, rssUrl] of Object.entries(resolvedUrls ?? {})) {
        await supabase.from('sources').update({ url: rssUrl }).eq('id', Number(srcId));
      }

      if (!items || items.length === 0) return 0;

      const urls = items.map((i) => i.url);
      const { data: existing } = await supabase
        .from('content_items')
        .select('url')
        .in('url', urls);
      const existingSet = new Set((existing ?? []).map((r: { url: string }) => r.url));

      const fresh = items.filter((i) => !existingSet.has(i.url)).slice(0, 15);
      if (fresh.length === 0) return 0;

      const rowsToInsert = fresh.map((item) => ({
        ...item,
        status: item.ai_score >= 8 ? 'approved' : 'pending',
      }));

      const { error: insErr } = await supabase.from('content_items').insert(rowsToInsert);
      if (insErr) throw insErr;

      return fresh.length;
    },
    onSuccess: (addedCount) => {
      queryClient.invalidateQueries({ queryKey: ['sources'] });
      queryClient.invalidateQueries({ queryKey: ['content_pending'] });
      queryClient.invalidateQueries({ queryKey: ['content_library'] });
      queryClient.invalidateQueries({ queryKey: ['daily_batch', today] });
      showToast(
        addedCount > 0
          ? `Pulled ${addedCount} new item${addedCount === 1 ? '' : 's'} from your channels`
          : 'All channels checked — no new uploads yet',
        addedCount > 0 ? 'success' : 'info',
      );
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Sync failed', 'error');
    },
  });

  const handleOpenItem = (item: ContentItem) => {
    logActivity('watch').catch(() => {});
    if (item.external_id) {
      setPlayingItem(item);
    } else {
      window.open(item.url, '_blank', 'noopener,noreferrer');
    }
  };

  const visiblePicks = dailyItems.filter((item) => ratingMap.get(item.id) !== -1);
  const visibleLibrary = libraryItems
    .filter((item) => ratingMap.get(item.id) !== -1)
    .sort((a, b) => (ratingMap.get(b.id) ?? 0) - (ratingMap.get(a.id) ?? 0));

  const playNext = () => {
    if (!playingItem) return;
    const idx = visiblePicks.findIndex((i) => i.id === playingItem.id);
    const next = visiblePicks[idx + 1] ?? null;
    setPlayingItem(next);
  };

  return (
    <Layout title="Watch & listen" showBack>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex flex-wrap rounded-xl bg-stone-200/70 dark:bg-stone-800 p-1">
            {(
              [
                ['picks', 'Picks'],
                ['library', 'Library'],
                ['review', pendingItems.length > 0 ? `Review (${pendingItems.length})` : 'Review'],
                ['channels', 'Channels'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                  tab === key
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-medium"
          >
            <Plus className="w-4 h-4" />
            <span>Add link</span>
          </button>
        </div>

        {showAdd && (
          <form
            onSubmit={(e) => addLinkMutation.mutate(e)}
            className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3"
          >
            <input
              type="text"
              required
              placeholder="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
            />
            <input
              type="url"
              required
              placeholder="https://..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
            />
            <div className="flex items-center gap-2">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ContentKind)}
                className="min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
              >
                <option value="sermon">Sermon</option>
                <option value="worship">Worship</option>
                <option value="article">Article</option>
                <option value="devotional">Devotional</option>
              </select>
              <button
                type="submit"
                disabled={addLinkMutation.isPending}
                className="flex-1 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
              >
                Save link
              </button>
            </div>
          </form>
        )}

        {playingItem?.external_id && (
          <div className="rounded-2xl overflow-hidden bg-black border border-stone-800">
            <div className="aspect-video w-full">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${playingItem.external_id}?rel=0`}
                title={playingItem.title}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
            <div className="p-3 bg-stone-900 text-stone-100 flex items-center justify-between gap-2">
              <span className="text-xs font-medium truncate">{playingItem.title}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={playNext}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-stone-800 hover:bg-stone-700 text-xs"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Next</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlayingItem(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Done</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'picks' && (
          <section className="space-y-3">
            {loadingBatch ? (
              <p className="text-sm text-stone-500">Building today&apos;s finite batch...</p>
            ) : visiblePicks.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-6 text-center space-y-3">
                <div className="space-y-1">
                  <p className="font-medium">No picks queued for today yet</p>
                  <p className="text-sm text-stone-500 dark:text-stone-400">
                    {sources.length === 0
                      ? 'Add your trusted sermons & worship channels once—so you never need to open YouTube’s home feed.'
                      : 'Pull fresh uploads from your trusted channels or check back tomorrow.'}
                  </p>
                </div>
                {sources.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setTab('channels')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-semibold"
                  >
                    <Radio className="w-4 h-4" />
                    <span>Set up trusted channels</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={syncChannelsMutation.isPending}
                    onClick={() => syncChannelsMutation.mutate()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-semibold"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${syncChannelsMutation.isPending ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {syncChannelsMutation.isPending ? 'Checking channels...' : 'Pull from my channels'}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              visiblePicks.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
                        {item.kind}
                        {item.duration_min ? ` • ${item.duration_min} min` : ''}
                      </span>
                      <h3 className="font-semibold text-base leading-snug mt-0.5">{item.title}</h3>
                      {item.description && (
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => blockTopicMutation.mutate(tag)}
                          title={`Not interested in "${tag}"`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] text-stone-600 dark:text-stone-300 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                        >
                          <span>#{tag}</span>
                          <Ban className="w-3 h-3 opacity-60" />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenItem(item)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-xs font-medium"
                    >
                      {item.external_id ? (
                        <Play className="w-4 h-4" />
                      ) : (
                        <ExternalLink className="w-4 h-4" />
                      )}
                      <span>{item.external_id ? 'Watch' : 'Open'}</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => rateMutation.mutate({ itemId: item.id, rating: 1 })}
                        className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center ${
                          ratingMap.get(item.id) === 1
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950 dark:border-emerald-700 dark:text-emerald-300'
                            : 'border-stone-200 dark:border-stone-700 text-stone-500'
                        }`}
                        aria-label="Like"
                      >
                        <ThumbsUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rateMutation.mutate({ itemId: item.id, rating: -1 })}
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-red-600 flex items-center justify-center"
                        aria-label="Skip"
                      >
                        <ThumbsDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              ))
            )}
          </section>
        )}

        {tab === 'library' && (
          <section className="space-y-3">
            {loadingLibrary ? (
              <p className="text-sm text-stone-500">Loading library...</p>
            ) : visibleLibrary.length === 0 ? (
              <p className="text-sm text-stone-500">No approved items yet.</p>
            ) : (
              visibleLibrary.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4"
                >
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase tracking-wider text-stone-500">
                      {item.kind}
                    </span>
                    <div className="font-medium text-sm truncate">{item.title}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenItem(item)}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center shrink-0"
                    aria-label={`Open ${item.title}`}
                  >
                    {item.external_id ? (
                      <Play className="w-4 h-4" />
                    ) : (
                      <ExternalLink className="w-4 h-4" />
                    )}
                  </button>
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'review' && (
          <section className="space-y-3">
            {loadingPending ? (
              <p className="text-sm text-stone-500">Loading review queue...</p>
            ) : pendingItems.length === 0 ? (
              <p className="text-sm text-stone-500">No pending items to review.</p>
            ) : (
              pendingItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3"
                >
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-stone-500">
                      {item.kind} • Score {item.ai_score}/10
                    </span>
                    <h3 className="font-medium text-sm mt-0.5">{item.title}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => reviewMutation.mutate({ id: item.id, status: 'approved' })}
                      className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewMutation.mutate({ id: item.id, status: 'rejected' })}
                      className="flex-1 min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 text-xs font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <X className="w-4 h-4" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'channels' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Trusted channels &amp; feeds</h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Pull new uploads directly—Shorts &amp; clickbait are filtered out.
                </p>
              </div>
              <button
                type="button"
                disabled={sources.length === 0 || syncChannelsMutation.isPending}
                onClick={() => syncChannelsMutation.mutate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-amber-600 text-white text-xs font-semibold disabled:opacity-40 shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${syncChannelsMutation.isPending ? 'animate-spin' : ''}`}
                />
                <span>{syncChannelsMutation.isPending ? 'Syncing...' : 'Sync now'}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!srcName.trim() || !srcUrl.trim()) return;
                addSourceMutation.mutate({ name: srcName, kind: srcKind, url: srcUrl });
              }}
              className="rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 space-y-3"
            >
              <input
                type="text"
                required
                placeholder="Channel or podcast name (e.g. BibleProject)"
                value={srcName}
                onChange={(e) => setSrcName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
              />
              <input
                type="text"
                required
                placeholder="YouTube @handle, channel URL, or RSS feed URL"
                value={srcUrl}
                onChange={(e) => setSrcUrl(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
              />
              <div className="flex items-center gap-2">
                <select
                  value={srcKind}
                  onChange={(e) => setSrcKind(e.target.value as SourceKind)}
                  className="min-h-[44px] px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-sm"
                >
                  <option value="youtube_channel">YouTube Channel</option>
                  <option value="podcast">Podcast RSS</option>
                  <option value="rss">Blog / Article RSS</option>
                </select>
                <button
                  type="submit"
                  disabled={addSourceMutation.isPending}
                  className="flex-1 min-h-[44px] rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 text-sm font-medium"
                >
                  Add channel
                </button>
              </div>
            </form>

            {sources.length === 0 && !loadingSources && (
              <div className="rounded-2xl bg-stone-100/80 dark:bg-stone-900/60 border border-stone-200 dark:border-stone-800 p-4 space-y-2.5">
                <p className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                  Quick-add starter Bible channels:
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_SOURCES.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => addSourceMutation.mutate(s)}
                      className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-xl bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-xs font-medium hover:border-amber-500"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {sources.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{s.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">
                      {s.kind.replace('_', ' ')} • {s.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSourceMutation.mutate(s.id)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-stone-400 hover:text-red-600 shrink-0"
                    aria-label={`Remove ${s.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </Layout>
  );
}
