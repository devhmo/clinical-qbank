-- Account progress is private. The browser can only call the two account-scoped RPCs.
create schema if not exists casequire_private;
revoke all on schema casequire_private from public, anon, authenticated;

create table casequire_private.account_clock (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0
);
create table casequire_private.progress (
  owner_id uuid not null references auth.users(id) on delete cascade,
  record_key text not null,
  value jsonb,
  revision bigint not null,
  primary key (owner_id, record_key),
  unique (owner_id, revision)
);
create table casequire_private.receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  primary key (owner_id, operation_id)
);
alter table casequire_private.account_clock enable row level security;
alter table casequire_private.progress enable row level security;
alter table casequire_private.receipts enable row level security;
revoke all on all tables in schema casequire_private from public, anon, authenticated;

create function casequire_private.apply(operation_id uuid, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  seq bigint;
  change jsonb;
  record_id text;
  parts jsonb;
  old_value jsonb;
  new_value jsonb;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if operation_id is null or jsonb_typeof(changes) is distinct from 'array'
    or jsonb_array_length(changes) not between 1 and 20000 then
    raise exception 'Invalid changes';
  end if;
  insert into casequire_private.account_clock(owner_id) values (actor) on conflict do nothing;
  select revision into seq from casequire_private.account_clock where owner_id = actor for update;
  insert into casequire_private.receipts values (actor, operation_id) on conflict do nothing;
  if not found then return; end if;
  for change in select jsonb_array_elements(changes) loop
    record_id := change->>'key';
    parts := record_id::jsonb;
    if record_id is null or length(record_id) > 1200 or jsonb_typeof(parts) is distinct from 'array'
      or (parts->>0) is null or (parts->>0) not in
      ('session','field','item','flag','bookmark','topic','note','feedback','setting','noteConflict') then
      raise exception 'Invalid progress key';
    end if;
    select value into old_value from casequire_private.progress where owner_id = actor and record_key = record_id;
    new_value := nullif(change->'value','null'::jsonb);
    if old_value is not distinct from new_value then continue; end if;
    -- Simultaneous first attempts in study mode keep the first committed answer.
    if change->>'first' = 'true' and old_value is not null and new_value is not null then continue; end if;
    if parts->>0 = 'field' and parts->>2 = 'studyMs' and new_value < old_value then continue; end if;
    -- Keep the losing note accessible, including when the other edit was a deletion.
    if parts->>0 = 'note' and old_value is not null and old_value is distinct from nullif(change->'before','null'::jsonb) then
      seq := seq + 1;
      insert into casequire_private.progress values
        (actor, jsonb_build_array('noteConflict', operation_id::text, parts->>1)::text, old_value, seq);
    end if;
    seq := seq + 1;
    insert into casequire_private.progress values (actor,record_id,new_value,seq)
      on conflict (owner_id,record_key) do update set value = excluded.value, revision = excluded.revision;
  end loop;
  update casequire_private.account_clock set revision = seq where owner_id = actor;
end $$;

create function casequire_private.changes(after_revision bigint default 0)
returns table(record_key text, value jsonb, revision bigint)
language sql stable security definer set search_path = '' as $$
  select p.record_key, p.value, p.revision from casequire_private.progress p
  where p.owner_id = (select auth.uid()) and p.revision > after_revision
  order by p.revision limit 100
$$;
grant usage on schema casequire_private to authenticated;
revoke all on function casequire_private.apply(uuid,jsonb), casequire_private.changes(bigint) from public, anon;
grant execute on function casequire_private.apply(uuid,jsonb), casequire_private.changes(bigint) to authenticated;
create function public.casequire_apply(operation_id uuid, changes jsonb)
returns void language sql security invoker set search_path = '' as $$
  select casequire_private.apply(operation_id, changes)
$$;
create function public.casequire_changes(after_revision bigint default 0)
returns table(record_key text, value jsonb, revision bigint)
language sql stable security invoker set search_path = '' as $$
  select * from casequire_private.changes(after_revision)
$$;
revoke all on function public.casequire_apply(uuid,jsonb), public.casequire_changes(bigint) from public, anon;
grant execute on function public.casequire_apply(uuid,jsonb), public.casequire_changes(bigint) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('casequire-notes','casequire-notes',false,200000,array['image/jpeg'])
  on conflict(id) do nothing;
create policy "Read own Casequire images" on storage.objects for select to authenticated
  using (bucket_id = 'casequire-notes' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Add own Casequire images" on storage.objects for insert to authenticated
  with check (bucket_id = 'casequire-notes' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Enrollment is by approved email on this dedicated Auth project. Verified users sign in on any device.
create table casequire_private.enrollment (
  email text primary key check (email = lower(trim(email)))
);
alter table casequire_private.enrollment enable row level security;
revoke all on table casequire_private.enrollment from public, anon, authenticated;
create function casequire_private.check_enrollment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from casequire_private.enrollment where email = lower(new.email)) then
    raise exception 'Account enrollment is by invitation.';
  end if;
  return new;
end $$;
revoke all on function casequire_private.check_enrollment() from public, anon, authenticated;
create trigger casequire_approved_signup before insert on auth.users
for each row execute function casequire_private.check_enrollment();
