-- Hardening de Segurança, RLS, Integridade Financeira e Baixa Atômica de Estoque — TiwShirts (Sprint 1)
-- Execute este script no SQL Editor do Supabase (projeto msschydwkaektxjlbmjc)

-- =========================================================================
-- 1. PROTEÇÃO DE PEDIDOS CONTRA FORJA DE STATUS 'pago' OU COMISSÃO VIA ANON
-- =========================================================================
drop policy if exists "tiw_orders_anon_insert" on public.tiw_orders;
create policy "tiw_orders_anon_insert"
on public.tiw_orders for insert
to anon
with check (
  order_id is not null
  and total is not null
  and total > 0
  and coalesce(status, 'aguardando_pagamento') = 'aguardando_pagamento'
  and coalesce(commission_amount, 0) <= (total * 0.25)
  and coalesce(commission_status, 'sem_comissao') in ('sem_comissao', 'pendente')
);

-- =========================================================================
-- 2. SEGURANÇA EM CONVITES VIP (tiw_partner_invites) — NUNCA EXPOR PARA ANON
-- =========================================================================
drop policy if exists "tiw_partner_invites_public_read_token" on public.tiw_partner_invites;
revoke select on public.tiw_partner_invites from anon;
revoke select on public.tiw_partner_invites from authenticated;

drop policy if exists "tiw_partner_invites_staff" on public.tiw_partner_invites;
create policy "tiw_partner_invites_staff"
on public.tiw_partner_invites for all
to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_parceiros']))
with check (public.is_tiw_staff(array['admin', 'gestor_parceiros']));

-- =========================================================================
-- 3. RESTRINGIR SEGREDOS DE COMUNICAÇÃO (tiw_comm_settings) SOMENTE A ADMIN
-- =========================================================================
drop policy if exists "tiw_comm_settings_staff" on public.tiw_comm_settings;
create policy "tiw_comm_settings_admin_select"
on public.tiw_comm_settings for select
to authenticated
using (public.is_tiw_staff(array['admin']));

create policy "tiw_comm_settings_admin_insert"
on public.tiw_comm_settings for insert
to authenticated
with check (public.is_tiw_staff(array['admin']));

create policy "tiw_comm_settings_admin_update"
on public.tiw_comm_settings for update
to authenticated
using (public.is_tiw_staff(array['admin']))
with check (public.is_tiw_staff(array['admin']));

create policy "tiw_comm_settings_admin_delete"
on public.tiw_comm_settings for delete
to authenticated
using (public.is_tiw_staff(array['admin']));

-- =========================================================================
-- 4. BLOQUEAR INSERÇÃO ANÔNIMA EM LOGS DE COMUNICAÇÃO (tiw_comm_logs)
-- =========================================================================
drop policy if exists "tiw_comm_logs_insert_any" on public.tiw_comm_logs;
revoke insert on public.tiw_comm_logs from anon;
create policy "tiw_comm_logs_staff_insert"
on public.tiw_comm_logs for insert
to authenticated
with check (public.is_tiw_staff(array['admin', 'gestor_marca', 'gestor_loja', 'gestor_parceiros']));

-- =========================================================================
-- 5. SOLICITAÇÕES DE PARCEIROS E SAQUES (tiw_partner_requests / tiw_payout_requests)
-- =========================================================================
drop policy if exists "tiw_partner_requests_anon_insert" on public.tiw_partner_requests;
create policy "tiw_partner_requests_anon_insert"
on public.tiw_partner_requests for insert
to anon
with check (
  email is not null
  and requested_code is not null
  and coalesce(status, 'pendente') = 'pendente'
  and coupon_id is null
  and user_id is null
);

