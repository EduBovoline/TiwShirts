-- =============================================================================
-- Migration: Eduardo/TiwDoo default coupon, Welcome 35% (1 completed checkout),
--            Partner Qualification & Automatic Coupon Sync Trigger
-- =============================================================================

-- 1. Metadados de tipo e vínculo do cupom em public.tiw_coupons
alter table public.tiw_coupons
  add column if not exists coupon_kind text not null default 'affiliate',
  add column if not exists parent_coupon_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tiw_coupons_coupon_kind_check'
  ) then
    alter table public.tiw_coupons
      add constraint tiw_coupons_coupon_kind_check
      check (coupon_kind in ('affiliate', 'welcome_35'));
  end if;
end $$;

create index if not exists idx_tiw_coupons_kind_parent
  on public.tiw_coupons (coupon_kind, parent_coupon_code);

-- 2. Campos de qualificação do parceiro em public.tiw_partner_requests
alter table public.tiw_partner_requests
  add column if not exists profile_type text,
  add column if not exists audience_size text,
  add column if not exists brand_connection text,
  add column if not exists qualification_score integer,
  add column if not exists qualification_tier text,
  add column if not exists qualification_summary text;

-- 3. Trigger atômico: conta uso apenas quando o checkout for concluído (pago+)
--    e devolve automaticamente se um pedido for cancelado/excluído.
drop trigger if exists trg_tiw_orders_increment_coupon_uses on public.tiw_orders;
drop trigger if exists trg_tiw_orders_sync_coupon_uses on public.tiw_orders;

create or replace function private.sync_tiw_coupon_uses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.coupon_code is not null then
    v_code := upper(trim(old.coupon_code));
    if v_code <> '' then
      update public.tiw_coupons c
         set uses_count = (
           select count(*)::integer
             from public.tiw_orders o
            where upper(trim(coalesce(o.coupon_code, ''))) = upper(c.code)
              and o.status in ('pago', 'producao', 'enviado', 'entregue')
         )
       where upper(c.code) = v_code;
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.coupon_code is not null then
    v_code := upper(trim(new.coupon_code));
    if v_code <> '' then
      update public.tiw_coupons c
         set uses_count = (
           select count(*)::integer
             from public.tiw_orders o
            where upper(trim(coalesce(o.coupon_code, ''))) = upper(c.code)
              and o.status in ('pago', 'producao', 'enviado', 'entregue')
         )
       where upper(c.code) = v_code;
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_tiw_orders_sync_coupon_uses
  after insert or update of status, coupon_code or delete
  on public.tiw_orders
  for each row
  execute function private.sync_tiw_coupon_uses();

drop function if exists private.increment_tiw_coupon_uses();

-- Sincroniza usos existentes com base apenas em checkouts pagos
update public.tiw_coupons c
   set uses_count = (
     select count(*)::integer
       from public.tiw_orders o
      where upper(trim(coalesce(o.coupon_code, ''))) = upper(c.code)
        and o.status in ('pago', 'producao', 'enviado', 'entregue')
   );

-- 4. Atualiza RPC get_my_partner_dashboard para expor coupon_kind e parent_coupon_code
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
  coupon_kind text,
  parent_coupon_code text,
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
    c.coupon_kind,
    c.parent_coupon_code,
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
  from public.tiw_coupon_partners p
  join public.tiw_coupons c on c.id = p.coupon_id
  left join public.tiw_orders o on upper(coalesce(o.coupon_code, '')) = upper(c.code)
  where p.user_id = v_uid
     or (v_email <> '' and lower(coalesce(p.partner_email, '')) = v_email)
  group by c.id, c.code, c.partner_name, c.discount_pct, c.commission_pct, c.active, c.max_uses, c.uses_count, c.expires_at, c.created_at, c.coupon_kind, c.parent_coupon_code
  order by (case when c.coupon_kind = 'affiliate' then 0 else 1 end), c.created_at desc;
end;
$$;

