create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text not null default '/default-pfp.svg',
  created_at timestamptz not null default now()
);

create unique index if not exists profiles_username_ci_idx
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles
  for select
  using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_username text := nullif(btrim(new.raw_user_meta_data ->> 'username'), '');
  profile_avatar_url text := nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), '');
begin
  if profile_username is null then
    profile_username := 'user_' || substring(new.id::text from 1 for 8);
  end if;

  if profile_username !~ '^[A-Za-z0-9_]{3,24}$' then
    raise exception 'Username must be 3–24 letters, numbers, or underscores.';
  end if;

  insert into public.profiles (id, username, avatar_url)
  values (new.id, profile_username, coalesce(profile_avatar_url, '/default-pfp.svg'));

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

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
