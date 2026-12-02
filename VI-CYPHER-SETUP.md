# VI Cypher 2027 — setup (one vote per day, no login)

Fans vote **without Google or IP tracking**. The site creates an anonymous **visitor ID** in the browser; each ID gets **one vote per calendar day (UTC)**. Votes go through Supabase **Edge Functions**.

## 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com).
2. Copy **Project URL** and **anon key** into `config/supabase.config.js`.

## 2. Database

Run **`supabase/vi-cypher-schema.sql`** in the SQL Editor.

If you used an older schema (IP or Google), drop old tables first or use a fresh project:

```sql
drop table if exists public.cypher_votes cascade;
drop table if exists public.cypher_artists cascade;
```

Then run the SQL file again.

**Migrating from IP-based votes** (if `cypher_votes` had `ip_hash` instead of `voter_token`):

```sql
drop table if exists public.cypher_votes cascade;
-- then re-run vi-cypher-schema.sql (vote table section) or full file
```

## 3. Edge Functions

```bash
cd "/Users/jordanpetty/Desktop/Jordan Site"
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set CYPHER_ADMIN_SECRET=your-long-random-password
supabase functions deploy cast-vote
supabase functions deploy cypher-my-vote
supabase functions deploy cypher-nominate
supabase functions deploy cypher-admin
```

You do **not** need `CYPHER_IP_SALT` anymore.

## 4. Admin

Open **`vi-cypher-admin.html`** and enter the same password as `CYPHER_ADMIN_SECRET`.

After changing **`cypher-admin`**, redeploy that function:

```bash
supabase functions deploy cypher-admin
```

Admin can toggle nominations/voting, approve pending rows, **list all submissions**, **delete** duplicates, and **add votes** (1–500 per click) to an artist.

## 5. Fairness note

Visitor ID lives in **localStorage**. Clearing site data or another browser = another vote that day. Good for a fan campaign; not as strict as login. For stricter control, use Google sign-in later.

## Troubleshooting

| Issue | Fix |
|--------|-----|
| Vote fails | Deploy all four Edge Functions |
| `permission denied for table` | Run `supabase/vi-cypher-grants-fix.sql` in SQL Editor |
| Leaderboard empty | Approve artists in admin |
| Yellow banner | Fill `config/supabase.config.js` |