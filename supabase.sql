create table if not exists public.page_likes (
  page_slug text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (page_slug, user_id)
);

alter table public.page_likes enable row level security;

drop policy if exists "Anyone can see page likes" on public.page_likes;
create policy "Anyone can see page likes"
  on public.page_likes
  for select
  using (true);

drop policy if exists "Users can add their own page likes" on public.page_likes;
create policy "Users can add their own page likes"
  on public.page_likes
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can remove their own page likes" on public.page_likes;
create policy "Users can remove their own page likes"
  on public.page_likes
  for delete
  using (auth.uid() = user_id);
