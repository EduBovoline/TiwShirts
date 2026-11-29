// Vercel Serverless Function — /api/b2b
// Registra solicitação de credenciamento B2B de lojista e persiste no Supabase.

const {
  WHATSAPP_TIW,
  setCors,
  serviceOrAnonHeaders,
  getStaffContext,
  randomCode,
  parseBody,
  sbFetch,
} = require('./_supabase');

module.exports = async (req, res) => {
  setCors(res, 'GET, POST, OPTIONS', req);
  if (req.method === 'OPTIONS') return res.status(204).end();

  // GET: Consultar leads registrados no painel (somente equipe autorizada)
  if (req.method === 'GET') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!['admin', 'gestor_loja', 'gestor_marca'].includes(staff.role)) {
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

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Método não permitido' });
  }

  try {
    const body = parseBody(req);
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

    const dbRes = await sbFetch('/rest/v1/tiw_b2b_leads', {
      method: 'POST',
      headers: serviceOrAnonHeaders({ Prefer: 'return=minimal' }),
      body: leadData,
    });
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
    return res.status(500).json({ success: false, error: err.message || 'Erro ao registrar cadastro B2B' });
  }
};
