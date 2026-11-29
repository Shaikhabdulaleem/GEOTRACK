-- Add per-client default bag/consumable mapping and allow cascading delete on mailroom_daily_consumables.

alter table public.mailroom_clients
  add column if not exists default_consumable_id uuid references public.mailroom_consumables(id) on delete set null;

create index if not exists idx_mailroom_clients_default_consumable
  on public.mailroom_clients (default_consumable_id);

-- Replace ON DELETE RESTRICT with ON DELETE CASCADE on mailroom_daily_consumables so Setup delete works cleanly.
alter table public.mailroom_daily_consumables
  drop constraint if exists mailroom_daily_consumables_organization_id_consumable_id_fkey;

alter table public.mailroom_daily_consumables
  add constraint mailroom_daily_consumables_organization_id_consumable_id_fkey
  foreign key (organization_id, consumable_id)
  references public.mailroom_consumables(organization_id, id)
  on delete cascade;

-- Auto-assign default bags for Barq (small), Urpay & Neoleap (medium); ELM stays null (no bag).
update public.mailroom_clients mc
set default_consumable_id = c.id
from public.mailroom_consumables c
where c.organization_id = mc.organization_id
  and mc.default_consumable_id is null
  and (
    ((mc.code ilike '%BARQ%' or mc.name ilike '%barq%') and c.code = 'COURIER_BAG_SM')
    or ((mc.code ilike '%URPAY%' or mc.name ilike '%urpay%' or mc.code ilike '%NEOLEAP%' or mc.name ilike '%neoleap%') and c.code = 'COURIER_BAG_MD')
  );
