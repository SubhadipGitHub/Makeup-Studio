-- 0014: booking operations. Tracks every booking from the first enquiry to closure and review.
--
-- 1. Journey. Enquiry status changes are now kept (enquiry_status_history, back-filled from the
--    audit log). Bookings gain review_requested_at and closed_at: a completed or cancelled booking
--    is closed once the money, tasks and supplies are settled. No new booking status, so the
--    lifecycle and the client emails are unchanged.
-- 2. Tasks with an assignee and a due date, on a booking, an enquiry or on their own. Standard
--    tasks come from task_templates when a booking is created; their due dates follow the event
--    date, and the ones with a "done when" rule tick themselves off (artist assigned, advance paid,
--    paid in full, supplies bought, review requested, closed).
-- 3. Payment schedule (booking_payments): advance, instalments and balance with due dates.
--    Paid advance rows drive the booking's advance fields and its move to "Advance received", so
--    record_deposit and the schedule always agree.
-- 4. Procurement and cost planning: a supplies catalogue and planned against actual costs per
--    booking, with a shopping list across upcoming bookings.
-- 5. Reminders: a daily email to each team member with their tasks due, payments due and
--    supplies to buy (Edge Function notify-digest, scheduled by pg_cron), plus dashboard counts.
--
-- Per-deployment setup (values differ per project, so not in this migration):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-digest', 'notify_digest_url');

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
insert into public.role_permissions(role, area, level) values
  ('super_admin', 'tasks', 'F'), ('business_owner', 'tasks', 'F'), ('studio_manager', 'tasks', 'F'),
  ('makeup_artist', 'tasks', 'O'), ('inventory_manager', 'tasks', 'O'), ('content_manager', 'tasks', 'O'),
  ('super_admin', 'payments', 'F'), ('business_owner', 'payments', 'F'), ('studio_manager', 'payments', 'E'),
  ('makeup_artist', 'payments', '-'), ('inventory_manager', 'payments', '-'), ('content_manager', 'payments', '-'),
  ('super_admin', 'procurement', 'F'), ('business_owner', 'procurement', 'F'), ('studio_manager', 'procurement', 'E'),
  ('makeup_artist', 'procurement', 'O'), ('inventory_manager', 'procurement', 'F'), ('content_manager', 'procurement', '-')
on conflict (role, area) do nothing;

-- The studio's calendar day (dates in the admin are Indian dates).
create or replace function public.studio_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Team members' names for assignee pickers (staff rows themselves stay private to Team & access).
create or replace function public.staff_directory() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(nullif(trim(s.name), ''), split_part(s.email, '@', 1))
  from public.staff s
  where public.is_staff() and s.active and cardinality(s.roles) > 0
  order by 2
$$;
revoke execute on function public.staff_directory() from public, anon;
grant execute on function public.staff_directory() to authenticated;

