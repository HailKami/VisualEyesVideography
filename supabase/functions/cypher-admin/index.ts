import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { utcVoteDay } from '../_shared/voter.ts';

const MAX_ADD_VOTES = 500;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const secret = req.headers.get('x-cypher-admin-secret');
  const expected = Deno.env.get('CYPHER_ADMIN_SECRET');
  if (!expected || secret !== expected) {
    return json({ error: 'Unauthorized' }, 401);
  }

  try {
    const { action, payload } = await req.json();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    if (action === 'list_pending') {
      const { data, error } = await supabase
        .from('cypher_artists')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ data });
    }

    if (action === 'set_status') {
      const { id, status } = payload || {};
      if (!id || !['approved', 'rejected'].includes(status)) {
        return json({ error: 'Invalid payload' }, 400);
      }
      const { error } = await supabase.from('cypher_artists').update({ status }).eq('id', id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    if (action === 'toggle_setting') {
      const { key } = payload || {};
      if (!['nominations_open', 'voting_open'].includes(key)) {
        return json({ error: 'Invalid key' }, 400);
      }
      const { data: row } = await supabase.from('cypher_settings').select('value').eq('key', key).single();
      const current = row?.value === true || row?.value === 'true';
      const { error } = await supabase
        .from('cypher_settings')
        .update({ value: !current, updated_at: new Date().toISOString() })
        .eq('key', key);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, value: !current });
    }

    if (action === 'list_artists') {
      const { data: artists, error: artErr } = await supabase
        .from('cypher_artists')
        .select('*')
        .order('created_at', { ascending: false });
      if (artErr) return json({ error: artErr.message }, 500);

      const ids = (artists ?? []).map((a) => a.id);
      let counts: Record<string, number> = {};
      if (ids.length) {
        const { data: votes, error: voteErr } = await supabase
          .from('cypher_votes')
          .select('artist_id')
          .in('artist_id', ids);
        if (voteErr) return json({ error: voteErr.message }, 500);
        for (const v of votes ?? []) {
          counts[v.artist_id] = (counts[v.artist_id] ?? 0) + 1;
        }
      }

      const data = (artists ?? []).map((a) => ({
        ...a,
        vote_count: counts[a.id] ?? 0,
      }));
      return json({ data });
    }

    if (action === 'delete_artist') {
      const { id } = payload || {};
      if (!id) return json({ error: 'Missing artist id' }, 400);

      const { data: row, error: fetchErr } = await supabase
        .from('cypher_artists')
        .select('image_path')
        .eq('id', id)
        .maybeSingle();
      if (fetchErr) return json({ error: fetchErr.message }, 500);
      if (!row) return json({ error: 'Artist not found' }, 404);

      const { error: delErr } = await supabase.from('cypher_artists').delete().eq('id', id);
      if (delErr) return json({ error: delErr.message }, 500);

      if (row.image_path) {
        await supabase.storage.from('cypher-artists').remove([row.image_path]);
      }
      return json({ ok: true });
    }

    if (action === 'add_votes') {
      const { id, count: rawCount } = payload || {};
      if (!id) return json({ error: 'Missing artist id' }, 400);

      const count = Math.floor(Number(rawCount));
      if (!Number.isFinite(count) || count < 1 || count > MAX_ADD_VOTES) {
        return json({ error: `Count must be 1–${MAX_ADD_VOTES}.` }, 400);
      }

      const { data: artist } = await supabase
        .from('cypher_artists')
        .select('id, status')
        .eq('id', id)
        .maybeSingle();
      if (!artist) return json({ error: 'Artist not found' }, 404);

      const vote_day = utcVoteDay();
      const rows = Array.from({ length: count }, () => ({
        artist_id: id,
        voter_token: crypto.randomUUID(),
        vote_day,
      }));

      const { error: insErr } = await supabase.from('cypher_votes').insert(rows);
      if (insErr) return json({ error: insErr.message }, 500);
      return json({ ok: true, added: count });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}