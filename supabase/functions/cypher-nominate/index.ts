import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { parseVoterToken } from '../_shared/voter.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const token = parseVoterToken(body.voter_token);
    const name = String(body.name || '').trim();
    const island = body.island ? String(body.island).trim() : null;
    const social_url = body.social_url ? String(body.social_url).trim() : null;
    const image_base64 = body.image_base64;
    const image_mime = body.image_mime;

    if (!token) return json({ error: 'Invalid visitor id.' }, 400);
    if (name.length < 2 || name.length > 120) {
      return json({ error: 'Invalid artist name.' }, 400);
    }
    if (!image_base64 || !image_mime || !ALLOWED.has(image_mime)) {
      return json({ error: 'Invalid image. Use JPG, PNG, or WebP.' }, 400);
    }

    const binary = Uint8Array.from(atob(image_base64), (c) => c.charCodeAt(0));
    if (binary.length > MAX_BYTES) {
      return json({ error: 'Image must be under 5 MB.' }, 400);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { data: nominationsOpen } = await supabase.rpc('cypher_setting_bool', {
      p_key: 'nominations_open',
    });
    if (!nominationsOpen) {
      return json({ error: 'Nominations are closed.' }, 403);
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from('cypher_artists')
      .select('id', { count: 'exact', head: true })
      .eq('nominator_token', token)
      .gte('created_at', since);

    if ((count ?? 0) >= 3) {
      return json({ error: 'You can nominate up to 3 artists per day. Try again tomorrow.' }, 429);
    }

    const ext = image_mime === 'image/png' ? 'png' : image_mime === 'image/webp' ? 'webp' : 'jpg';
    const path = `nominations/${token.slice(0, 8)}/${Date.now()}.${ext}`;

    const { error: upErr } = await supabase.storage.from('cypher-artists').upload(path, binary, {
      contentType: image_mime,
      upsert: false,
    });
    if (upErr) return json({ error: upErr.message }, 500);

    const { error: insErr } = await supabase.from('cypher_artists').insert({
      name,
      island,
      social_url,
      image_path: path,
      status: 'approved',
      nominator_token: token,
    });
    if (insErr) return json({ error: insErr.message }, 500);

    return json({ ok: true });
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