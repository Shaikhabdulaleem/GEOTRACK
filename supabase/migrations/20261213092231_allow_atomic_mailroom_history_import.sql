-- The browser stages up to a year of Aymakan dates. Keep every staged day in
-- one transaction so stale future aggregates cannot invalidate an earlier
-- partial replacement.
do $$
declare
  v_function regprocedure := 'public.save_mailroom_productivity_month(uuid,jsonb)'::regprocedure;
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(v_function);
  v_updated := replace(
    replace(
      v_definition,
      'jsonb_array_length(p_days) > 31',
      'jsonb_array_length(p_days) > 366'
    ),
    'Monthly import must contain between 1 and 31 daily entries',
    'History import must contain between 1 and 366 daily entries'
  );

  if v_updated = v_definition and position('jsonb_array_length(p_days) > 366' in v_definition) = 0 then
    raise exception 'Could not expand save_mailroom_productivity_month history limit';
  end if;

  if v_updated <> v_definition then
    execute v_updated;
  end if;
end;
$$;

revoke all on function public.save_mailroom_productivity_month(uuid, jsonb) from public, anon;
grant execute on function public.save_mailroom_productivity_month(uuid, jsonb) to authenticated;

comment on function public.save_mailroom_productivity_month(uuid, jsonb) is
  'Atomically replaces up to 366 ordered Mailroom days and validates cumulative backlog after the complete history batch.';

notify pgrst, 'reload schema';
