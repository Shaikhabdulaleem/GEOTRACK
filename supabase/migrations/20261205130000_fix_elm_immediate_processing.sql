-- ELM is an immediate/receiving client (counted by Receiving Date, imported via
-- "Import Barq / ELM"), but the original seed created it as validation_gated.
-- That made the receiving-import grouping filter drop ELM, so ELM and
-- Elm - Express volume was silently never saved. Correct existing rows.
update public.mailroom_clients
set processing_mode = 'immediate'
where processing_mode = 'validation_gated'
  and (code ilike '%ELM%' or name ilike '%elm%');
