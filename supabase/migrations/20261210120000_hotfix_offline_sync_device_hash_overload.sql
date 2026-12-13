-- Hotfix: restore the offline-sync device-hash contract in production.
--
-- Migration 20261112091104_production_security_hardening_phase1 is recorded in
-- schema_migrations but its objects never landed in prod (history drift). As a
-- result public.offline_attendance_events lacks failure_class / retry_count /
-- last_attempt_at, and the 13-arg (p_geofence_id + p_device_hash, returns jsonb)
-- overload of sync_offline_attendance_event does not exist. Updated Android
-- clients call exactly that overload, so every offline replay fails with
-- PGRST202, exhausts its retries, and the app pins the event in REQUIRES_REVIEW
-- ("administrator review required").
--
-- This migration carries ONLY the pieces prod is missing, lifted verbatim from
-- 20261112091104. All statements are idempotent and safe to re-run. The older
-- sync overloads are left untouched.
alter table public.offline_attendance_events
  add column if not exists failure_class text,
  add column if not exists retry_count integer not null default 0,
  add column if not exists last_attempt_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'offline_attendance_events_failure_class_check'
      and conrelid = 'public.offline_attendance_events'::regclass
  ) then
    alter table public.offline_attendance_events
      add constraint offline_attendance_events_failure_class_check
      check (failure_class is null or failure_class in (
        'retryable', 'permanent', 'review_required', 'reauthentication'
      ));
  end if;
end
$$;

create or replace function public.sync_offline_attendance_event(
  p_local_event_id uuid,
  p_organization_id uuid,
  p_employee_id uuid,
  p_action_type text,
  p_geofence_id uuid,
  p_device_timestamp timestamptz,
  p_original_event_time timestamptz,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters real,
  p_is_mock_location boolean,
  p_geofence_validation text,
  p_device_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.offline_attendance_events%rowtype;
  response jsonb;
  v_disposition text;
  v_reason text;
  v_failure_class text;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not private.is_employee_owner(p_employee_id)
     or not private.employee_belongs_to_org(p_employee_id, p_organization_id) then
    raise exception 'Not authorized to sync offline attendance' using errcode = '42501';
  end if;
  if p_geofence_id is null then
    raise exception 'A geofence assignment is required to sync attendance'
      using errcode = '22023';
  end if;
  if p_action_type not in ('check_in', 'check_out', 'geofence_exit') then
    raise exception 'Invalid attendance action' using errcode = '22023';
  end if;
  if p_original_event_time is null
     or p_original_event_time > clock_timestamp() + interval '5 minutes' then
    raise exception 'Invalid original event timestamp' using errcode = '22023';
  end if;

  select * into existing
  from public.offline_attendance_events
  where local_event_id = p_local_event_id
  for update;

  if found and (
    existing.sync_status = 'SYNCED'
    or existing.failure_class in ('permanent', 'review_required')
  ) then
    return coalesce(
      existing.server_response,
      jsonb_build_object(
        'status', existing.sync_status,
        'event_id', existing.server_event_id,
        'failure_class', existing.failure_class,
        'retryable', false
      )
    );
  end if;

  if not found then
    insert into public.offline_attendance_events (
      local_event_id, organization_id, employee_id, action_type,
      device_timestamp, original_event_time, latitude, longitude,
      accuracy_meters, is_mock_location, geofence_validation,
      retry_count, last_attempt_at
    ) values (
      p_local_event_id, p_organization_id, p_employee_id, p_action_type,
      p_device_timestamp, p_original_event_time, p_latitude, p_longitude,
      p_accuracy_meters, p_is_mock_location, p_geofence_validation,
      1, clock_timestamp()
    );
  else
    update public.offline_attendance_events
       set retry_count = retry_count + 1,
           last_attempt_at = clock_timestamp(),
           updated_at = clock_timestamp()
     where local_event_id = p_local_event_id;
  end if;

  begin
    if p_action_type = 'geofence_exit' then
      select to_jsonb(processed) into response
      from public.record_attendance_location(
        p_employee_id, p_geofence_id, p_latitude, p_longitude,
        p_accuracy_meters, p_is_mock_location, p_original_event_time,
        p_local_event_id::text, p_device_hash, 'offline_geofence_exit'
      ) processed
      limit 1;
    else
      select to_jsonb(processed) into response
      from public.process_attendance_event(
        p_employee_id => p_employee_id,
        p_geofence_id => p_geofence_id,
        p_action_type => p_action_type,
        p_is_auto => false,
        p_latitude => p_latitude,
        p_longitude => p_longitude,
        p_accuracy_meters => p_accuracy_meters,
        p_is_mock_location => p_is_mock_location,
        p_idempotency_key => p_local_event_id::text,
        p_device_info => jsonb_build_object(
          'platform', 'android',
          'offline_local_event_id', p_local_event_id,
          'original_event_time', p_original_event_time,
          'device_timestamp', p_device_timestamp
        ),
        p_device_hash => p_device_hash
      ) processed
      limit 1;
    end if;

    v_disposition := coalesce(response->>'outcome', response->>'status', '');
    v_reason := coalesce(response->>'reason', response->>'validation_status', '');
    v_failure_class := case
      when v_disposition = 'device_blocked'
        and v_reason = 'device_pending_approval' then 'review_required'
      when v_disposition = 'device_blocked' then 'permanent'
      when v_disposition in ('rejected', 'error', 'failed') then 'permanent'
      when v_disposition = '' then 'retryable'
      else null
    end;

    response := coalesce(response, '{}'::jsonb) || jsonb_build_object(
      'failure_class', v_failure_class,
      'retryable', v_failure_class = 'retryable',
      'original_event_time', p_original_event_time
    );

    update public.offline_attendance_events
       set sync_status = case when v_failure_class is null then 'SYNCED' else 'SYNC_FAILED' end,
           failure_class = v_failure_class,
           server_event_id = coalesce(
             nullif(response->>'location_event_id', '')::uuid,
             nullif(response->>'event_id', '')::uuid
           ),
           server_response = response,
           geofence_validation = coalesce(
             nullif(response->>'reason', ''),
             nullif(response->>'validation_status', ''),
             geofence_validation
           ),
           last_error = case when v_failure_class is null then null else v_reason end,
           updated_at = clock_timestamp()
     where local_event_id = p_local_event_id;
    return response;
  exception when others then
    update public.offline_attendance_events
       set sync_status = 'SYNC_FAILED',
           failure_class = case
             when sqlstate = '28000' then 'reauthentication'
             when sqlstate like '08%' then 'retryable'
             else 'retryable'
           end,
           last_error = sqlstate || ': attendance sync failed',
           updated_at = clock_timestamp()
     where local_event_id = p_local_event_id;
    return jsonb_build_object(
      'status', 'SYNC_FAILED',
      'error', 'Attendance sync failed',
      'failure_class', case
        when sqlstate = '28000' then 'reauthentication'
        else 'retryable'
      end,
      'retryable', sqlstate <> '28000',
      'original_event_time', p_original_event_time
    );
  end;
end;
$$;

revoke all on function public.sync_offline_attendance_event(
  uuid, uuid, uuid, text, uuid, timestamptz, timestamptz,
  double precision, double precision, real, boolean, text, text
) from public, anon;
grant execute on function public.sync_offline_attendance_event(
  uuid, uuid, uuid, text, uuid, timestamptz, timestamptz,
  double precision, double precision, real, boolean, text, text
) to authenticated;
