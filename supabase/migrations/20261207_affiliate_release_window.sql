-- Migration local (NÃO aplicada ao banco de produção sem aprovação explícita)
-- Objetivo: Registrar entrega do pedido (`delivered_at`) e alinhar as RPCs do portal de afiliados
-- para incluir status `'entregue'` e separar comissões em garantia (entrega + 7 dias CDC)
-- das comissões já liberadas para saque Pix (>= R$ 50,00).

alter table public.tiw_orders
  add column if not exists delivered_at timestamptz;

comment on column public.tiw_orders.delivered_at is
  'Data/hora em que o pedido foi marcado como entregue. Base da contagem da janela de 7 dias do CDC para liberação de comissão de afiliado.';

drop function if exists public.get_my_partner_dashboard();

create or replace function public.get_my_partner_dashboard()
returns table (
  coupon_id bigint,
  code text,
  partner_name text,
  discount_pct numeric,
  commission_pct numeric,
  active boolean,
  max_uses integer,
  uses_count integer,
  expires_at timestamptz,
  created_at timestamptz,
  orders_total bigint,
  orders_paid bigint,
  sales_paid numeric,
  commission_pending numeric,
  commission_released numeric,
  commission_pending_release numeric,
  commission_paid numeric,
  commission_awaiting_payment numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  return query
  select
    c.id as coupon_id,
    c.code,
    c.partner_name,
    c.discount_pct,
    c.commission_pct,
    c.active,
    c.max_uses,
    c.uses_count,
    c.expires_at,
    c.created_at,
    count(o.id) as orders_total,
    count(o.id) filter (where o.status in ('pago', 'producao', 'enviado', 'entregue')) as orders_paid,
    coalesce(sum(o.total) filter (where o.status in ('pago', 'producao', 'enviado', 'entregue')), 0) as sales_paid,
    coalesce(sum(o.commission_amount) filter (where o.status in ('pago', 'producao', 'enviado', 'entregue') and o.commission_status = 'pendente'), 0) as commission_pending,
    coalesce(sum(o.commission_amount) filter (
      where o.status = 'entregue'
        and o.commission_status = 'pendente'
        and o.delivered_at is not null
        and now() >= (o.delivered_at + interval '7 days')
    ), 0) as commission_released,
    coalesce(sum(o.commission_amount) filter (
      where o.status in ('pago', 'producao', 'enviado', 'entregue')
        and o.commission_status = 'pendente'
        and not (
          o.status = 'entregue'
          and o.delivered_at is not null
          and now() >= (o.delivered_at + interval '7 days')
        )
    ), 0) as commission_pending_release,
    coalesce(sum(o.commission_amount) filter (where o.commission_status = 'pago'), 0) as commission_paid,
    coalesce(sum(o.commission_amount) filter (where o.status = 'aguardando_pagamento' and o.commission_status = 'pendente'), 0) as commission_awaiting_payment
  from public.tiw_partners p
  join public.tiw_coupons c on c.id = p.coupon_id
  left join public.tiw_orders o on upper(coalesce(o.coupon_code, '')) = upper(c.code)
  where p.user_id = v_uid
     or (v_email <> '' and lower(coalesce(p.partner_email, '')) = v_email)
  group by c.id, c.code, c.partner_name, c.discount_pct, c.commission_pct, c.active, c.max_uses, c.uses_count, c.expires_at, c.created_at
  order by c.created_at desc;
end;
$$;

drop function if exists public.get_my_partner_orders();

create or replace function public.get_my_partner_orders()
returns table (
  order_id text,
  coupon_code text,
  status text,
  subtotal numeric,
  total numeric,
  commission_pct numeric,
  commission_amount numeric,
  commission_status text,
  delivered_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  return query
  select
    o.order_id,
    o.coupon_code,
    o.status,
    o.subtotal,
    o.total,
    o.commission_pct,
    o.commission_amount,
    o.commission_status,
    o.delivered_at,
    o.created_at
  from public.tiw_orders o
  where exists (
    select 1
    from public.tiw_partners p
    join public.tiw_coupons c on c.id = p.coupon_id
    where upper(coalesce(o.coupon_code, '')) = upper(c.code)
      and (
        p.user_id = v_uid
        or (v_email <> '' and lower(coalesce(p.partner_email, '')) = v_email)
      )
  )
  order by o.created_at desc
  limit 100;
end;
$$;

revoke all on function public.get_my_partner_dashboard() from public, anon;
grant execute on function public.get_my_partner_dashboard() to authenticated, service_role;

revoke all on function public.get_my_partner_orders() from public, anon;
grant execute on function public.get_my_partner_orders() to authenticated, service_role;