-- A given team member's level in an area (for the daily email, which runs without a session).
create or replace function public.staff_level(p_staff uuid, p_area text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(max(case rp.level when 'F' then 4 when 'E' then 3 when 'V' then 2 when 'O' then 1 else 0 end), 0)
  from public.staff s join public.role_permissions rp on rp.role = any(s.roles) and rp.area = p_area
  where s.id = p_staff and s.active
$$;
revoke execute on function public.staff_level(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Journey
-- ---------------------------------------------------------------------------
create table public.enquiry_status_history (
  id bigserial primary key,
  enquiry_id uuid not null references public.enquiries(id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_by uuid references public.staff(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index enquiry_status_history_idx on public.enquiry_status_history(enquiry_id, changed_at);
alter table public.enquiry_status_history enable row level security;
create policy esh_read on public.enquiry_status_history for select to authenticated using (public.can('enquiries', 2));

create or replace function public.log_enquiry_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or old.status is distinct from new.status then
    insert into public.enquiry_status_history(enquiry_id, from_status, to_status, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status,
            (select id from public.staff where id = auth.uid()));
  end if;
  return new;
end $$;
revoke execute on function public.log_enquiry_status() from public, anon, authenticated;
create trigger trg_log_enquiry_status after insert or update of status on public.enquiries
  for each row execute function public.log_enquiry_status();

-- Back-fill: every enquiry starts as new; later changes come from the audit log where it still has them.
insert into public.enquiry_status_history(enquiry_id, from_status, to_status, changed_at)
select e.id, null, 'new', e.created_at from public.enquiries e;
insert into public.enquiry_status_history(enquiry_id, from_status, to_status, changed_by, changed_at)
select e.id, a.before ->> 'status', a.after ->> 'status', s.id, a.created_at
from public.audit_log a
join public.enquiries e on e.id::text = a.entity_id
left join public.staff s on s.id = a.user_id
where a.entity = 'enquiries' and a.action = 'update'
  and a.after ? 'status' and (a.before ->> 'status') is distinct from (a.after ->> 'status');

alter table public.bookings
  add column if not exists review_requested_at timestamptz,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid references public.staff(id) on delete set null,
  add column if not exists close_note text;

-- ---------------------------------------------------------------------------
-- 2. Tasks
-- ---------------------------------------------------------------------------
create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'general' check (kind in ('general', 'prep', 'payment', 'procurement', 'review')),
  anchor text not null default 'event' check (anchor in ('event', 'booking')),
  offset_days int not null default 0 check (offset_days between -365 and 365),
  done_when text check (done_when in ('artist_assigned', 'advance_paid', 'paid_in_full', 'supplies_ready', 'review_requested', 'closed')),
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete cascade,
  enquiry_id uuid references public.enquiries(id) on delete cascade,
  template_id uuid references public.task_templates(id) on delete set null,
  title text not null check (length(trim(title)) > 0),
  notes text,
  kind text not null default 'general' check (kind in ('general', 'prep', 'payment', 'procurement', 'review')),
  assignee uuid references public.staff(id) on delete set null,
  due_date date,
  done_when text check (done_when in ('artist_assigned', 'advance_paid', 'paid_in_full', 'supplies_ready', 'review_requested', 'closed')),
  status text not null default 'open' check (status in ('open', 'done', 'skipped')),
  done_at timestamptz,
  done_by uuid references public.staff(id) on delete set null,
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_booking_idx on public.tasks(booking_id);
create index tasks_enquiry_idx on public.tasks(enquiry_id);
create index tasks_open_idx on public.tasks(assignee, due_date) where status = 'open';
create unique index tasks_template_once on public.tasks(booking_id, template_id) where template_id is not null;

-- Keeps done_at/done_by and created_by right however a task is changed.
create or replace function public.tasks_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select id from public.staff where id = auth.uid());
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, v_me);
  else
    new.updated_at := now();
  end if;
  if new.status = 'open' then
    new.done_at := null; new.done_by := null;
  elsif tg_op = 'INSERT' or old.status is distinct from new.status then
    new.done_at := now(); new.done_by := v_me;
  end if;
  return new;
end $$;
revoke execute on function public.tasks_before_write() from public, anon, authenticated;
create trigger trg_tasks_before_write before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

alter table public.task_templates enable row level security;
create policy task_templates_read on public.task_templates for select to authenticated using (public.is_staff());
create policy task_templates_write on public.task_templates for all to authenticated
  using (public.can('tasks', 3)) with check (public.can('tasks', 3));

alter table public.tasks enable row level security;
create policy tasks_read on public.tasks for select to authenticated using (
  public.can('tasks', 2) or (public.can('tasks', 1) and assignee = auth.uid()));
create policy tasks_insert on public.tasks for insert to authenticated with check (public.can('tasks', 3));
create policy tasks_update on public.tasks for update to authenticated using (public.can('tasks', 3)) with check (public.can('tasks', 3));
create policy tasks_delete on public.tasks for delete to authenticated using (public.can('tasks', 3));

-- Tick or reopen a task: managers, or the person it is assigned to.
create or replace function public.set_task_status(p_task uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_status not in ('open', 'done', 'skipped') then raise exception 'Invalid task status'; end if;
  update public.tasks set status = p_status
  where id = p_task and (public.can('tasks', 3) or (public.can('tasks', 1) and assignee = auth.uid()));
  if not found then raise exception 'Not allowed'; end if;
end $$;
revoke execute on function public.set_task_status(uuid, text) from public, anon;
grant execute on function public.set_task_status(uuid, text) to authenticated;

-- Standard tasks a new booking starts with. Generic and editable under Task templates.
insert into public.task_templates(title, kind, anchor, offset_days, done_when, sort) values
  ('Assign an artist', 'general', 'booking', 2, 'artist_assigned', 10),
  ('Collect the advance', 'payment', 'booking', 3, 'advance_paid', 20),
  ('Confirm looks, timings and venue with the client', 'prep', 'event', -10, null, 30),
  ('Buy products and supplies', 'procurement', 'event', -3, 'supplies_ready', 40),
  ('Pack the kit', 'prep', 'event', -1, null, 50),
  ('Collect the balance', 'payment', 'event', 0, 'paid_in_full', 60),
  ('Ask the client for a review', 'review', 'event', 1, 'review_requested', 70),
  ('Close the booking', 'general', 'event', 7, 'closed', 80);

-- ---------------------------------------------------------------------------
-- 3. Payment schedule
-- ---------------------------------------------------------------------------
create table public.booking_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  kind text not null default 'instalment' check (kind in ('advance', 'instalment', 'balance', 'other')),
  label text,
  amount numeric(12,2) not null check (amount > 0),
  due_date date,
  status text not null default 'due' check (status in ('due', 'paid', 'waived')),
  paid_at timestamptz,
  method text check (method in ('cash', 'upi', 'bank', 'card', 'online', 'offline', 'other')),
  reference text,
  notes text,
  reminded_at timestamptz,
  created_by uuid references public.staff(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_payments_paid_has_date check (status <> 'paid' or paid_at is not null)
);
create index booking_payments_booking_idx on public.booking_payments(booking_id);
create index booking_payments_due_idx on public.booking_payments(due_date) where status = 'due';

alter table public.booking_payments enable row level security;
create policy payments_read on public.booking_payments for select to authenticated using (public.can('payments', 2));
create policy payments_insert on public.booking_payments for insert to authenticated with check (public.can('payments', 3));
create policy payments_update on public.booking_payments for update to authenticated using (public.can('payments', 3)) with check (public.can('payments', 3));
create policy payments_delete on public.booking_payments for delete to authenticated using (public.can('payments', 4));

-- What the client owes: the quote less everything received.
create or replace function public.booking_balance(p_booking uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(b.quoted_amount, 0)
       - coalesce((select sum(p.amount) from public.booking_payments p where p.booking_id = b.id and p.status = 'paid'), 0)
  from public.bookings b where b.id = p_booking
$$;
revoke execute on function public.booking_balance(uuid) from public, anon, authenticated;

-- Paid advance rows are the record of the advance: keep the booking's advance fields in step, and
-- move a confirmed booking to "Advance received" the first time (which emails the client as before).
create or replace function public.sync_booking_advance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := coalesce((to_jsonb(new) ->> 'booking_id')::uuid, (to_jsonb(old) ->> 'booking_id')::uuid);
  v_b public.bookings; v_sum numeric; v_first timestamptz; v_online boolean;
begin
  if coalesce(to_jsonb(new) ->> 'kind', '') <> 'advance' and coalesce(to_jsonb(old) ->> 'kind', '') <> 'advance' then return null; end if;
  select * into v_b from public.bookings where id = v_id for update;
  if not found or v_b.deposit_status = 'refunded' then return null; end if;
  select coalesce(sum(amount), 0), min(paid_at), coalesce(bool_or(method = 'online'), false)
    into v_sum, v_first, v_online
  from public.booking_payments where booking_id = v_id and kind = 'advance' and status = 'paid';
  if v_sum > 0 and v_b.status = 'approved' then raise exception 'Confirm the booking before recording the advance'; end if;
  -- An advance recorded before the schedule existed has no row; leave it alone unless a paid row was undone.
  if v_sum = 0 and coalesce(to_jsonb(old) ->> 'status', '') <> 'paid' then return null; end if;
  update public.bookings set
    deposit_status = case when v_sum > 0 then 'received' else 'none' end,
    deposit_amount = nullif(v_sum, 0),
    deposit_received_at = v_first,
    deposit_method = case when v_sum > 0 then case when v_online then 'online' else 'offline' end end
  where id = v_id;
  if v_sum > 0 and v_b.status in ('confirmed', 'artist_assigned') and not exists (
       select 1 from public.booking_status_history where booking_id = v_id and to_status = 'deposit_received') then
    perform public.change_booking_status(v_id, 'deposit_received', coalesce(nullif(trim(to_jsonb(new) ->> 'notes'), ''), 'Advance received'));
  end if;
  return null;
end $$;
revoke execute on function public.sync_booking_advance() from public, anon, authenticated;
create trigger trg_sync_booking_advance after insert or update or delete on public.booking_payments
  for each row execute function public.sync_booking_advance();

-- "Record advance" now writes to the schedule: it pays the first due advance row, or adds a paid one.
create or replace function public.record_deposit(p_booking uuid, p_amount numeric, p_method text, p_note text default null)
returns public.bookings
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings; v_pay uuid;
begin
  if not public.can('deposits', 3) then raise exception 'Not allowed'; end if;
  if p_method is not null and p_method not in ('offline', 'online') then raise exception 'Invalid method'; end if;
  select * into v_b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_b.status not in ('confirmed', 'artist_assigned', 'deposit_received', 'rescheduled') then
    raise exception 'Record the advance after the booking is confirmed';
  end if;
  if coalesce(p_amount, 0) > 0 then
    select id into v_pay from public.booking_payments
    where booking_id = p_booking and kind = 'advance' and status = 'due'
    order by due_date nulls last, created_at limit 1;
    if v_pay is not null then
      update public.booking_payments set status = 'paid', amount = p_amount, method = p_method, paid_at = now(),
        notes = coalesce(p_note, notes)
      where id = v_pay;
    else
      insert into public.booking_payments(booking_id, kind, label, amount, due_date, status, paid_at, method, notes)
      values (p_booking, 'advance', 'Advance', p_amount, public.studio_today(), 'paid', now(), p_method, p_note);
    end if;
  else
    update public.bookings set deposit_status = 'received', deposit_amount = null, deposit_method = p_method,
      deposit_received_at = now() where id = p_booking;
    if v_b.status in ('confirmed', 'artist_assigned') and not exists (
         select 1 from public.booking_status_history where booking_id = p_booking and to_status = 'deposit_received') then
      perform public.change_booking_status(p_booking, 'deposit_received', coalesce(p_note, 'Advance received'));
    end if;
  end if;
  select * into v_b from public.bookings where id = p_booking;
  return v_b;
end $$;

-- Advances recorded before this migration become paid advance rows.
insert into public.booking_payments(booking_id, kind, label, amount, due_date, status, paid_at, method, created_by)
select b.id, 'advance', 'Advance', b.deposit_amount, coalesce(b.deposit_received_at, b.updated_at)::date, 'paid',
       coalesce(b.deposit_received_at, b.updated_at), b.deposit_method, null
from public.bookings b
where b.deposit_status = 'received' and coalesce(b.deposit_amount, 0) > 0
  and not exists (select 1 from public.booking_payments p where p.booking_id = b.id);

-- ---------------------------------------------------------------------------
-- 4. Procurement and costs
-- ---------------------------------------------------------------------------
create table public.supply_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  category text not null default 'makeup_products'
    check (category in ('makeup_products', 'hair', 'accessories', 'travel', 'assistant', 'food', 'misc')),
  unit text,
  default_cost numeric(12,2) check (default_cost >= 0),
  vendor text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.booking_costs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  category text not null default 'makeup_products'
    check (category in ('makeup_products', 'hair', 'accessories', 'travel', 'assistant', 'food', 'misc')),
  description text not null check (length(trim(description)) > 0),
  supply_item_id uuid references public.supply_items(id) on delete set null,
  vendor text,
  qty numeric(10,2) not null default 1 check (qty > 0),
  unit_cost numeric(12,2) check (unit_cost >= 0),
  actual_cost numeric(12,2) check (actual_cost >= 0),
  status text not null default 'to_buy' check (status in ('to_buy', 'ordered', 'bought', 'not_needed')),
  needed_by date,
  notes text,
  created_by uuid references public.staff(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index booking_costs_booking_idx on public.booking_costs(booking_id);
create index booking_costs_open_idx on public.booking_costs(needed_by) where status in ('to_buy', 'ordered');

alter table public.supply_items enable row level security;
create policy supply_items_read on public.supply_items for select to authenticated using (public.is_staff());
create policy supply_items_write on public.supply_items for all to authenticated
  using (public.can('procurement', 3)) with check (public.can('procurement', 3));

alter table public.booking_costs enable row level security;
create policy costs_read on public.booking_costs for select to authenticated using (
  public.can('procurement', 2) or (public.can('procurement', 1) and public.is_assigned_artist(booking_id)));
create policy costs_insert on public.booking_costs for insert to authenticated with check (public.can('procurement', 3));
create policy costs_update on public.booking_costs for update to authenticated using (public.can('procurement', 3)) with check (public.can('procurement', 3));
create policy costs_delete on public.booking_costs for delete to authenticated using (public.can('procurement', 3));

-- ---------------------------------------------------------------------------
-- Automatic task progress
-- ---------------------------------------------------------------------------
-- Ticks off open tasks whose "done when" rule now holds for this booking.
create or replace function public.refresh_auto_tasks(p_booking uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking;
  if not found then return; end if;
  update public.tasks t set status = 'done'
  where t.booking_id = p_booking and t.status = 'open' and t.done_when is not null and (
       (t.done_when = 'artist_assigned' and exists (select 1 from public.booking_artists ba where ba.booking_id = p_booking))
    or (t.done_when = 'advance_paid' and v_b.deposit_status = 'received')
    or (t.done_when = 'paid_in_full' and coalesce(v_b.quoted_amount, 0) > 0 and public.booking_balance(p_booking) <= 0)
    or (t.done_when = 'supplies_ready' and exists (select 1 from public.booking_costs c where c.booking_id = p_booking)
        and not exists (select 1 from public.booking_costs c where c.booking_id = p_booking and c.status in ('to_buy', 'ordered')))
    or (t.done_when = 'review_requested' and (v_b.review_requested_at is not null
        or exists (select 1 from public.reviews r where r.booking_id = p_booking)))
    or (t.done_when = 'closed' and v_b.closed_at is not null)
  );
end $$;
revoke execute on function public.refresh_auto_tasks(uuid) from public, anon, authenticated;

create or replace function public.trg_refresh_auto_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if tg_table_name = 'bookings' then v_id := new.id;
  else v_id := coalesce((to_jsonb(new) ->> 'booking_id')::uuid, (to_jsonb(old) ->> 'booking_id')::uuid);
  end if;
  if v_id is not null then perform public.refresh_auto_tasks(v_id); end if;
  return null;
end $$;
revoke execute on function public.trg_refresh_auto_tasks() from public, anon, authenticated;

create trigger trg_auto_tasks_artists after insert on public.booking_artists
  for each row execute function public.trg_refresh_auto_tasks();
create trigger trg_auto_tasks_payments after insert or update or delete on public.booking_payments
  for each row execute function public.trg_refresh_auto_tasks();
create trigger trg_auto_tasks_costs after insert or update or delete on public.booking_costs
  for each row execute function public.trg_refresh_auto_tasks();
create trigger trg_auto_tasks_reviews after insert on public.reviews
  for each row execute function public.trg_refresh_auto_tasks();
create trigger trg_auto_tasks_bookings after update of deposit_status, quoted_amount, review_requested_at, closed_at on public.bookings
  for each row execute function public.trg_refresh_auto_tasks();

-- Adds the standard tasks a booking does not have yet. Returns how many were added.
create or replace function public.generate_booking_tasks(p_booking uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings; v_n int; v_me uuid := (select id from public.staff where id = auth.uid());
begin
  select * into v_b from public.bookings where id = p_booking;
  if not found or v_b.status = 'cancelled' or v_b.closed_at is not null then return 0; end if;
  insert into public.tasks(booking_id, template_id, title, kind, due_date, done_when, assignee, created_by)
  select v_b.id, t.id, t.title, t.kind,
         case when t.anchor = 'booking' then (v_b.created_at at time zone 'Asia/Kolkata')::date + t.offset_days
              else v_b.event_date + t.offset_days end,
         t.done_when, v_me, v_me
  from public.task_templates t
  where t.active
  order by t.sort
  on conflict (booking_id, template_id) where template_id is not null do nothing;
  get diagnostics v_n = row_count;
  perform public.refresh_auto_tasks(p_booking);
  return v_n;
end $$;
revoke execute on function public.generate_booking_tasks(uuid) from public, anon, authenticated;

-- ADMIN: "Add standard tasks" on a booking that does not have them.
create or replace function public.add_standard_tasks(p_booking uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('tasks', 3) then raise exception 'Not allowed'; end if;
  return public.generate_booking_tasks(p_booking);
end $$;
revoke execute on function public.add_standard_tasks(uuid) from public, anon;
grant execute on function public.add_standard_tasks(uuid) to authenticated;

-- Bookings: standard tasks on creation; due dates follow a new event date; cancelling skips the
-- open tasks and waives what was still due.
create or replace function public.booking_ops_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.generate_booking_tasks(new.id);
    return null;
  end if;
  if new.event_date is distinct from old.event_date and new.event_date is not null then
    update public.tasks t set due_date = new.event_date + tt.offset_days
    from public.task_templates tt
    where t.booking_id = new.id and t.template_id = tt.id and tt.anchor = 'event' and t.status = 'open';
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.tasks set status = 'skipped' where booking_id = new.id and status = 'open';
    update public.booking_payments set status = 'waived', notes = coalesce(notes, 'Booking cancelled')
    where booking_id = new.id and status = 'due';
  end if;
  return null;
end $$;
revoke execute on function public.booking_ops_after_write() from public, anon, authenticated;
create trigger trg_booking_ops after insert or update of event_date, status on public.bookings
  for each row execute function public.booking_ops_after_write();

-- Existing open bookings get the standard tasks too.
select public.generate_booking_tasks(b.id) from public.bookings b where b.status <> 'cancelled';

-- ---------------------------------------------------------------------------
-- Review request and closure
-- ---------------------------------------------------------------------------
create or replace function public.mark_review_requested(p_booking uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('bookings', 3) then raise exception 'Not allowed'; end if;
  update public.bookings set review_requested_at = now() where id = p_booking and status = 'completed';
  if not found then raise exception 'Ask for a review once the booking is completed'; end if;
end $$;
revoke execute on function public.mark_review_requested(uuid) from public, anon;
grant execute on function public.mark_review_requested(uuid) to authenticated;

-- Closes a completed or cancelled booking. Without p_force it only lists what is still open.
create or replace function public.close_booking(p_booking uuid, p_note text default null, p_force boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_b public.bookings; v_issues jsonb := '[]'::jsonb; v_n int; v_bal numeric;
begin
  if not public.can('bookings', 3) then raise exception 'Not allowed'; end if;
  select * into v_b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_b.closed_at is not null then raise exception 'This booking is already closed'; end if;
  if v_b.status not in ('completed', 'cancelled') then raise exception 'Mark the booking completed, or cancel it, before closing it'; end if;

  if v_b.status = 'completed' then
    v_bal := public.booking_balance(p_booking);
    if v_bal > 0 then v_issues := v_issues || jsonb_build_object('code', 'balance', 'amount', v_bal); end if;
    if v_b.review_requested_at is null and not exists (select 1 from public.reviews r where r.booking_id = p_booking) then
      v_issues := v_issues || jsonb_build_object('code', 'review');
    end if;
    select count(*) into v_n from public.booking_costs where booking_id = p_booking and status in ('to_buy', 'ordered');
    if v_n > 0 then v_issues := v_issues || jsonb_build_object('code', 'supplies', 'count', v_n); end if;
    select count(*) into v_n from public.booking_costs where booking_id = p_booking and status = 'bought' and actual_cost is null;
    if v_n > 0 then v_issues := v_issues || jsonb_build_object('code', 'actuals', 'count', v_n); end if;
  else
    select count(*) into v_n from public.refunds where booking_id = p_booking and status = 'pending';
    if v_n > 0 then v_issues := v_issues || jsonb_build_object('code', 'refund', 'count', v_n); end if;
  end if;
  select count(*) into v_n from public.tasks where booking_id = p_booking and status = 'open' and done_when is distinct from 'closed';
  if v_n > 0 then v_issues := v_issues || jsonb_build_object('code', 'tasks', 'count', v_n); end if;

  if jsonb_array_length(v_issues) > 0 and not p_force then
    return jsonb_build_object('closed', false, 'issues', v_issues);
  end if;
  update public.tasks set status = 'skipped'
  where booking_id = p_booking and status = 'open' and done_when is distinct from 'closed';
  update public.bookings set closed_at = now(), closed_by = (select id from public.staff where id = auth.uid()),
    close_note = nullif(trim(p_note), '')
  where id = p_booking;
  return jsonb_build_object('closed', true, 'issues', v_issues);
end $$;
revoke execute on function public.close_booking(uuid, text, boolean) from public, anon;
grant execute on function public.close_booking(uuid, text, boolean) to authenticated;

create or replace function public.reopen_booking(p_booking uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.can('bookings', 3) then raise exception 'Not allowed'; end if;
  update public.bookings set closed_at = null, closed_by = null where id = p_booking and closed_at is not null;
  if not found then raise exception 'This booking is not closed'; end if;
  update public.tasks set status = 'open' where booking_id = p_booking and done_when = 'closed' and status = 'done';
end $$;
revoke execute on function public.reopen_booking(uuid) from public, anon;
grant execute on function public.reopen_booking(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- updated_at and audit
-- ---------------------------------------------------------------------------
create trigger trg_touch_task_templates before update on public.task_templates for each row execute function public.touch_updated_at();
create trigger trg_touch_booking_payments before update on public.booking_payments for each row execute function public.touch_updated_at();
create trigger trg_touch_supply_items before update on public.supply_items for each row execute function public.touch_updated_at();
create trigger trg_touch_booking_costs before update on public.booking_costs for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['task_templates', 'tasks', 'booking_payments', 'supply_items', 'booking_costs'] loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Reminders
-- ---------------------------------------------------------------------------
alter table public.staff add column if not exists notify_daily_digest boolean not null default true;

-- One daily email per person: the Edge Function claims this key before sending.
alter table public.notifications add column if not exists dedupe_key text;
create unique index if not exists notifications_dedupe_once on public.notifications(dedupe_key) where dedupe_key is not null;

-- What each team member should hear about today. Bookings are named by reference only.
create or replace function public.ops_digest() returns jsonb
language sql stable security definer set search_path = '' as $$
  with d as (select public.studio_today() as today),
  people as (
    select s.id, s.email, coalesce(nullif(trim(s.name), ''), split_part(s.email, '@', 1)) as name,
      public.staff_level(s.id, 'tasks') as lt, public.staff_level(s.id, 'payments') as lp,
      public.staff_level(s.id, 'procurement') as lc
    from public.staff s
    where s.active and s.notify_daily_digest and coalesce(s.email, '') <> '' and cardinality(s.roles) > 0
  ),
  live as (select b.id, b.reference, b.event_date from public.bookings b where b.status <> 'cancelled' and b.closed_at is null)
  select coalesce(jsonb_agg(x) filter (where jsonb_array_length(x -> 'tasks') + jsonb_array_length(x -> 'payments')
                                         + jsonb_array_length(x -> 'supplies') > 0), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'staff_id', p.id, 'email', p.email, 'name', p.name, 'date', d.today,
      'tasks', coalesce((
        select jsonb_agg(jsonb_build_object('title', t.title, 'due', t.due_date, 'booking_id', t.booking_id,
                 'enquiry_id', t.enquiry_id, 'ref', coalesce(lb.reference, e.reference), 'unassigned', t.assignee is null)
               order by t.due_date, t.title)
        from public.tasks t
        left join live lb on lb.id = t.booking_id
        left join public.enquiries e on e.id = t.enquiry_id
        where t.status = 'open' and t.due_date <= d.today + 1
          and (t.booking_id is null or lb.id is not null)
          and (t.assignee = p.id or (t.assignee is null and p.lt >= 3))
          and p.lt >= 1), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object('label', coalesce(bp.label, initcap(bp.kind)), 'amount', bp.amount, 'due', bp.due_date,
                 'booking_id', lb.id, 'ref', lb.reference) order by bp.due_date)
        from public.booking_payments bp join live lb on lb.id = bp.booking_id
        where p.lp >= 2 and bp.status = 'due' and bp.due_date <= d.today + 3), '[]'::jsonb),
      'supplies', coalesce((
        select jsonb_agg(jsonb_build_object('item', c.description, 'qty', c.qty, 'status', c.status, 'needed_by', c.needed_by,
                 'booking_id', lb.id, 'ref', lb.reference) order by c.needed_by, c.description)
        from public.booking_costs c join live lb on lb.id = c.booking_id
        where p.lc >= 2 and c.status in ('to_buy', 'ordered') and c.needed_by <= d.today + 3), '[]'::jsonb)
    ) as x
    from people p cross join d
  ) q
$$;
revoke execute on function public.ops_digest() from public, anon, authenticated;
grant execute on function public.ops_digest() to service_role;

create or replace function public.queue_ops_digest() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_digest_url' limit 1;
  if coalesce(v_url, '') = '' then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json'), timeout_milliseconds := 30000);
end $$;
revoke execute on function public.queue_ops_digest() from public, anon, authenticated;

-- 02:17 UTC = 07:47 in India.
select cron.schedule('ops-digest', '17 2 * * *', 'select public.queue_ops_digest()');

-- ---------------------------------------------------------------------------
-- Dashboard counts
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_today date := public.studio_today();
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  v := jsonb_build_object(
    'new_enquiries', (select count(*) from public.enquiries where status = 'new'),
    'open_enquiries', (select count(*) from public.enquiries where status in ('new', 'contacted', 'quoted', 'waiting')),
    'enquiries_30d', (select count(*) from public.enquiries where created_at > now() - interval '30 days'),
    'upcoming_bookings', (select count(*) from public.bookings where status not in ('cancelled', 'completed') and event_date >= current_date),
    'awaiting_advance', (select count(*) from public.bookings where status in ('confirmed', 'artist_assigned') and deposit_status = 'none'),
    'unassigned', (select count(*) from public.bookings b where status in ('confirmed', 'deposit_received')
                    and not exists (select 1 from public.booking_artists ba where ba.booking_id = b.id)),
    'pending_reviews', (select count(*) from public.reviews where state = 'pending'),
    'items_needing_review', (select (select count(*) from public.services where needs_review)
                                  + (select count(*) from public.package_templates where needs_review)
                                  + (select count(*) from public.options where needs_review)
                                  + (select count(*) from public.faqs where needs_review)
                                  + (select count(*) from public.content_pages where needs_review)),
    'my_tasks_due', (select count(*) from public.tasks t left join public.bookings b on b.id = t.booking_id
                     where t.status = 'open' and t.assignee = auth.uid() and t.due_date <= v_today
                       and (b.id is null or (b.status <> 'cancelled' and b.closed_at is null)))
  );
  if public.can('tasks', 2) then
    v := v || jsonb_build_object('tasks_overdue', (select count(*) from public.tasks t left join public.bookings b on b.id = t.booking_id
      where t.status = 'open' and t.due_date < v_today and (b.id is null or (b.status <> 'cancelled' and b.closed_at is null))));
  end if;
  if public.can('bookings', 2) then
    v := v || jsonb_build_object('to_close', (select count(*) from public.bookings where status in ('completed', 'cancelled') and closed_at is null));
  end if;
  if public.can('payments', 2) then
    v := v || jsonb_build_object(
      'payments_overdue', (select count(*) from public.booking_payments p join public.bookings b on b.id = p.booking_id
        where p.status = 'due' and p.due_date < v_today and b.status <> 'cancelled' and b.closed_at is null),
      'payments_due_week', (select coalesce(sum(p.amount), 0) from public.booking_payments p join public.bookings b on b.id = p.booking_id
        where p.status = 'due' and p.due_date between v_today and v_today + 7 and b.status <> 'cancelled' and b.closed_at is null));
  end if;
  if public.can('procurement', 2) then
    v := v || jsonb_build_object('supplies_to_buy', (select count(*) from public.booking_costs c join public.bookings b on b.id = c.booking_id
      where c.status = 'to_buy' and b.status <> 'cancelled' and b.closed_at is null and coalesce(c.needed_by, b.event_date) <= v_today + 7));
  end if;
  if public.can('reports', 2) then
    v := v || jsonb_build_object(
      'advance_received_month', (select coalesce(sum(deposit_amount), 0) from public.bookings
                                  where deposit_received_at >= date_trunc('month', now())),
      'quoted_by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'amount', amt) order by m) from (
          select to_char(date_trunc('month', event_date), 'YYYY-MM') m, sum(coalesce(quoted_amount, 0)) amt
          from public.bookings where status not in ('cancelled') and event_date >= date_trunc('month', now()) - interval '5 months'
            and event_date < date_trunc('month', now()) + interval '7 months'
          group by 1) q), '[]'::jsonb)
    );
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Privacy (see 0013): the new free-text fields are erased with the client and exported on request.
-- ---------------------------------------------------------------------------
create or replace function public.erase_customer_data(p_customer uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_enq uuid[]; v_bk uuid[];
begin
  select coalesce(array_agg(id), '{}') into v_enq from public.enquiries where customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_bk from public.bookings where customer_id = p_customer;

  update public.enquiries set message = null, venue = null, area = null, package_summary = null, utm = null,
    internal_notes = null, close_reason = null, preferred_time = null
  where id = any(v_enq);
  update public.bookings set location = null, notes = null, snapshot = null, cancellation_reason = null, close_note = null
  where id = any(v_bk);
  update public.booking_status_history set note = null where booking_id = any(v_bk) and note is not null;
  update public.refunds set reason = null where booking_id = any(v_bk) and reason is not null;
  update public.tasks set notes = null where (booking_id = any(v_bk) or enquiry_id = any(v_enq)) and notes is not null;
  update public.booking_payments set reference = null, notes = null where booking_id = any(v_bk) and (reference is not null or notes is not null);
  update public.booking_costs set notes = null where booking_id = any(v_bk) and notes is not null;
  update public.notifications set recipient = null, payload = null
  where enquiry_id = any(v_enq) or booking_id = any(v_bk);
  delete from public.reviews where customer_id = p_customer;
  delete from public.saved_packages where customer_id = p_customer;
  delete from public.invoices where customer_id = p_customer and status = 'draft';
  delete from public.customers where id = p_customer;
end $$;
revoke execute on function public.erase_customer_data(uuid) from public, anon, authenticated;

create or replace function public.customer_data_export(p_customer uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.can('customers', 4) then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'exported_at', now(),
    'client', to_jsonb(c) - 'phone_norm' - 'account_id',
    'enquiries', coalesce((select jsonb_agg(to_jsonb(e) - 'assigned_to' order by e.created_at) from public.enquiries e where e.customer_id = c.id), '[]'::jsonb),
    'bookings', coalesce((select jsonb_agg(to_jsonb(b) - 'closed_by' order by b.created_at) from public.bookings b where b.customer_id = c.id), '[]'::jsonb),
    'booking_history', coalesce((select jsonb_agg(jsonb_build_object('booking', b.reference, 'from', h.from_status, 'to', h.to_status,
        'old_date', h.old_date, 'new_date', h.new_date, 'at', h.changed_at, 'note', h.note) order by h.changed_at)
      from public.booking_status_history h join public.bookings b on b.id = h.booking_id where b.customer_id = c.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('booking', b.reference, 'kind', p.kind, 'label', p.label,
        'amount', p.amount, 'due', p.due_date, 'status', p.status, 'paid_at', p.paid_at, 'method', p.method, 'reference', p.reference)
        order by p.created_at)
      from public.booking_payments p join public.bookings b on b.id = p.booking_id where b.customer_id = c.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(to_jsonb(r) - 'moderated_by' order by r.created_at) from public.reviews r where r.customer_id = c.id), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('number', i.number, 'status', i.status, 'date', i.issue_date,
        'billed_to', i.recipient, 'lines', i.lines, 'total', i.total) order by i.created_at)
      from public.invoices i where i.customer_id = c.id), '[]'::jsonb),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('channel', n.channel, 'to', n.recipient, 'template', n.template,
        'status', n.status, 'at', coalesce(n.sent_at, n.created_at)) order by n.created_at)
      from public.notifications n
      where n.enquiry_id in (select id from public.enquiries where customer_id = c.id)
         or n.booking_id in (select id from public.bookings where customer_id = c.id)), '[]'::jsonb)
  ) into v
  from public.customers c where c.id = p_customer;
  if v is null then raise exception 'Client not found'; end if;
  insert into public.audit_log(user_id, user_email, action, entity, entity_id)
  select auth.uid(), email, 'export', 'customers', p_customer::text from public.staff where id = auth.uid();
  return v;
end $$;

-- Audit snapshots of the new tables can hold client details, so the one-year log clean-up covers them.
create or replace function public.apply_retention() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_enq int; v_cust int := 0; v_audit int; v_rate int; v_notif int; c uuid;
  v_personal text[] := array['customers', 'enquiries', 'bookings', 'booking_artists', 'refunds', 'reviews',
    'invoices', 'staff', 'artists', 'availability', 'portfolio_items', 'orders', 'tasks', 'booking_payments', 'booking_costs'];
begin
  -- Clients with no enquiry activity for 12 months and no booking or invoice in the last 8 years.
  -- Runs first: clearing enquiry text below touches updated_at, which would make these clients look active.
  for c in
    select cu.id from public.customers cu
    where cu.updated_at < now() - interval '12 months'
      and not exists (select 1 from public.enquiries e where e.customer_id = cu.id and e.updated_at >= now() - interval '12 months')
      and not exists (select 1 from public.bookings b where b.customer_id = cu.id
                      and (coalesce(b.event_date, b.created_at::date) >= (now() - interval '8 years')::date
                           or b.updated_at >= now() - interval '12 months'))
      and not exists (select 1 from public.invoices i where i.customer_id = cu.id
                      and coalesce(i.issue_date, i.created_at::date) >= (now() - interval '8 years')::date)
  loop
    perform public.erase_customer_data(c);
    v_cust := v_cust + 1;
  end loop;

  -- Enquiries that never became a booking: clear their free text after 12 months without activity.
  update public.enquiries e set message = null, venue = null, area = null, package_summary = null, utm = null,
    internal_notes = null, close_reason = null, preferred_time = null
  where e.updated_at < now() - interval '12 months'
    and not exists (select 1 from public.bookings b where b.enquiry_id = e.id)
    and (e.message, e.venue, e.area, e.package_summary, e.utm, e.internal_notes, e.close_reason, e.preferred_time) is distinct from
        (null::text, null::text, null::text, null::jsonb, null::jsonb, null::text, null::text, null::text);
  get diagnostics v_enq = row_count;

  -- Logs: kept one year (Rule 8(3)), then stripped of personal data.
  update public.audit_log set before = null, after = null, ip = null, user_agent = null
  where created_at < now() - interval '1 year' and entity = any(v_personal)
    and (before is not null or after is not null or ip is not null or user_agent is not null);
  get diagnostics v_audit = row_count;
  update public.audit_log set ip = null, user_agent = null
  where created_at < now() - interval '1 year' and (ip is not null or user_agent is not null);
  delete from public.rate_events where at < now() - interval '1 year';
  get diagnostics v_rate = row_count;
  update public.notifications set recipient = null, payload = null
  where created_at < now() - interval '1 year' and (recipient is not null or payload is not null);
  get diagnostics v_notif = row_count;

  return jsonb_build_object('enquiries_cleared', v_enq, 'clients_erased', v_cust, 'audit_rows_cleared', v_audit,
    'rate_events_deleted', v_rate, 'notifications_cleared', v_notif);
end $$;
revoke execute on function public.apply_retention() from public, anon, authenticated;
