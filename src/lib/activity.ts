import { supabase } from './supabase';
import { getLocalDateString } from './dates';

export type ActivityKind = 'read' | 'memorize' | 'watch' | 'pray' | 'game';

export async function logActivity(kind: ActivityKind, increment = 1): Promise<void> {
  const day = getLocalDateString();
  const { data: existing, error: readErr } = await supabase
    .from('activity_log')
    .select('count')
    .eq('day', day)
    .eq('kind', kind)
    .maybeSingle();

  if (readErr) throw readErr;

  const nextCount = (existing?.count ?? 0) + increment;
  const { error } = await supabase
    .from('activity_log')
    .upsert(
      { day, kind, count: nextCount },
      { onConflict: 'user_id,day,kind' },
    );

  if (error) throw error;
}
