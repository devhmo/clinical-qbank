-- Resolve membership from the current verified user and live Auth session.
create function casequire_private.is_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join casequire_private.enrollment e on e.email = lower(u.email)
    join auth.sessions s on s.user_id = u.id
    where u.id = (select auth.uid())
      and s.id = nullif((select auth.jwt())->>'session_id','')::uuid
      and (s.not_after is null or s.not_after > now())
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and (u.banned_until is null or u.banned_until <= now())
  )
$$;
revoke all on function casequire_private.is_member() from public, anon;
grant execute on function casequire_private.is_member() to authenticated;

create function public.casequire_member()
returns boolean language sql stable security invoker set search_path = '' as $$
  select casequire_private.is_member()
$$;
revoke all on function public.casequire_member() from public, anon;
grant execute on function public.casequire_member() to authenticated;

create or replace function casequire_private.apply(operation_id uuid, changes jsonb)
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
  if actor is null or not casequire_private.is_member() then raise exception 'Sign in required' using errcode = '42501'; end if;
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

create or replace function casequire_private.changes(after_revision bigint default 0)
returns table(record_key text, value jsonb, revision bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not casequire_private.is_member() then raise exception 'Sign in required' using errcode = '42501'; end if;
  return query select p.record_key, p.value, p.revision from casequire_private.progress p
    where p.owner_id = (select auth.uid()) and p.revision > after_revision
    order by p.revision limit 100;
end $$;

alter policy "Read own Casequire images" on storage.objects
  using (bucket_id = 'casequire-notes' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select casequire_private.is_member()));
alter policy "Add own Casequire images" on storage.objects
  with check (bucket_id = 'casequire-notes' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select casequire_private.is_member()));
