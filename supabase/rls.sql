-- Optional defence-in-depth for Supabase deployments.
--
-- Folio enforces ownership in every API route (all queries are scoped by the
-- session's user id). If you ALSO expose these tables through Supabase's
-- PostgREST/Data API, enable RLS so a leaked anon key can't read other users'
-- data. The Prisma connection should use a role that bypasses RLS (the table
-- owner / service role), so the application keeps working unchanged.
--
-- Note: Folio's auth is Better Auth (not Supabase Auth), so auth.uid() is not
-- populated. With no permissive policies below, RLS simply denies all Data API
-- access to these tables — which is what you want when only the Next.js server
-- talks to the database.

alter table public.users              enable row level security;
alter table public.auth_sessions      enable row level security;
alter table public.auth_accounts      enable row level security;
alter table public.auth_verifications enable row level security;
alter table public.books              enable row level security;
alter table public.book_pages         enable row level security;
alter table public.reading_progress   enable row level security;
alter table public.bookmarks          enable row level security;
alter table public.highlights         enable row level security;
alter table public.notes              enable row level security;
alter table public.collections        enable row level security;
alter table public.collection_books   enable row level security;
alter table public.reading_sessions   enable row level security;
alter table public.reading_preferences enable row level security;
alter table public.reading_goals      enable row level security;

-- Storage: keep the bucket private (no public policies). Folio only hands out
-- short-lived presigned URLs generated server-side.
