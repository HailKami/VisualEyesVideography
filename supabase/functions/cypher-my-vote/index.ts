import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { parseVoterToken, utcVoteDay } from '../_shared/voter.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { voter_token } = await req.json();
    const token = parseVoterToken(voter_token);
    if (!token) {
      return json({ error: 'Invalid visitor id.' }, 400);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const vote_day = utcVoteDay();
    const { data } = await supabase
      .from('cypher_votes')
      .select('artist_id')
      .eq('voter_token', token)
      .eq('vote_day', vote_day)
      .maybeSingle();

    return json({ artist_id: data?.artist_id ?? null, vote_day });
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