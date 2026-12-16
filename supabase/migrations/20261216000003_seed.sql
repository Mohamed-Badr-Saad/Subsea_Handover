-- =============================================================================
-- Subsea Control Handover: starter roster.
-- EDIT this list to your real team BEFORE running (or add/remove people later on
-- the Administration page once you are signed in). The first person to sign in
-- and set a password automatically becomes the administrator.
--
-- The names below were found in the handover sheets you provided - change them
-- as needed. Add your own name so you can sign in the first time.
-- =============================================================================

insert into public.staff (name, job_title, department, role) values
  ('Amr Ehab',  'Engineer', 'Subsea Control', 'engineer'),
  ('Atia',      'Engineer', 'Subsea Control', 'engineer'),
  ('Montaser',  'Engineer', 'Subsea Control', 'engineer'),
  ('Nabil',     'Engineer', 'Subsea Control', 'engineer'),
  ('Badr',      'Engineer', 'Subsea Control', 'engineer')
on conflict do nothing;

-- Example: add yourself (uncomment and edit), then you can sign in and become admin.
-- insert into public.staff (name, job_title, department, role, is_admin)
-- values ('Your Name', 'Engineer', 'Subsea Control', 'engineer', true)
-- on conflict do nothing;
