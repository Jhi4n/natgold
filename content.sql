-- Run in the Supabase SQL editor. Create staff accounts in Authentication first.
create table if not exists public.content_editors (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.content_editors enable row level security;
revoke all on public.content_editors from anon, authenticated;
grant select on public.content_editors to authenticated;
create policy "Editors can check their membership" on public.content_editors
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.site_content (
  id integer primary key check (id = 1),
  revision integer not null default 0,
  data jsonb not null default '{"videos":[],"offers":[],"featured":null}',
  check (jsonb_typeof(data) = 'object')
);
insert into public.site_content (id) values (1) on conflict do nothing;
alter table public.site_content enable row level security;
revoke all on public.site_content from anon, authenticated;
grant select on public.site_content to anon, authenticated;
grant update (data, revision) on public.site_content to authenticated;
create policy "Read public content" on public.site_content for select using (true);
create policy "Staff can publish content" on public.site_content for update to authenticated
  using (exists (select 1 from public.content_editors where user_id = (select auth.uid())))
  with check (exists (select 1 from public.content_editors where user_id = (select auth.uid())));

-- Authorize each staff member with their UUID from Authentication.
-- insert into public.content_editors (user_id) values ('STAFF_USER_UUID');