drop policy if exists "tiw_payout_owner_insert" on public.tiw_payout_requests;
create policy "tiw_payout_owner_insert"
on public.tiw_payout_requests for insert
to authenticated
with check (
  status = 'solicitado'
  and amount > 0
  and (user_id is null or user_id = auth.uid())
  and exists (
    select 1
    from public.tiw_coupon_partners cp
    join public.tiw_coupons c on c.id = cp.coupon_id
    where c.code = coupon_code
      and (
        cp.user_id = auth.uid()
        or lower(coalesce(cp.partner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
  )
);

-- =========================================================================
-- 6. SEPARAR POLICIES POR OPERAÇÃO EM CUPONS, PEDIDOS E LEADS B2B (DELETE = ADMIN)
-- =========================================================================
drop policy if exists "tiw_coupons_admin_all" on public.tiw_coupons;
create policy "tiw_coupons_staff_select"
on public.tiw_coupons for select to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_parceiros', 'gestor_loja']));

create policy "tiw_coupons_staff_write"
on public.tiw_coupons for insert to authenticated
with check (public.is_tiw_staff(array['admin', 'gestor_parceiros']));

create policy "tiw_coupons_staff_update"
on public.tiw_coupons for update to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_parceiros']))
with check (public.is_tiw_staff(array['admin', 'gestor_parceiros']));

create policy "tiw_coupons_admin_delete"
on public.tiw_coupons for delete to authenticated
using (public.is_tiw_staff(array['admin']));

drop policy if exists "tiw_orders_admin_all" on public.tiw_orders;
create policy "tiw_orders_staff_select"
on public.tiw_orders for select to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_parceiros']));

create policy "tiw_orders_staff_update"
on public.tiw_orders for update to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_parceiros']))
with check (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_parceiros']));

create policy "tiw_orders_admin_delete"
on public.tiw_orders for delete to authenticated
using (public.is_tiw_staff(array['admin']));

drop policy if exists "tiw_b2b_leads_admin_all" on public.tiw_b2b_leads;
create policy "tiw_b2b_leads_staff_select"
on public.tiw_b2b_leads for select to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_marca']));

create policy "tiw_b2b_leads_staff_update"
on public.tiw_b2b_leads for update to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_marca']))
with check (public.is_tiw_staff(array['admin', 'gestor_loja', 'gestor_marca']));

create policy "tiw_b2b_leads_admin_delete"
on public.tiw_b2b_leads for delete to authenticated
using (public.is_tiw_staff(array['admin']));

-- =========================================================================
-- 7. DESTRAVAR GESTOR DE MARCA NO HUB /INDICA (tiw_partners & tiw_referrals)
-- =========================================================================
drop policy if exists "tiw_partners_admin_all" on public.tiw_partners;
create policy "tiw_partners_staff_all"
on public.tiw_partners for all to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_marca']))
with check (public.is_tiw_staff(array['admin', 'gestor_marca']));

drop policy if exists "tiw_referrals_admin_read" on public.tiw_referrals;
create policy "tiw_referrals_staff_read"
on public.tiw_referrals for select to authenticated
using (public.is_tiw_staff(array['admin', 'gestor_marca']));

-- =========================================================================
-- 8. INTEGRIDADE DE CUPONS E BAIXA ATÔMICA DE ESTOQUE EM PEDIDOS PAGOS
-- =========================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tiw_coupons_uses_within_limit'
  ) then
    alter table public.tiw_coupons
      add constraint tiw_coupons_uses_within_limit
      check (max_uses is null or uses_count <= max_uses);
  end if;
end $$;

create or replace function public.decrement_tiw_inventory(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_sku text;
  v_qty integer;
  v_updated integer := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return jsonb_build_object('updated', 0);
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_sku := nullif(trim(coalesce(v_item ->> 'sku', '')), '');
    v_qty := greatest(1, coalesce((v_item ->> 'qty')::integer, 1));
    if v_sku is not null then
      update public.tiw_inventory
      set qty = greatest(0, qty - v_qty),
          updated_by = 'webhook:infinitepay',
          updated_at = now()
      where key = v_sku and kind = 'finished' and qty > 0;
      if found then
        v_updated := v_updated + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object('updated', v_updated);
end;
$$;

revoke all on function public.decrement_tiw_inventory(jsonb) from public;
grant execute on function public.decrement_tiw_inventory(jsonb) to service_role;
