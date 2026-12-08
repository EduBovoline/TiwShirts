-- Coluna de chave de acesso restrito para a Loja Atacado B2B (/atacado-loja)
alter table public.tiw_b2b_leads
  add column if not exists access_code text;

-- RPC segura para validar credencial de lojista aprovado (Protocolo + Chave de Acesso) sem expor tiw_b2b_leads a anon
create or replace function public.verify_b2b_access(p_protocol text, p_access_code text)
returns table(
  protocol text,
  nome text,
  loja text,
  cidade text,
  email text,
  zap text
)
language sql
security definer
set search_path = ''
as $$
  select l.protocol, l.nome, l.loja, l.cidade, l.email, l.zap
  from public.tiw_b2b_leads l
  where upper(trim(l.protocol)) = upper(trim(coalesce(p_protocol, '')))
    and l.access_code is not null
    and length(trim(l.access_code)) >= 6
    and l.access_code = trim(coalesce(p_access_code, ''))
    and lower(coalesce(l.stage, '')) = 'aprovado'
  limit 1;
$$;

grant execute on function public.verify_b2b_access(text, text) to anon, authenticated;
