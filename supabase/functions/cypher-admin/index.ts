import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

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