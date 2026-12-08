// Vercel Serverless Function — /api/b2b
// Registra solicitação de credenciamento B2B, valida acesso à Loja Atacado Restrita (/atacado-loja) e gerencia liberações.

const {
  WHATSAPP_TIW,
  setCors,
  anonHeaders,
  serviceOrAnonHeaders,
  getStaffContext,
  randomCode,
  parseBody,
  sbFetch,
} = require('./_supabase');

const B2B_STAFF_ROLES = ['admin', 'gestor_loja', 'gestor_marca'];

function buildB2BAccessUrl(protocol, accessCode) {
  const site = (process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space').replace(/\/$/, '');
  return `${site}/atacado-loja?protocolo=${encodeURIComponent(protocol)}&chave=${encodeURIComponent(accessCode)}`;
}

async function verifyB2BCredentials(protocol, accessCode) {
  const p = String(protocol || '').trim().toUpperCase();
  const c = String(accessCode || '').trim();
  if (!p || c.length < 6) return null;
  const rpcRes = await sbFetch('/rest/v1/rpc/verify_b2b_access', {
    method: 'POST',
    headers: anonHeaders(),
    body: { p_protocol: p, p_access_code: c },
  });
  if (!rpcRes.ok || !Array.isArray(rpcRes.data) || !rpcRes.data[0]) return null;
  return rpcRes.data[0];
}

module.exports = async (req, res) => {
  setCors(res, 'GET, POST, PATCH, OPTIONS', req);
  if (req.method === 'OPTIONS') return res.status(204).end();

  // GET ?scope=session -> Valida sessão ativa da Loja Atacado B2B (Admin ou Lojista aprovado)
  if (req.method === 'GET' && req.query && String(req.query.scope || '').toLowerCase() === 'session') {
    try {
      const staff = await getStaffContext(req);
      if (staff && B2B_STAFF_ROLES.includes(staff.role)) {
        return res.status(200).json({
          success: true,
          authorized: true,
          mode: 'admin',
          buyer: {
            protocol: 'ADMIN-PREVIEW',
            nome: staff.name || 'Admin TiwShirts',
            loja: 'TiwShirts (Modo Admin)',
            cidade: 'Sorocaba / SP',
            email: staff.email || '',
            zap: '',
          },
        });
      }
      const buyer = await verifyB2BCredentials(req.query.protocol, req.query.access_code);
      if (buyer) {
        return res.status(200).json({
          success: true,
          authorized: true,
          mode: 'lojista',
          buyer,
        });
      }
      return res.status(401).json({
        success: false,
        authorized: false,
        error: 'Acesso restrito a lojistas aprovados.',
      });
    } catch (e) {
      return res.status(500).json({ success: false, error: 'Erro ao validar sessão B2B.' });
    }
  }

  // GET: Consultar leads registrados no painel (somente equipe autorizada)
  if (req.method === 'GET') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!B2B_STAFF_ROLES.includes(staff.role)) {
      return res.status(403).json({ success: false, error: 'Permissão insuficiente para consultar leads B2B.' });
    }
    try {
      const result = await sbFetch('/rest/v1/tiw_b2b_leads?select=*&order=created_at.desc', { headers: staff.headers });
      if (!result.ok) {
        const status = result.status === 401 || result.status === 403 ? result.status : 500;
        return res.status(status).json({ success: false, error: 'Erro ao consultar leads B2B.' });
      }
      return res.status(200).json({ success: true, leads: Array.isArray(result.data) ? result.data : [] });
    } catch (e) {
      return res.status(500).json({ success: false, error: 'Erro interno ao consultar leads B2B.' });
    }
  }

  // PATCH: Aprovar acesso, regenerar chave ou bloquear acesso à Loja B2B (Staff autorizado)
  if (req.method === 'PATCH') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!B2B_STAFF_ROLES.includes(staff.role)) {
      return res.status(403).json({ success: false, error: 'Permissão insuficiente para gerenciar acessos B2B.' });
    }
    try {
      const body = parseBody(req);
      const protocol = String(body.protocol || '').trim().toUpperCase();
      const action = String(body.action || '').trim().toLowerCase();
      if (!protocol || !['approve_access', 'revoke_access', 'regenerate_code'].includes(action)) {
        return res.status(400).json({ success: false, error: 'Informe protocol e action válida.' });
      }

      if (action === 'revoke_access') {
        const revRes = await sbFetch(`/rest/v1/tiw_b2b_leads?protocol=eq.${encodeURIComponent(protocol)}`, {
          method: 'PATCH',
          headers: { ...staff.headers, Prefer: 'return=minimal' },
          body: { stage: 'bloqueado' },
        });
        if (!revRes.ok) {
          return res.status(revRes.status).json({ success: false, error: 'Não foi possível bloquear o acesso.' });
        }
        return res.status(200).json({ success: true, protocol, stage: 'bloqueado' });
      }

      const existingRes = await sbFetch(
        `/rest/v1/tiw_b2b_leads?protocol=eq.${encodeURIComponent(protocol)}&select=*&limit=1`,
        { headers: staff.headers }
      );
      const existing = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data[0] : null;
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Cadastro B2B não encontrado.' });
      }

      const keepExisting = action === 'approve_access' && existing.access_code && String(existing.access_code).trim().length >= 6;
      const accessCode = keepExisting ? String(existing.access_code).trim() : 'TIW-' + randomCode(4);

      const updRes = await sbFetch(`/rest/v1/tiw_b2b_leads?protocol=eq.${encodeURIComponent(protocol)}`, {
        method: 'PATCH',
        headers: { ...staff.headers, Prefer: 'return=representation' },
        body: { stage: 'aprovado', access_code: accessCode },
      });
      if (!updRes.ok) {
        return res.status(updRes.status).json({ success: false, error: 'Não foi possível liberar acesso.' });
      }
      const lead = Array.isArray(updRes.data) && updRes.data[0] ? updRes.data[0] : { ...existing, stage: 'aprovado', access_code: accessCode };
      return res.status(200).json({
        success: true,
        lead,
        access_code: accessCode,
        access_url: buildB2BAccessUrl(protocol, accessCode),
      });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Erro ao atualizar acesso B2B.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Método não permitido' });
  }

  try {
    const body = parseBody(req);

    // POST { action: 'verify_access' } -> Login do lojista na Loja Restrita
    if (body.action === 'verify_access') {
      const buyer = await verifyB2BCredentials(body.protocol, body.access_code);
      if (!buyer) {
        return res.status(401).json({
          success: false,
          authorized: false,
          error: 'Protocolo ou chave de acesso inválidos, ou cadastro ainda não aprovado.',
        });
      }
      return res.status(200).json({
        success: true,
        authorized: true,
        mode: 'lojista',
        buyer,
      });
    }

    // POST { action: 'admin_create_approved' } -> Admin cadastra e já libera lojista na hora
    if (body.action === 'admin_create_approved') {
      const staff = await getStaffContext(req);
      if (!staff) {
        return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
      }
      if (!B2B_STAFF_ROLES.includes(staff.role)) {
        return res.status(403).json({ success: false, error: 'Permissão insuficiente.' });
      }
      const nome = String(body.nome || '').trim();
      const loja = String(body.loja || '').trim();
      const cidade = String(body.cidade || '').trim();
      const email = String(body.email || '').trim();
      const zap = String(body.zap || '').trim();
      if (!nome || !loja || (!email && !zap)) {
        return res.status(400).json({ success: false, error: 'Informe nome, loja e WhatsApp ou e-mail.' });
      }
      const protocol = 'B2B-' + randomCode(3);
      const accessCode = 'TIW-' + randomCode(4);
      const insRes = await sbFetch('/rest/v1/tiw_b2b_leads', {
        method: 'POST',
        headers: { ...staff.headers, Prefer: 'return=representation' },
        body: {
          protocol,
          nome,
          loja,
          cidade,
          email,
          zap,
          stage: 'aprovado',
          access_code: accessCode,
        },
      });
      if (!insRes.ok) {
        return res.status(insRes.status).json({ success: false, error: 'Não foi possível cadastrar o lojista.' });
      }
      const lead = Array.isArray(insRes.data) && insRes.data[0] ? insRes.data[0] : { protocol, nome, loja, cidade, email, zap, stage: 'aprovado', access_code: accessCode };
      return res.status(201).json({
        success: true,
        lead,
        access_url: buildB2BAccessUrl(protocol, accessCode),
      });
    }

    // Default POST: Cadastro público de lead B2B
    const nome = String(body.nome || '').trim();
    const loja = String(body.loja || '').trim();
    const cidade = String(body.cidade || '').trim();
    const email = String(body.email || '').trim();
    const zap = String(body.zap || '').trim();

    if (!nome || !loja || (!email && !zap)) {
      return res.status(400).json({ success: false, error: 'Informe nome, loja e WhatsApp ou e-mail para cadastro B2B.' });
    }

    const protocol = 'B2B-' + randomCode(3);
    const leadData = { protocol, nome, loja, cidade, email, zap };

    let dbRes = await sbFetch('/rest/v1/tiw_b2b_leads', {
      method: 'POST',
      headers: serviceOrAnonHeaders({ Prefer: 'return=minimal' }),
      body: leadData,
    });
    if (!dbRes.ok && dbRes.status === 401) {
      dbRes = await sbFetch('/rest/v1/tiw_b2b_leads', {
        method: 'POST',
        headers: anonHeaders({ Prefer: 'return=minimal' }),
        body: leadData,
      });
    }
    if (!dbRes.ok) {
      console.error('Erro ao gravar lead B2B:', dbRes.status);
    }

    const waText = encodeURIComponent(
      `Olá TiwShirts! Sou ${leadData.nome}, da loja ${leadData.loja} em ${leadData.cidade}.\n` +
        `Acabei de solicitar o catálogo e a Lâmina Comercial B2B (Protocolo ${protocol}).\n` +
        `WhatsApp: ${leadData.zap} | E-mail: ${leadData.email}\n` +
        `Gostaria de consultar a grade e pedido de atacado (múltiplos de 12 peças).`
    );
    const waUrl = `https://wa.me/${WHATSAPP_TIW}?text=${waText}`;

    return res.status(201).json({
      success: true,
      protocol,
      lead: leadData,
      wa_url: waUrl,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Erro ao registrar cadastro B2B' });
  }
};
