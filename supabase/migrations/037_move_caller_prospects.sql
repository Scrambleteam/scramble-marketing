-- Cold callers: admins can move prospects between callers (2026-12-30).
-- INTERNAL ONLY. Nothing here is read by the client portal, client_updates
-- or monthly reports.
--
-- Safe on live data: creates one new table, one function and one trigger.
-- No existing rows are changed.

-- ─── Internal log of every move ─────────────────────────────────────────────
create table if not exists caller_prospect_moves (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  batch_id uuid not null,                 -- one confirmed move or split
  kind text not null check (kind in ('move', 'split')),
  prospect_id uuid references caller_prospects(id) on delete set null,
  business_name text not null,            -- snapshot, survives deletes
  from_caller_id uuid references callers(id) on delete set null,
  from_caller_name text,                  -- null = was unassigned
  to_caller_id uuid references callers(id) on delete set null,
  to_caller_name text,                    -- null = now unassigned
  had_callback boolean not null default false,
  moved_by text not null
);
create index if not exists idx_caller_prospect_moves_created on caller_prospect_moves(created_at desc);
create index if not exists idx_caller_prospect_moves_prospect on caller_prospect_moves(prospect_id, created_at desc);

-- Server-only: RLS on, no policies, no grants for signed-out or signed-in users
alter table caller_prospect_moves enable row level security;
revoke all on table caller_prospect_moves from anon, authenticated;

-- Callers can read their own prospects but never change them (already true:
-- they were only ever granted SELECT). Stated again so it can't drift.
revoke insert, update, delete on table caller_prospects from anon, authenticated;

-- ─── Never assign a prospect to a paused (disabled) caller ──────────────────
create or replace function public.caller_prospect_assignee_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.assigned_caller_id is not null
     and (tg_op = 'INSERT' or new.assigned_caller_id is distinct from old.assigned_caller_id)
     and exists (select 1 from callers c where c.id = new.assigned_caller_id and c.status = 'disabled') then
    raise exception 'Prospects can''t be assigned to a paused caller' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_caller_prospect_assignee on caller_prospects;
create trigger trg_caller_prospect_assignee
  before insert or update of assigned_caller_id on caller_prospects
  for each row execute function public.caller_prospect_assignee_check();

-- ─── Move prospects, all or nothing ─────────────────────────────────────────
-- p_moves: [{ "id": <prospect uuid>, "to": <caller uuid or null> }, ...]
-- Re-checks every rule inside one transaction, so a plan made a moment ago
-- can't move something that has since been booked or called:
--   * signed, booked, linked to a client, or with a live booking or commission: skipped
--   * split only: must still be new with no calls logged
--   * target caller paused or missing: the whole move is refused
-- Only assigned_caller_id changes. Status, notes, callbacks, TPS/CTPS
-- results and call history stay with the prospect; past calls stay credited
-- to whoever made them (call_logs.caller_id is never touched).
create or replace function public.move_caller_prospects(p_moves jsonb, p_actor text, p_kind text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_moved int := 0;
  v_locked int := 0;
  v_not_new int := 0;
  v_unchanged int := 0;
  v_requested int;
  v_found int := 0;
  r record;
begin
  if p_kind not in ('move', 'split') then
    raise exception 'Unknown move kind' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_actor), '') = '' then
    raise exception 'Who is moving these must be recorded' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_moves) <> 'array' then
    raise exception 'Moves must be a list' using errcode = 'P0001';
  end if;

  select count(*) into v_requested from jsonb_to_recordset(p_moves) m(id uuid, "to" uuid);
  if v_requested > 5000 then
    raise exception 'Too many at once' using errcode = 'P0001';
  end if;
  if (select count(*) - count(distinct id) from jsonb_to_recordset(p_moves) m(id uuid, "to" uuid)) > 0 then
    raise exception 'A prospect appears twice in one move' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_moves) m(id uuid, "to" uuid)
    where m."to" is not null and not exists (select 1 from callers c where c.id = m."to" and c.status <> 'disabled')
  ) then
    raise exception 'That caller is paused or no longer exists' using errcode = 'P0001';
  end if;

  for r in
    select p.id, p.business_name, p.assigned_caller_id as from_id, m."to" as to_id, p.status, p.call_count,
           (p.status = 'callback' and p.callback_at is not null) as has_callback,
           (p.status in ('signed', 'booked')
             or p.scramble_user_id is not null
             or exists (select 1 from discovery_bookings b where b.prospect_id = p.id and b.status = 'booked')
             or exists (select 1 from caller_commissions k where k.prospect_id = p.id and k.status <> 'void')) as locked,
           exists (select 1 from call_logs l where l.prospect_id = p.id) as has_calls
    from jsonb_to_recordset(p_moves) m(id uuid, "to" uuid)
    join caller_prospects p on p.id = m.id
    order by p.id
    for update of p
  loop
    v_found := v_found + 1;
    if r.locked then
      v_locked := v_locked + 1;
    elsif p_kind = 'split' and (r.status <> 'new' or r.call_count > 0 or r.has_calls) then
      v_not_new := v_not_new + 1;
    elsif r.from_id is not distinct from r.to_id then
      v_unchanged := v_unchanged + 1;
    else
      update caller_prospects set assigned_caller_id = r.to_id, updated_at = now() where id = r.id;
      insert into caller_prospect_moves (batch_id, kind, prospect_id, business_name, from_caller_id, from_caller_name, to_caller_id, to_caller_name, had_callback, moved_by)
      values (
        v_batch, p_kind, r.id, r.business_name,
        r.from_id, (select name from callers where id = r.from_id),
        r.to_id, (select name from callers where id = r.to_id),
        r.has_callback, p_actor
      );
      v_moved := v_moved + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'batch', v_batch,
    'moved', v_moved,
    'skipped_locked', v_locked,
    'skipped_not_new', v_not_new,
    'unchanged', v_unchanged,
    'not_found', v_requested - v_found
  );
end;
$$;

-- Only the server (service role) may run it
revoke execute on function public.move_caller_prospects(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.move_caller_prospects(jsonb, text, text) to service_role;
revoke execute on function public.caller_prospect_assignee_check() from public, anon, authenticated;
