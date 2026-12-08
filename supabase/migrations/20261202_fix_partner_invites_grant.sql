-- Restaura SELECT para authenticated em tiw_partner_invites (mantendo anon revogado e RLS estrita para staff)
grant select on public.tiw_partner_invites to authenticated;
revoke select on public.tiw_partner_invites from anon;

-- Remove policy duplicada mantendo apenas tiw_partner_invites_staff
drop policy if exists "tiw_partner_invites_staff_all" on public.tiw_partner_invites;
