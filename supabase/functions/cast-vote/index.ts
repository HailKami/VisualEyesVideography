import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { parseVoterToken, utcVoteDay } from '../_shared/voter.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { artist_id, voter_token } = await req.json();
    const token = parseVoterToken(voter_token);
    if (!token || !artist_id) {
      return json({ error: 'Invalid request.' }, 400);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { data: votingOpen } = await supabase.rpc('cypher_setting_bool', { p_key: 'voting_open' });
    if (!votingOpen) {
      return json({ error: 'Voting is closed.' }, 403);
    }

    const { data: artist } = await supabase
      .from('cypher_artists')
      .select('id')
      .eq('id', artist_id)
      .eq('status', 'approved')
      .maybeSingle();

    if (!artist) {
      return json({ error: 'Artist not found or not approved.' }, 404);
    }

    const vote_day = utcVoteDay();

    const { data: existing } = await supabase
      .from('cypher_votes')
      .select('id, artist_id')
      .eq('voter_token', token)
      .eq('vote_day', vote_day)
      .maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from('cypher_votes')
        .update({ artist_id, created_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, artist_id, changed: existing.artist_id !== artist_id });
    }

    const { error } = await supabase.from('cypher_votes').insert({
      artist_id,
      voter_token: token,
      vote_day,
    });
    if (error) return json({ error: error.message }, 500);

    return json({ ok: true, artist_id, changed: false });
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