-- Mailroom consumables setup & daily usage tracking for Cost per Shipment.
-- Combines with employee salaries (payroll) and approved OT cost.

create table if not exists public.mailroom_consumables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null,
  code text not null,
  name text not null,
  unit_cost numeric(12,4) not null default 0 check (unit_cost >= 0),
  billing_basis text not null default 'manual_qty' check (billing_basis in ('per_shipment', 'manual_qty')),
  status public.record_status not null default 'active',
  sort_order integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id)
);

create index if not exists idx_mailroom_consumables_org_branch
  on public.mailroom_consumables (organization_id, branch_id, sort_order);

create table if not exists public.mailroom_daily_consumables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null,
  daily_entry_id uuid not null references public.mailroom_daily_entries(id) on delete cascade,
  consumable_id uuid not null,
  work_date date not null,
  quantity numeric(12,2) not null default 0 check (quantity >= 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (daily_entry_id, consumable_id),
  foreign key (organization_id, branch_id) references public.branches(organization_id, id),
  foreign key (organization_id, consumable_id) references public.mailroom_consumables(organization_id, id) on delete restrict
);

create index if not exists idx_mailroom_daily_consumables_org_date
  on public.mailroom_daily_consumables (organization_id, work_date);

create index if not exists idx_mailroom_daily_consumables_entry
  on public.mailroom_daily_consumables (daily_entry_id);

create index if not exists idx_mailroom_daily_consumables_consumable
  on public.mailroom_daily_consumables (consumable_id);

alter table public.mailroom_consumables enable row level security;
revoke all on table public.mailroom_consumables from public, anon, authenticated;
grant select, insert, update, delete on table public.mailroom_consumables to authenticated;

create policy mailroom_consumables_select on public.mailroom_consumables
  for select to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, false)));

create policy mailroom_consumables_admin_insert on public.mailroom_consumables
  for insert to authenticated
  with check ((select private.can_access_mailroom(organization_id, branch_id, true)));

create policy mailroom_consumables_admin_update on public.mailroom_consumables
  for update to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, true)))
  with check ((select private.can_access_mailroom(organization_id, branch_id, true)));

create policy mailroom_consumables_admin_delete on public.mailroom_consumables
  for delete to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, true)));

alter table public.mailroom_daily_consumables enable row level security;
revoke all on table public.mailroom_daily_consumables from public, anon, authenticated;
grant select, insert, update, delete on table public.mailroom_daily_consumables to authenticated;

create policy mailroom_daily_consumables_select on public.mailroom_daily_consumables
  for select to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, false)));

create policy mailroom_daily_consumables_insert on public.mailroom_daily_consumables
  for insert to authenticated
  with check ((select private.can_access_mailroom(organization_id, branch_id, false)));

create policy mailroom_daily_consumables_update on public.mailroom_daily_consumables
  for update to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, false)))
  with check ((select private.can_access_mailroom(organization_id, branch_id, false)));

create policy mailroom_daily_consumables_delete on public.mailroom_daily_consumables
  for delete to authenticated
  using ((select private.can_access_mailroom(organization_id, branch_id, false)));

create or replace function public.seed_mailroom_consumables(p_organization_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_branch_id uuid;
  v_inserted integer := 0;
begin
  select s.branch_id into v_branch_id
  from public.mailroom_productivity_settings s
  where s.organization_id = p_organization_id
  limit 1;

  if v_branch_id is null then
    select b.id into v_branch_id
    from public.branches b
    join public.departments d
      on d.branch_id = b.id
     and d.organization_id = b.organization_id
    where b.organization_id = p_organization_id
      and b.status::text = 'active'
      and d.name ilike 'Mailroom'
      and d.status::text = 'active'
    limit 1;
  end if;

  if v_branch_id is null then
    return 0;
  end if;

  insert into public.mailroom_consumables (
    organization_id, branch_id, code, name, unit_cost, billing_basis, status, sort_order
  ) values
    (p_organization_id, v_branch_id, 'COURIER_BAG_XS', 'Courier bag – extra small', 0.0500, 'manual_qty', 'active', 1),
    (p_organization_id, v_branch_id, 'COURIER_BAG_SM', 'Courier bag – small', 0.0800, 'manual_qty', 'active', 2),
    (p_organization_id, v_branch_id, 'COURIER_BAG_MD', 'Courier bag – medium', 0.1400, 'manual_qty', 'active', 3),
    (p_organization_id, v_branch_id, 'COURIER_BAG_LG', 'Courier bag – large', 0.3100, 'manual_qty', 'active', 4),
    (p_organization_id, v_branch_id, 'ZEBRA_LABEL_ROLL', 'Zebra label roll (per shipment)', 0.0120, 'per_shipment', 'active', 5)
  on conflict (organization_id, code) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.seed_mailroom_consumables(uuid) from public, anon;
grant execute on function public.seed_mailroom_consumables(uuid) to authenticated;

-- Seed defaults for any organization that already initialized Mailroom productivity.
do $$
declare
  v_org_id uuid;
begin
  for v_org_id in
    select distinct organization_id from public.mailroom_productivity_settings
  loop
    perform public.seed_mailroom_consumables(v_org_id);
  end loop;
end $$;