revoke all on function public.get_my_partner_dashboard() from public;
grant execute on function public.get_my_partner_dashboard() to authenticated, service_role;

-- 5. Vincula TIW10 à conta do Eduardo · TiwDoo e sincroniza user_id de parceiros já cadastrados
update public.tiw_coupons
   set partner_name = 'Eduardo · TiwDoo'
 where upper(code) = 'TIW10';

insert into public.tiw_coupon_partners (coupon_id, user_id, partner_email, tier, notes, updated_at)
select
  c.id,
  u.id,
  'edubovoline@gmail.com',
  '10_10',
  'Conta oficial da marca (Eduardo · TiwDoo)',
  now()
from public.tiw_coupons c
join auth.users u on lower(u.email) = 'edubovoline@gmail.com'
where upper(c.code) = 'TIW10'
on conflict (coupon_id) do update
  set user_id = coalesce(public.tiw_coupon_partners.user_id, excluded.user_id),
      partner_email = 'edubovoline@gmail.com',
      updated_at = now();

update public.tiw_coupon_partners p
   set user_id = u.id,
       updated_at = now()
  from auth.users u
 where p.user_id is null
   and p.partner_email is not null
   and lower(p.partner_email) = lower(u.email);

-- 6. Gera automaticamente o cupom pessoal de experiência 35% OFF (1 checkout concluído)
--    para TODOS os parceiros afiliados já existentes (TIW10, RELAXANATASHA, LABEL710, etc.)
do $$
declare
  rec record;
  v_welcome_code text;
  v_welcome_id bigint;
begin
  for rec in
    select
      c.id as affiliate_id,
      c.code as affiliate_code,
      c.partner_name,
      p.user_id,
      p.partner_email,
      p.partner_phone
    from public.tiw_coupons c
    left join public.tiw_coupon_partners p on p.coupon_id = c.id
    where c.coupon_kind = 'affiliate'
      and c.active = true
      and c.commission_pct > 0
  loop
    if exists (
      select 1 from public.tiw_coupons w
       where w.coupon_kind = 'welcome_35'
         and upper(coalesce(w.parent_coupon_code, '')) = upper(rec.affiliate_code)
    ) then
      continue;
    end if;

    v_welcome_code := left('EXP35-' || regexp_replace(upper(rec.affiliate_code), '[^A-Z0-9_-]', '', 'g'), 32);
    if exists (select 1 from public.tiw_coupons where upper(code) = v_welcome_code) then
      v_welcome_code := left('EXP35-' || regexp_replace(upper(rec.affiliate_code), '[^A-Z0-9_-]', '', 'g'), 28) || '-' || substr(md5(rec.affiliate_code), 1, 3);
    end if;

    insert into public.tiw_coupons (
      code,
      partner_name,
      discount_pct,
      commission_pct,
      active,
      max_uses,
      uses_count,
      expires_at,
      coupon_kind,
      parent_coupon_code
    ) values (
      upper(v_welcome_code),
      rec.partner_name,
      35,
      0,
      true,
      1,
      0,
      null,
      'welcome_35',
      upper(rec.affiliate_code)
    )
    returning id into v_welcome_id;

    if v_welcome_id is not null and (rec.user_id is not null or rec.partner_email is not null or rec.partner_phone is not null) then
      insert into public.tiw_coupon_partners (
        coupon_id,
        user_id,
        partner_email,
        partner_phone,
        notes,
        updated_at
      ) values (
        v_welcome_id,
        rec.user_id,
        rec.partner_email,
        rec.partner_phone,
        'Cupom pessoal de boas-vindas 35% OFF (1 checkout concluído)',
        now()
      )
      on conflict (coupon_id) do update
        set user_id = coalesce(public.tiw_coupon_partners.user_id, excluded.user_id),
            partner_email = coalesce(public.tiw_coupon_partners.partner_email, excluded.partner_email),
            partner_phone = coalesce(public.tiw_coupon_partners.partner_phone, excluded.partner_phone),
            updated_at = now();
    end if;
  end loop;
end $$;
