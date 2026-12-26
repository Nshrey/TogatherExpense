-- together. database setup
-- Paste all of this into Supabase > SQL Editor and press Run. Safe to run again.

create table if not exists public.entries (
  user_id     uuid          not null default auth.uid() references auth.users (id) on delete cascade,
  id          text          not null,
  kind        text          not null check (kind in ('A_SPLIT', 'N_SPLIT', 'A_TREAT', 'N_TREAT', 'A_PAY', 'N_PAY')),
  amount      numeric(12,2) not null check (amount > 0),
  description text          not null default '',
  category    text          not null default 'Other',
  date        date          not null,
  created     bigint        not null default 0, -- milliseconds, same as the app uses
  primary key (user_id, id)
);

-- Signed-in users can only see and change their own rows. Everyone else gets nothing.
alter table public.entries enable row level security;
revoke all on public.entries from anon, authenticated;
grant select, insert, update, delete on public.entries to authenticated;

drop policy if exists "own entries only" on public.entries;
create policy "own entries only" on public.entries
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
