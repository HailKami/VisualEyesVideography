-- VI Cypher 2027 — one vote per visitor per day (no IP, no login)
-- Visitor ID is a UUID stored in the browser (localStorage).
-- Votes & nominations use Edge Functions.

create table if not exists public.cypher_settings (
  key text primary key,
  value jsonb not null default 'true'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.cypher_settings (key, value) values
  ('nominations_open', 'true'::jsonb),
  ('voting_open', 'true'::jsonb)
on conflict (key) do nothing;

create table if not exists public.cypher_artists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  island text check (island is null or char_length(island) <= 80),
  social_url text check (social_url is null or char_length(social_url) <= 500),
  image_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  nominator_token text,
  created_at timestamptz not null default now()
);

create index if not exists cypher_artists_status_idx on public.cypher_artists (status);

create table if not exists public.cypher_votes (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.cypher_artists (id) on delete cascade,
  voter_token uuid not null,
  vote_day date not null default (timezone('utc', now()))::date,
  created_at timestamptz not null default now(),
  constraint cypher_votes_one_per_visitor_per_day unique (voter_token, vote_day)
);

create index if not exists cypher_votes_artist_idx on public.cypher_votes (artist_id);

create or replace function public.get_cypher_leaderboard()
returns table (
  id uuid,
  name text,
  island text,
  social_url text,
  image_path text,
  vote_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.id,
    a.name,
    a.island,
    a.social_url,
    a.image_path,
    count(v.id)::bigint as vote_count
  from public.cypher_artists a
  left join public.cypher_votes v on v.artist_id = a.id
  where a.status = 'approved'
  group by a.id
  order by vote_count desc, a.name asc;
$$;

grant execute on function public.get_cypher_leaderboard() to anon, authenticated, service_role;

grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant execute on function public.cypher_setting_bool(text) to anon, authenticated, service_role;

create or replace function public.cypher_setting_bool(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (value #>> '{}')::boolean from public.cypher_settings where key = p_key),
    false
  );
$$;

alter table public.cypher_settings enable row level security;
alter table public.cypher_artists enable row level security;
alter table public.cypher_votes enable row level security;

drop policy if exists "Anyone can read cypher settings" on public.cypher_settings;
create policy "Anyone can read cypher settings"
  on public.cypher_settings for select using (true);

drop policy if exists "Public can read approved artists" on public.cypher_artists;
create policy "Public can read approved artists"
  on public.cypher_artists for select using (status = 'approved');

drop policy if exists "No public write artists" on public.cypher_artists;
create policy "No public write artists"
  on public.cypher_artists for insert with check (false);

drop policy if exists "No public write votes" on public.cypher_votes;
create policy "No public write votes"
  on public.cypher_votes for insert with check (false);

drop policy if exists "No public read votes" on public.cypher_votes;
create policy "No public read votes"
  on public.cypher_votes for select using (false);

insert into storage.buckets (id, name, public)
values ('cypher-artists', 'cypher-artists', true)
on conflict (id) do nothing;

drop policy if exists "Public read cypher artist images" on storage.objects;
create policy "Public read cypher artist images"
  on storage.objects for select using (bucket_id = 'cypher-artists');