// Vercel Serverless Function — /api/partner-requests
// Módulo Completo de Afiliados & Parceiros (Parceiro / Creator / Embaixador)
// - Público (sem parede de login!):
//     GET  ?check_code=XXXX    -> Valida disponibilidade de código em tempo real
//     GET  ?invite_token=XXXX  -> Valida convite VIP enviado pela TiwShirts
//     POST { action: 'public_apply' } -> Cria conta confirmada (Auth Admin) + registra candidatura no banco (fail-closed)
// - Parceiro Autenticado (/parceiros):
//     GET  ?scope=partner      -> Dashboard completo + Extrato pedido a pedido + Histórico de saques Pix
//     POST { action: 'request_payout' } -> Solicita saque Pix das comissões liberadas
//     POST (default)           -> Solicita novo cupom adicional
// - Gestor de Parceiros / Admin (/admin):
//     GET  ?scope=admin        -> Solicitações + Convites VIP + Pedidos de Saque Pix
//     POST { action: 'create_invite' } -> Gera Link de Convite VIP 1-Clique
//     PATCH { action: 'approve' | 'reject' | 'pay_payout' } -> Aprova cupom / Paga saque + dispara comunicação automática

const {
  SUPABASE_URL,
  SUPABASE_KEY,
  setCors,
  anonHeaders,
  getServiceKey,
  serviceOrAnonHeaders,
  getStaffContext,
  randomCode,
  parseBody,
  sbFetch,
  normalizeCouponCode,
  isMissingTableError,
} = require('./_supabase');
const { dispatchCommEvent } = require('./_comms');
const { provisionWelcomeCoupon, formatWelcomeCommBlock } = require('./_welcome_coupon');
const { qualifyPartnerApplication } = require('./_partner_qualifier');

function extractBearer(req) {
  const auth = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const m = String(auth).match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function buildShareUrl(code) {
  const site = (process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space').replace(/\/$/, '');
  return `${site}/?cupom=${encodeURIComponent(code)}`;
}

const TIER_PRESETS = {
  '10_10': { discount_pct: 10, commission_pct: 10, label: 'Parceiro Oficial' },
  '10_12': { discount_pct: 10, commission_pct: 12, label: 'Creator Oficial' },
  '10_15': { discount_pct: 10, commission_pct: 15, label: 'Embaixador Oficial' },
};

async function getAuthenticatedUser(req) {
  const token = extractBearer(req);
  if (!token) return null;
  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    const user = await resp.json();
    if (!user || !user.id) return null;
    const emailVerified = Boolean(
      user.email_confirmed_at ||
      user.confirmed_at ||
      (user.user_metadata && user.user_metadata.email_verified)
    );
    return { user, token, email: String(user.email || '').toLowerCase().trim(), emailVerified };
  } catch {
    return null;
  }
}

async function isCodeTaken(code) {
  const [cpRes, rqRes] = await Promise.all([
    sbFetch(`/rest/v1/tiw_coupons?code=eq.${encodeURIComponent(code)}&select=code&limit=1`, { headers: anonHeaders() }),
    sbFetch(`/rest/v1/tiw_partner_requests?requested_code=eq.${encodeURIComponent(code)}&status=eq.pendente&select=id&limit=1`, {
      headers: serviceOrAnonHeaders(),
    }),
  ]);
  const inCoupons = cpRes.ok && Array.isArray(cpRes.data) && cpRes.data.length > 0;
  const inPending = rqRes.ok && Array.isArray(rqRes.data) && rqRes.data.length > 0;
  return { inCoupons, inPending, taken: inCoupons || inPending };
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const AFFILIATE_PAID_STATUSES = ['pago', 'producao', 'enviado', 'entregue'];

function resolveDeliveredAtMs(order) {
  const o = order && typeof order === 'object' ? order : {};
  const raw = o.delivered_at || (o.customer && o.customer.delivered_at) || null;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function isOrderCommissionReleased(order, nowMs = Date.now()) {
  const o = order && typeof order === 'object' ? order : {};
  if (o.status !== 'entregue' || o.commission_status !== 'pendente') {
    return { released: false, deliveredAt: null, releaseAt: null };
  }
  const delMs = resolveDeliveredAtMs(o);
  if (!delMs) {
    return { released: false, deliveredAt: null, releaseAt: null };
  }
  const releaseAtMs = delMs + SEVEN_DAYS_MS;
  return {
    released: nowMs >= releaseAtMs,
    deliveredAt: new Date(delMs).toISOString(),
    releaseAt: new Date(releaseAtMs).toISOString(),
  };
}

function computeAffiliateBalances(orders, opts = {}) {
  const nowMs = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();
  const targetCode = opts.couponCode ? normalizeCouponCode(opts.couponCode) : '';
  const list = Array.isArray(orders) ? orders : [];

  let ordersTotal = 0;
  let ordersPaid = 0;
  let salesPaidCents = 0;
  let releasedCents = 0;
  let pendingReleaseCents = 0;
  let paidCents = 0;
  let awaitingPaymentCents = 0;
  let canceledCents = 0;
  const releasedOrderIds = [];

  for (const o of list) {
    if (targetCode && normalizeCouponCode(o.coupon_code) !== targetCode) continue;
    ordersTotal += 1;
    const st = o.status || 'aguardando_pagamento';
    const cmSt = o.commission_status || '';
    const totalCents = Math.round(Number(o.total || 0) * 100);
    const commCents = Math.round(Number(o.commission_amount || 0) * 100);

    if (cmSt === 'cancelado' || st === 'cancelado') {
      canceledCents += commCents;
    } else if (AFFILIATE_PAID_STATUSES.includes(st)) {
      ordersPaid += 1;
      salesPaidCents += totalCents;
      if (cmSt === 'pago') {
        paidCents += commCents;
      } else if (cmSt === 'pendente') {
        const rel = isOrderCommissionReleased(o, nowMs);
        if (rel.released) {
          releasedCents += commCents;
          if (o.order_id) releasedOrderIds.push(o.order_id);
        } else {
          pendingReleaseCents += commCents;
        }
      }
    } else if (st === 'aguardando_pagamento' && cmSt === 'pendente') {
      awaitingPaymentCents += commCents;
    }
  }

  return {
    orders_total: ordersTotal,
    orders_paid: ordersPaid,
    sales_paid: Number((salesPaidCents / 100).toFixed(2)),
    commission_released: Number((releasedCents / 100).toFixed(2)),
    commission_pending_release: Number((pendingReleaseCents / 100).toFixed(2)),
    commission_pending: Number(((releasedCents + pendingReleaseCents) / 100).toFixed(2)),
    commission_paid: Number((paidCents / 100).toFixed(2)),
    commission_awaiting_payment: Number((awaitingPaymentCents / 100).toFixed(2)),
    commission_canceled: Number((canceledCents / 100).toFixed(2)),
    released_order_ids: releasedOrderIds,
  };
}

async function partnerRequestsHandler(req, res) {
  setCors(res, 'GET, POST, PATCH, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    // =========================================================================
    // 1. ROTAS PÚBLICAS DE ZERO FRICÇÃO (check_code, invite_token, public_apply)
    // =========================================================================
    if (req.method === 'GET' && req.query && req.query.check_code) {
      const code = normalizeCouponCode(req.query.check_code);
      if (!code || code.length < 3) {
        return res.status(200).json({ success: true, available: false, reason: 'Use pelo menos 3 letras ou números.' });
      }
      const status = await isCodeTaken(code);
      const suggestions = status.taken ? [`${code}10`, `${code}TIW`, `SOU${code}`].slice(0, 3) : [];
      return res.status(200).json({
        success: true,
        code,
        available: !status.taken,
        suggestions,
        reason: status.taken ? `O código ${code} já está reservado.` : `Código ${code} disponível!`,
      });
    }

    if (req.method === 'GET' && req.query && req.query.invite_token) {
      const tok = String(req.query.invite_token || '').trim();
      const invRes = await sbFetch(
        `/rest/v1/tiw_partner_invites?token=eq.${encodeURIComponent(tok)}&used_at=is.null&select=id,suggested_code,partner_name,discount_pct,commission_pct,tier,auto_approve&limit=1`,
        { headers: serviceOrAnonHeaders() }
      );
      const inv = invRes.ok && Array.isArray(invRes.data) ? invRes.data[0] : null;
      if (!inv) {
        return res.status(404).json({ success: false, error: 'Convite inválido ou já utilizado.' });
      }
      return res.status(200).json({ success: true, invite: inv });
    }

    const body = req.method === 'GET' ? {} : parseBody(req);

    if (req.method === 'POST' && body.action === 'public_apply') {
      if (body.website_hp) {
        return res.status(200).json({ success: true, protocol: 'AF-OK' });
      }
      const email = String(body.email || '').toLowerCase().trim();
      const partnerName = String(body.partner_name || '').trim();
      const requestedCode = normalizeCouponCode(body.requested_code || body.code);
      const instagram = String(body.instagram || '').trim();
      const whatsapp = String(body.whatsapp || '').trim();
      const pixKey = String(body.pix_key || '').trim();
      const notes = String(body.notes || '').trim();
      const audienceChannel = String(body.audience_channel || 'instagram').trim();
      const inviteToken = String(body.invite_token || '').trim();
      const profileType = String(body.profile_type || '').trim();
      const audienceSize = String(body.audience_size || '').trim();
      const brandConnection = String(body.brand_connection || '').trim();

      if (body.lgpd_accepted !== true) {
        return res.status(400).json({
          success: false,
          error: 'Confirme o aceite dos Termos do Programa de Parceiros e da Política de Privacidade (LGPD).',
        });
      }
      if (!email || !email.includes('@')) {
        return res.status(400).json({ success: false, error: 'Informe um e-mail válido para acompanhar suas comissões.' });
      }
      if (!requestedCode || requestedCode.length < 3) {
        return res.status(400).json({ success: false, error: 'Escolha um código de cupom com pelo menos 3 caracteres.' });
      }
      if (!partnerName || !whatsapp) {
        return res.status(400).json({ success: false, error: 'Preencha nome e WhatsApp para receber o acesso ao painel.' });
      }

      const cpCheck = await sbFetch(`/rest/v1/tiw_coupons?code=eq.${encodeURIComponent(requestedCode)}&select=code&limit=1`, {
        headers: anonHeaders(),
      });
      if (cpCheck.ok && Array.isArray(cpCheck.data) && cpCheck.data.length > 0) {
        return res.status(409).json({
          success: false,
          error: `O código ${requestedCode} já está ativo. Tente ${requestedCode}10 ou outra combinação.`,
        });
      }

      // Verifica se veio de um Convite VIP válido (via service role)
      let inviteRow = null;
      if (inviteToken) {
        const invRes = await sbFetch(
          `/rest/v1/tiw_partner_invites?token=eq.${encodeURIComponent(inviteToken)}&used_at=is.null&select=*&limit=1`,
          { headers: serviceOrAnonHeaders() }
        );
        if (invRes.ok && Array.isArray(invRes.data) && invRes.data[0]) {
          inviteRow = invRes.data[0];
          if (inviteRow.partner_email && inviteRow.partner_email.toLowerCase().trim() !== email) {
            return res.status(403).json({
              success: false,
              error: 'Este convite VIP foi emitido para outro endereço de e-mail.',
            });
          }
        }
      }

      const authUser = await getAuthenticatedUser(req);
      let createdUserId = null;
      let serviceKeyRejected = false;
      const rawPassword = String(body.password || '');

      // Cria o usuário já confirmado via Auth Admin API (zero bloqueio por limite de e-mail do Supabase!)
      if (!authUser && Boolean(getServiceKey()) && rawPassword) {
        if (rawPassword.length < 6) {
          return res.status(400).json({ success: false, error: 'A senha precisa ter no mínimo 6 caracteres.' });
        }
        const adminCreateRes = await sbFetch('/auth/v1/admin/users', {
          method: 'POST',
          headers: serviceOrAnonHeaders(),
          body: {
            email,
            password: rawPassword,
            email_confirm: true,
            user_metadata: {
              account_modality: 'afiliado',
              requested_code: requestedCode,
              partner_name: partnerName,
              instagram,
              whatsapp,
              pix_key: pixKey,
            },
          },
        });

        if (!adminCreateRes.ok) {
          const d = adminCreateRes.data || {};
          const msg = String(d.msg || d.message || d.error_description || d.error || '');
          if (adminCreateRes.status === 401 || /invalid api key|invalid jwt|unauthorized/i.test(msg)) {
            console.error('[partner-requests] Auth Admin rejeitou a chave de serviço; seguindo com fallback anon:', adminCreateRes.status, msg);
            serviceKeyRejected = true;
            createdUserId = null;
          } else if (adminCreateRes.status === 422 || /already|exists|registered/i.test(msg) || d.error_code === 'email_exists') {
            return res.status(409).json({
              success: false,
              code: 'EMAIL_EXISTS',
              error: 'Este e-mail já tem cadastro na TiwShirts. Entre pela aba "Já sou Parceiro" (ou use o Link Mágico por e-mail).',
            });
          } else {
            return res.status(400).json({
              success: false,
              error: msg || 'Não foi possível criar seu acesso agora. Tente novamente.',
            });
          }
        } else {
          createdUserId = (adminCreateRes.data && adminCreateRes.data.id) || null;
        }
      }

      const effectiveUserId = authUser ? authUser.user.id : createdUserId;
      const tier = inviteRow ? inviteRow.tier || '10_10' : '10_10';
      const qual = await qualifyPartnerApplication({
        partnerName,
        instagram,
        profileType,
        audienceSize,
        brandConnection,
        notes,
      });

      const basePayload = {
        user_id: effectiveUserId,
        email,
        partner_name: partnerName,
        requested_code: requestedCode,
        instagram: instagram || null,
        whatsapp,
        pix_key: pixKey || '',
        notes: [inviteRow ? `[CONVITE VIP ${inviteToken}]` : '', notes].filter(Boolean).join(' ') || null,
        status: 'pendente',
      };

      const extendedPayload = {
        ...basePayload,
        tier,
        invite_token: inviteToken || null,
        audience_channel: audienceChannel,
        profile_type: profileType || null,
        audience_size: audienceSize || null,
        brand_connection: brandConnection || null,
        qualification_score: qual.score,
        qualification_tier: qual.tier,
        qualification_summary: qual.summary,
      };

      let insRes = null;
      let savedRow = null;

      if (!serviceKeyRejected) {
        const writeHeaders = serviceOrAnonHeaders({ Prefer: 'return=representation' });
        insRes = await sbFetch('/rest/v1/tiw_partner_requests', {
          method: 'POST',
          headers: writeHeaders,
          body: extendedPayload,
        });

        if (!insRes.ok && (insRes.status === 400 || isMissingTableError(insRes))) {
          insRes = await sbFetch('/rest/v1/tiw_partner_requests', {
            method: 'POST',
            headers: writeHeaders,
            body: basePayload,
          });
        }
        savedRow = insRes.ok && Array.isArray(insRes.data) ? insRes.data[0] : null;
      }

      if (serviceKeyRejected || (!insRes || (!insRes.ok && insRes.status === 401))) {
        const anonPayload = { ...basePayload, user_id: null };
        insRes = await sbFetch('/rest/v1/tiw_partner_requests', {
          method: 'POST',
          headers: anonHeaders({ Prefer: 'return=minimal' }),
          body: anonPayload,
        });
        if (insRes.ok) {
          savedRow = anonPayload;
        }
      }

      if (!insRes || !insRes.ok || !savedRow) {
        return res.status(503).json({
          success: false,
          error: 'Não foi possível gravar sua solicitação de parceiro agora. Tente novamente em instantes.',
        });
      }

      // Se houver SERVICE_ROLE_KEY válida e Convite VIP com auto_approve, consome convite atomicamente antes de ativar
      let autoActivatedCoupon = null;
      let autoWelcomeCoupon = null;
      if (!serviceKeyRejected && inviteRow && inviteRow.auto_approve && Boolean(getServiceKey())) {
        const svcHeaders = serviceOrAnonHeaders({ Prefer: 'return=representation' });
        const claimInv = await sbFetch(
          `/rest/v1/tiw_partner_invites?id=eq.${encodeURIComponent(inviteRow.id)}&used_at=is.null`,
          {
            method: 'PATCH',
            headers: svcHeaders,
            body: { used_at: new Date().toISOString(), used_by_email: email },
          }
        );
        const claimed = claimInv.ok && Array.isArray(claimInv.data) && claimInv.data[0];
        if (claimed) {
          const cpCreate = await sbFetch('/rest/v1/tiw_coupons', {
            method: 'POST',
            headers: svcHeaders,
            body: {
              code: requestedCode,
              partner_name: partnerName,
              discount_pct: Number(inviteRow.discount_pct || 10),
              commission_pct: Number(inviteRow.commission_pct || 10),
              active: true,
              coupon_kind: 'affiliate',
            },
          });
          if (cpCreate.ok && Array.isArray(cpCreate.data) && cpCreate.data[0]) {
            autoActivatedCoupon = cpCreate.data[0];
            await sbFetch('/rest/v1/tiw_coupon_partners', {
              method: 'POST',
              headers: serviceOrAnonHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
              body: {
                coupon_id: autoActivatedCoupon.id,
                user_id: effectiveUserId,
                partner_email: email,
                partner_phone: whatsapp,
                partner_pix: pixKey || null,
                tier,
                notes: instagram || null,
              },
            });
            await sbFetch(`/rest/v1/tiw_partner_invites?id=eq.${encodeURIComponent(inviteRow.id)}`, {
              method: 'PATCH',
              headers: serviceOrAnonHeaders({ Prefer: 'return=minimal' }),
              body: { coupon_id: autoActivatedCoupon.id },
            });
            if (savedRow && savedRow.id) {
              await sbFetch(`/rest/v1/tiw_partner_requests?id=eq.${savedRow.id}`, {
                method: 'PATCH',
                headers: serviceOrAnonHeaders({ Prefer: 'return=minimal' }),
                body: { status: 'aprovado', coupon_id: autoActivatedCoupon.id, reviewed_at: new Date().toISOString() },
              });
            }
            if (Number(inviteRow.commission_pct || 10) > 0) {
              const wRes = await provisionWelcomeCoupon({
                headers: svcHeaders,
                affiliateCode: requestedCode,
                partnerName,
                userId: effectiveUserId,
                partnerEmail: email,
                partnerPhone: whatsapp,
              });
              autoWelcomeCoupon = wRes.coupon || null;
            }
          }
        }
      }

      const comm = await dispatchCommEvent(
        autoActivatedCoupon ? 'affiliate.approved' : 'affiliate.applied',
        {
          subject: autoActivatedCoupon
            ? `Cupom ${requestedCode} ativado via Convite VIP!`
            : `Nova candidatura de afiliado: ${requestedCode} (${partnerName})`,
          staffSummary: `${autoActivatedCoupon ? '★ CONVITE VIP ATIVADO' : '📩 NOVA CANDIDATURA AFILIADO'}: *${requestedCode}* · ${partnerName} (${email} · Zap: ${whatsapp}) · ${qual.tier_label} (${qual.score}/100)${autoWelcomeCoupon ? ` + 35%: ${autoWelcomeCoupon.code}` : ''}`,
          recipientPhone: whatsapp,
          recipientEmail: email,
          vars: {
            name: partnerName,
            code: requestedCode,
            discount_pct: inviteRow ? inviteRow.discount_pct : 10,
            commission_pct: inviteRow ? inviteRow.commission_pct : 10,
            share_url: buildShareUrl(requestedCode),
            action_url: 'https://tiwshirts.space/parceiros',
            welcome_block: formatWelcomeCommBlock(autoWelcomeCoupon),
          },
        }
      );

      const siteUrl = (process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space').replace(/\/$/, '');
      const thankStatus = autoActivatedCoupon ? 'aprovado' : 'pendente';

      return res.status(201).json({
        success: true,
        saved_in_db: true,
        account_created: Boolean(createdUserId),
        email_confirmed: Boolean(createdUserId || (authUser && authUser.emailVerified)),
        auto_activated: Boolean(autoActivatedCoupon),
        code: requestedCode,
        share_url: buildShareUrl(requestedCode),
        welcome_coupon: autoWelcomeCoupon,
        qualification: qual,
        thank_you_url: `${siteUrl}/parceiros-obrigado?codigo=${encodeURIComponent(requestedCode)}&status=${thankStatus}`,
        request: savedRow,
        wa_notify_manager: `https://wa.me/5515981512083?text=${encodeURIComponent(
          `Fala TiwShirts! Acabei de enviar meu cadastro de parceiro com o código *${requestedCode}* (${partnerName} · ${email}).`
        )}`,
        comm_wa_url: comm.wa_url,
        comm_channels: comm.channels || {},
      });
    }

    // =========================================================================
    // 2. AUTENTICAÇÃO (PARCEIRO OU GESTOR DE PARCEIROS / ADMIN)
    // =========================================================================
    const [auth, staff] = await Promise.all([getAuthenticatedUser(req), getStaffContext(req)]);
    const isPartnerManager = Boolean(staff && ['admin', 'gestor_parceiros'].includes(staff.role));

    if (!auth && !isPartnerManager) {
      return res.status(401).json({ success: false, error: 'Faça login para acessar seu painel de parceiro.' });
    }

    const userHeaders = {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${(auth && auth.token) || (staff && staff.token)}`,
      'Content-Type': 'application/json',
    };

    // ================= GET =================
    if (req.method === 'GET') {
      const scope = (req.query && req.query.scope) || (isPartnerManager ? 'admin' : 'partner');

      if (scope === 'admin') {
        if (!isPartnerManager) {
          return res.status(403).json({ success: false, error: 'Acesso restrito ao Gestor de Parceiros ou Admin.' });
        }
        let [reqsRes, invsRes, payRes] = await Promise.all([
          sbFetch('/rest/v1/tiw_partner_requests?select=*&order=created_at.desc', { headers: userHeaders }),
          sbFetch('/rest/v1/tiw_partner_invites?select=*&order=created_at.desc&limit=50', { headers: userHeaders }),
          sbFetch('/rest/v1/tiw_payout_requests?select=*&order=created_at.desc&limit=50', { headers: userHeaders }),
        ]);

        if (!invsRes.ok && invsRes.status === 403 && getServiceKey()) {
          invsRes = await sbFetch('/rest/v1/tiw_partner_invites?select=*&order=created_at.desc&limit=50', {
            headers: serviceOrAnonHeaders(),
          });
        }

        return res.status(200).json({
          success: true,
          setup_required: !reqsRes.ok && isMissingTableError(reqsRes),
          requests: reqsRes.ok && Array.isArray(reqsRes.data) ? reqsRes.data : [],
          invites: invsRes.ok && Array.isArray(invsRes.data) ? invsRes.data : [],
          payouts: payRes.ok && Array.isArray(payRes.data) ? payRes.data : [],
        });
      }

      // Se for Gestor de Parceiros / Admin, disponibiliza lista de cupons e permite visualizar como qualquer afiliado
      let availableCoupons = [];
      let welcomeCoupons = [];
      let rawCoupons = [];
      let rawPartners = [];
      if (isPartnerManager) {
        const [cpAllRes, ptAllRes] = await Promise.all([
          sbFetch('/rest/v1/tiw_coupons?select=id,code,partner_name,discount_pct,commission_pct,active,max_uses,uses_count,expires_at,created_at,coupon_kind,parent_coupon_code&order=created_at.desc', { headers: staff.headers }),
          sbFetch('/rest/v1/tiw_coupon_partners?select=coupon_id,user_id,partner_email,partner_phone,partner_pix,notes', { headers: staff.headers }),
        ]);
        rawCoupons = cpAllRes.ok && Array.isArray(cpAllRes.data) ? cpAllRes.data : [];
        rawPartners = ptAllRes.ok && Array.isArray(ptAllRes.data) ? ptAllRes.data : [];
        const ptMap = new Map(rawPartners.map((p) => [p.coupon_id, p]));
        availableCoupons = rawCoupons
          .filter((c) => (c.coupon_kind || 'affiliate') !== 'welcome_35')
          .map((c) => {
            const p = ptMap.get(c.id) || {};
            return {
              id: c.id,
              code: c.code,
              partner_name: c.partner_name,
              active: Boolean(c.active),
              coupon_kind: c.coupon_kind || 'affiliate',
              partner_email: p.partner_email || '',
              has_portal_access: Boolean(p.user_id || p.partner_email),
            };
          });
        welcomeCoupons = rawCoupons
          .filter((c) => c.coupon_kind === 'welcome_35')
          .map((c) => {
            const p = ptMap.get(c.id) || {};
            const maxUses = c.max_uses != null ? Number(c.max_uses) : 1;
            const usesCount = Number(c.uses_count || 0);
            return {
              id: c.id,
              code: c.code,
              partner_name: c.partner_name,
              discount_pct: Number(c.discount_pct || 35),
              commission_pct: Number(c.commission_pct || 0),
              active: Boolean(c.active),
              max_uses: maxUses,
              uses_count: usesCount,
              used: usesCount >= maxUses,
              expires_at: c.expires_at,
              parent_coupon_code: c.parent_coupon_code || null,
              partner_email: p.partner_email || '',
              partner_phone: p.partner_phone || '',
              share_url: buildShareUrl(c.code),
            };
          });

        const asCoupon = normalizeCouponCode(req.query && req.query.as_coupon);
        if (asCoupon) {
          const targetCoupon = rawCoupons.find((c) => normalizeCouponCode(c.code) === asCoupon);
          if (!targetCoupon) {
            return res.status(404).json({ success: false, error: 'Cupom não encontrado para visualização.' });
          }
          const targetPartner = rawPartners.find((p) => p.coupon_id === targetCoupon.id) || {};
          let ordPrevRes = await sbFetch(
            `/rest/v1/tiw_orders?coupon_code=ilike.${encodeURIComponent(asCoupon)}&select=order_id,coupon_code,status,subtotal,total,commission_pct,commission_amount,commission_status,delivered_at,customer,created_at&order=created_at.desc&limit=100`,
            { headers: staff.headers }
          );
          if (!ordPrevRes.ok && isMissingTableError(ordPrevRes)) {
            ordPrevRes = await sbFetch(
              `/rest/v1/tiw_orders?coupon_code=ilike.${encodeURIComponent(asCoupon)}&select=order_id,coupon_code,status,subtotal,total,commission_pct,commission_amount,commission_status,customer,created_at&order=created_at.desc&limit=100`,
              { headers: staff.headers }
            );
          }
          const [payPrevRes, reqPrevRes] = await Promise.all([
            sbFetch(`/rest/v1/tiw_payout_requests?coupon_code=eq.${encodeURIComponent(asCoupon)}&select=*&order=created_at.desc&limit=50`, { headers: staff.headers }),
            sbFetch(`/rest/v1/tiw_partner_requests?requested_code=eq.${encodeURIComponent(asCoupon)}&select=*&order=created_at.desc&limit=20`, { headers: staff.headers }),
          ]);

          const previewOrdersRaw = ordPrevRes.ok && Array.isArray(ordPrevRes.data) ? ordPrevRes.data : [];
          const nowMs = Date.now();
          const previewOrders = previewOrdersRaw.map((o) => {
            const rel = isOrderCommissionReleased(o, nowMs);
            return {
              order_id: o.order_id,
              coupon_code: o.coupon_code,
              status: o.status,
              subtotal: o.subtotal,
              total: o.total,
              commission_pct: o.commission_pct,
              commission_amount: o.commission_amount,
              commission_status: o.commission_status,
              delivered_at: rel.deliveredAt || o.delivered_at || null,
              release_at: rel.releaseAt,
              commission_released: rel.released,
              created_at: o.created_at,
            };
          });
          const previewPayouts = payPrevRes.ok && Array.isArray(payPrevRes.data) ? payPrevRes.data : [];
          const previewRequests = reqPrevRes.ok && Array.isArray(reqPrevRes.data) ? reqPrevRes.data : [];
          const previewBal = computeAffiliateBalances(previewOrdersRaw, { couponCode: asCoupon, now: nowMs });

          const previewCouponMetrics = {
            coupon_id: targetCoupon.id,
            code: targetCoupon.code,
            partner_name: targetCoupon.partner_name,
            discount_pct: Number(targetCoupon.discount_pct || 0),
            commission_pct: Number(targetCoupon.commission_pct || 0),
            active: Boolean(targetCoupon.active),
            max_uses: targetCoupon.max_uses,
            uses_count: Number(targetCoupon.uses_count || 0),
            expires_at: targetCoupon.expires_at,
            created_at: targetCoupon.created_at,
            coupon_kind: targetCoupon.coupon_kind || 'affiliate',
            parent_coupon_code: targetCoupon.parent_coupon_code || null,
            orders_total: previewBal.orders_total,
            orders_paid: previewBal.orders_paid,
            sales_paid: previewBal.sales_paid,
            commission_released: previewBal.commission_released,
            commission_pending_release: previewBal.commission_pending_release,
            commission_pending: previewBal.commission_pending,
            commission_paid: previewBal.commission_paid,
            commission_awaiting_payment: previewBal.commission_awaiting_payment,
            share_url: buildShareUrl(targetCoupon.code),
          };

          const linkedWelcome = rawCoupons.find(
            (w) => w.coupon_kind === 'welcome_35' && normalizeCouponCode(w.parent_coupon_code) === asCoupon
          );
          const previewWelcomeMetrics = linkedWelcome
            ? {
                coupon_id: linkedWelcome.id,
                code: linkedWelcome.code,
                partner_name: linkedWelcome.partner_name,
                discount_pct: Number(linkedWelcome.discount_pct || 35),
                commission_pct: Number(linkedWelcome.commission_pct || 0),
                active: Boolean(linkedWelcome.active),
                max_uses: linkedWelcome.max_uses,
                uses_count: Number(linkedWelcome.uses_count || 0),
                expires_at: linkedWelcome.expires_at,
                created_at: linkedWelcome.created_at,
                coupon_kind: 'welcome_35',
                parent_coupon_code: linkedWelcome.parent_coupon_code || asCoupon,
                orders_total: 0,
                orders_paid: 0,
                sales_paid: 0,
                commission_released: 0,
                commission_pending_release: 0,
                commission_pending: 0,
                commission_paid: 0,
                commission_awaiting_payment: 0,
                share_url: buildShareUrl(linkedWelcome.code),
              }
            : null;

          return res.status(200).json({
            success: true,
            is_staff: true,
            admin_preview: {
              active: true,
              code: targetCoupon.code,
              partner_name: targetCoupon.partner_name,
              partner_email: targetPartner.partner_email || '',
              partner_phone: targetPartner.partner_phone || '',
              partner_pix: targetPartner.partner_pix || '',
              has_portal_access: Boolean(targetPartner.user_id || targetPartner.partner_email),
            },
            available_coupons: availableCoupons,
            welcome_coupons: welcomeCoupons,
            user: { id: staff.user.id, email: staff.email },
            requests: previewRequests,
            coupons: previewWelcomeMetrics ? [previewCouponMetrics, previewWelcomeMetrics] : [previewCouponMetrics],
            orders: previewOrders,
            payouts: previewPayouts,
          });
        }
      }

      // Partner View: busca solicitações (por user_id ou email), dashboard de cupons, extrato de pedidos e saques Pix!
      const [reqsRes, dashRes, ordRes, payRes] = await Promise.all([
        sbFetch('/rest/v1/tiw_partner_requests?select=*&order=created_at.desc', { headers: userHeaders }),
        sbFetch('/rest/v1/rpc/get_my_partner_dashboard', { method: 'POST', headers: userHeaders, body: {} }),
        sbFetch('/rest/v1/rpc/get_my_partner_orders', { method: 'POST', headers: userHeaders, body: {} }),
        sbFetch('/rest/v1/tiw_payout_requests?select=*&order=created_at.desc', { headers: userHeaders }),
      ]);

      // Auto-cria solicitação a partir do user_metadata se ainda não existir nenhuma
      let requests = reqsRes.ok && Array.isArray(reqsRes.data) ? reqsRes.data : [];
      const meta = (auth && auth.user && auth.user.user_metadata) || {};
      const metaCode = normalizeCouponCode(meta.requested_code);
      if (requests.length === 0 && metaCode && metaCode.length >= 3 && meta.partner_name && meta.whatsapp) {
        const autoIns = await sbFetch('/rest/v1/tiw_partner_requests', {
          method: 'POST',
          headers: { ...userHeaders, Prefer: 'return=representation' },
          body: {
            user_id: auth.user.id,
            email: auth.email,
            partner_name: String(meta.partner_name).trim(),
            requested_code: metaCode,
            instagram: meta.instagram ? String(meta.instagram).trim() : null,
            whatsapp: String(meta.whatsapp).trim(),
            pix_key: meta.pix_key ? String(meta.pix_key).trim() : '',
            notes: meta.notes ? String(meta.notes).trim() : null,
            status: 'pendente',
          },
        });
        if (autoIns.ok && Array.isArray(autoIns.data)) requests = autoIns.data;
      }

      const rawPartnerOrders = ordRes.ok && Array.isArray(ordRes.data) ? ordRes.data : [];
      const partnerNowMs = Date.now();
      const enrichedPartnerOrders = rawPartnerOrders.map((o) => {
        const rel = isOrderCommissionReleased(o, partnerNowMs);
        return {
          ...o,
          delivered_at: rel.deliveredAt || o.delivered_at || null,
          release_at: rel.releaseAt,
          commission_released: rel.released,
        };
      });

      const coupons = Array.isArray(dashRes.data)
        ? dashRes.data.map((c) => {
            const bal = rawPartnerOrders.length
              ? computeAffiliateBalances(rawPartnerOrders, { couponCode: c.code, now: partnerNowMs })
              : null;
            return {
              ...c,
              coupon_kind: c.coupon_kind || 'affiliate',
              parent_coupon_code: c.parent_coupon_code || null,
              discount_pct: Number(c.discount_pct || 0),
              commission_pct: Number(c.commission_pct || 0),
              orders_total: bal ? bal.orders_total : Number(c.orders_total || 0),
              orders_paid: bal ? bal.orders_paid : Number(c.orders_paid || 0),
              sales_paid: bal ? bal.sales_paid : Number(c.sales_paid || 0),
              commission_released: bal ? bal.commission_released : Number(c.commission_released || 0),
              commission_pending_release: bal
                ? bal.commission_pending_release
                : Number(c.commission_pending_release !== undefined ? c.commission_pending_release : c.commission_pending || 0),
              commission_pending: bal ? bal.commission_pending : Number(c.commission_pending || 0),
              commission_paid: bal ? bal.commission_paid : Number(c.commission_paid || 0),
              commission_awaiting_payment: bal ? bal.commission_awaiting_payment : Number(c.commission_awaiting_payment || 0),
              share_url: buildShareUrl(c.code),
            };
          })
        : [];

      return res.status(200).json({
        success: true,
        is_staff: isPartnerManager,
        available_coupons: isPartnerManager ? availableCoupons : [],
        welcome_coupons: isPartnerManager ? welcomeCoupons : [],
        user: { id: (auth && auth.user && auth.user.id) || (staff && staff.user && staff.user.id), email: (auth && auth.email) || (staff && staff.email) },
        requests,
        coupons,
        orders: enrichedPartnerOrders,
        payouts: payRes.ok && Array.isArray(payRes.data) ? payRes.data : [],
      });
    }

    // ================= POST (Create VIP Invite, Request Payout, or Partner New Coupon) =================
    if (req.method === 'POST') {
      // Gestor de Parceiros cria Link de Convite VIP
      if (body.action === 'create_invite') {
        if (!isPartnerManager) {
          return res.status(403).json({ success: false, error: 'Apenas o Gestor de Parceiros ou Admin pode gerar convites VIP.' });
        }
        const tierKey = TIER_PRESETS[body.tier] ? body.tier : '10_10';
        const preset = TIER_PRESETS[tierKey];
        const token = 'VIP-' + randomCode(6);
        const suggestedCode = body.suggested_code ? normalizeCouponCode(body.suggested_code) : null;
        const invitePayload = {
          token,
          suggested_code: suggestedCode,
          partner_name: String(body.partner_name || '').trim(),
          partner_email: String(body.partner_email || '').toLowerCase().trim(),
          partner_whatsapp: String(body.partner_whatsapp || '').trim(),
          discount_pct: Number(body.discount_pct ?? preset.discount_pct),
          commission_pct: Number(body.commission_pct ?? preset.commission_pct),
          tier: tierKey,
          auto_approve: body.auto_approve !== false,
        };

        let invRes = await sbFetch('/rest/v1/tiw_partner_invites', {
          method: 'POST',
          headers: { ...userHeaders, Prefer: 'return=representation' },
          body: invitePayload,
        });

        if (!invRes.ok && invRes.status === 403 && getServiceKey()) {
          invRes = await sbFetch('/rest/v1/tiw_partner_invites', {
            method: 'POST',
            headers: serviceOrAnonHeaders({ Prefer: 'return=representation' }),
            body: invitePayload,
          });
        }

        if (!invRes.ok) {
          if (isMissingTableError(invRes)) {
            return res.status(503).json({
              success: false,
              setup_required: true,
              error: 'Rode supabase_erp_afiliados_comms.sql no Supabase para ativar Convites VIP.',
            });
          }
          return res.status(invRes.status).json({ success: false, error: 'Não foi possível criar o convite.' });
        }

        const inviteUrl = `https://tiwshirts.space/parceiros?convite=${encodeURIComponent(token)}${suggestedCode ? `&codigo=${encodeURIComponent(suggestedCode)}` : ''}`;
        return res.status(201).json({
          success: true,
          invite: Array.isArray(invRes.data) ? invRes.data[0] : invRes.data,
          invite_url: inviteUrl,
        });
      }

      // Parceiro solicita Saque Pix (posse, saldo e duplicidade validados no servidor)
      if (body.action === 'request_payout') {
        const code = normalizeCouponCode(body.coupon_code);
        const pixKey = String(body.pix_key || '').trim();
        if (!code || !pixKey) {
          return res.status(400).json({ success: false, error: 'Informe o cupom e a chave Pix.' });
        }

        const [dashRes, ordRes, pendingRes] = await Promise.all([
          sbFetch('/rest/v1/rpc/get_my_partner_dashboard', { method: 'POST', headers: userHeaders, body: {} }),
          sbFetch('/rest/v1/rpc/get_my_partner_orders', { method: 'POST', headers: userHeaders, body: {} }),
          sbFetch(
            `/rest/v1/tiw_payout_requests?coupon_code=eq.${encodeURIComponent(code)}&status=eq.solicitado&select=id&limit=1`,
            { headers: userHeaders }
          ),
        ]);

        const ownedCoupon = Array.isArray(dashRes.data)
          ? dashRes.data.find((c) => normalizeCouponCode(c.code) === code)
          : null;
        if (!ownedCoupon) {
          return res.status(403).json({ success: false, error: 'Cupom não vinculado à sua conta.' });
        }
        if (pendingRes.ok && Array.isArray(pendingRes.data) && pendingRes.data.length > 0) {
          return res.status(409).json({ success: false, error: 'Já existe uma solicitação de saque em andamento para este cupom.' });
        }

        const partnerOrdersList = ordRes.ok && Array.isArray(ordRes.data) ? ordRes.data : [];
        const bal = computeAffiliateBalances(partnerOrdersList, { couponCode: code });
        let serverAmount = bal.commission_released;
        const partnerDoc = String(body.partner_doc || '').trim().slice(0, 40);

        if (serverAmount <= 0) {
          const hasAwaitingWindow = bal.commission_pending_release > 0 || Number(ownedCoupon.commission_pending || 0) > 0;
          return res.status(400).json({
            success: false,
            error: hasAwaitingWindow
              ? 'Suas comissões pagas ainda estão no prazo de garantia (entrega + 7 dias do CDC). Assim que liberar R$ 50,00 ou mais, o saque Pix é destravado.'
              : 'Sem saldo liberado disponível para saque neste cupom.',
          });
        }
        if (serverAmount < 50) {
          return res.status(400).json({
            success: false,
            error: `O valor mínimo para saque Pix é R$ 50,00 em comissões liberadas (após entrega + 7 dias). Saldo liberado neste cupom: R$ ${serverAmount.toFixed(2).replace('.', ',')}.`,
          });
        }

        const payIns = await sbFetch('/rest/v1/tiw_payout_requests', {
          method: 'POST',
          headers: { ...userHeaders, Prefer: 'return=representation' },
          body: {
            user_id: auth.user.id,
            partner_email: auth.email,
            coupon_code: code,
            amount: serverAmount,
            pix_key: pixKey,
            status: 'solicitado',
            ...(partnerDoc ? { receipt_note: 'Doc fiscal: ' + partnerDoc } : {}),
          },
        });
        if (!payIns.ok) {
          return res.status(payIns.status).json({
            success: false,
            error: isMissingTableError(payIns)
              ? 'Tabela de saques ainda não migrada no Supabase.'
              : 'Não foi possível registrar solicitação de saque.',
          });
        }
        await dispatchCommEvent('affiliate.payout_requested', {
          subject: `Solicitação de Saque Pix: ${code} (R$ ${serverAmount.toFixed(2)})`,
          staffSummary: `💸 *SAQUE SOLICITADO*: Cupom *${code}* (${auth.email}) pediu R$ ${serverAmount.toFixed(2).replace('.', ',')} no Pix: \`${pixKey}\``,
        });
        return res.status(201).json({ success: true, payout: Array.isArray(payIns.data) ? payIns.data[0] : payIns.data });
      }

      // Parceiro logado solicita novo cupom
      const requestedCode = normalizeCouponCode(body.requested_code || body.code);
      const partnerName = String(body.partner_name || '').trim();
      const instagram = String(body.instagram || '').trim();
      const whatsapp = String(body.whatsapp || '').trim();
      const pixKey = String(body.pix_key || '').trim();
      const notes = String(body.notes || '').trim();
      const profileType = String(body.profile_type || '').trim();
      const audienceSize = String(body.audience_size || '').trim();
      const brandConnection = String(body.brand_connection || '').trim();

      if (!requestedCode || requestedCode.length < 3 || !partnerName || !whatsapp) {
        return res.status(400).json({ success: false, error: 'Preencha código (mín. 3 letras), nome e WhatsApp.' });
      }

      const checkRes = await sbFetch(`/rest/v1/tiw_coupons?code=eq.${encodeURIComponent(requestedCode)}&select=code&limit=1`, {
        headers: anonHeaders(),
      });
      if (checkRes.ok && Array.isArray(checkRes.data) && checkRes.data.length > 0) {
        return res.status(409).json({ success: false, error: `O código ${requestedCode} já está em uso.` });
      }

      const qual = await qualifyPartnerApplication({
        partnerName,
        instagram,
        profileType,
        audienceSize,
        brandConnection,
        notes,
      });

      const insertRes = await sbFetch('/rest/v1/tiw_partner_requests', {
        method: 'POST',
        headers: { ...userHeaders, Prefer: 'return=representation' },
        body: {
          user_id: auth.user.id,
          email: auth.email,
          partner_name: partnerName,
          requested_code: requestedCode,
          instagram: instagram || null,
          whatsapp,
          pix_key: pixKey || '',
          notes: notes || null,
          profile_type: profileType || null,
          audience_size: audienceSize || null,
          brand_connection: brandConnection || null,
          qualification_score: qual.score,
          qualification_tier: qual.tier,
          qualification_summary: qual.summary,
          status: 'pendente',
        },
      });
      if (!insertRes.ok) {
        return res.status(insertRes.status).json({ success: false, error: 'Não foi possível enviar a solicitação.' });
      }
      await dispatchCommEvent('affiliate.applied', {
        subject: `Nova solicitação de cupom: ${requestedCode}`,
        staffSummary: `📩 Solicitação de cupom *${requestedCode}* por ${partnerName} (${auth.email}) · ${qual.tier_label} (${qual.score}/100)`,
        recipientPhone: whatsapp,
        recipientEmail: auth.email,
        vars: { name: partnerName, code: requestedCode, action_url: 'https://tiwshirts.space/parceiros' },
      });
      return res.status(201).json({ success: true, request: Array.isArray(insertRes.data) ? insertRes.data[0] : insertRes.data, qualification: qual });
    }

    // ================= PATCH (Approve/Reject Request OR Pay Payout) =================
    if (req.method === 'PATCH') {
      if (!isPartnerManager) {
        return res.status(403).json({ success: false, error: 'Apenas o Gestor de Parceiros ou Admin pode executar esta ação.' });
      }
      const headers = staff.headers;

      if (body.action === 'pay_payout') {
        const payoutId = Number(body.id);
        if (!Number.isInteger(payoutId) || payoutId <= 0) {
          return res.status(400).json({ success: false, error: 'ID de saque inválido.' });
        }
        const claimRes = await sbFetch(
          `/rest/v1/tiw_payout_requests?id=eq.${payoutId}&status=eq.solicitado`,
          {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=representation' },
            body: { status: 'pago', paid_at: new Date().toISOString(), receipt_note: body.receipt_note || 'Pago via Pix' },
          }
        );
        const pr = claimRes.ok && Array.isArray(claimRes.data) ? claimRes.data[0] : null;
        if (!pr) {
          return res.status(409).json({ success: false, error: 'Solicitação de saque não encontrada ou já liquidada.' });
        }

        let relOrdRes = await sbFetch(
          `/rest/v1/tiw_orders?coupon_code=eq.${encodeURIComponent(pr.coupon_code)}&status=eq.entregue&commission_status=eq.pendente&select=order_id,coupon_code,status,commission_status,commission_amount,delivered_at,customer`,
          { headers }
        );
        if (!relOrdRes.ok && isMissingTableError(relOrdRes)) {
          relOrdRes = await sbFetch(
            `/rest/v1/tiw_orders?coupon_code=eq.${encodeURIComponent(pr.coupon_code)}&status=eq.entregue&commission_status=eq.pendente&select=order_id,coupon_code,status,commission_status,commission_amount,customer`,
            { headers }
          );
        }
        const candidateOrders = relOrdRes.ok && Array.isArray(relOrdRes.data) ? relOrdRes.data : [];
        const releasedIds = computeAffiliateBalances(candidateOrders, { couponCode: pr.coupon_code }).released_order_ids;
        if (releasedIds.length > 0) {
          const inList = releasedIds.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',');
          await sbFetch(
            `/rest/v1/tiw_orders?order_id=in.(${encodeURIComponent(inList)})&commission_status=eq.pendente`,
            {
              method: 'PATCH',
              headers: { ...headers, Prefer: 'return=minimal' },
              body: { commission_status: 'pago', commission_paid_at: new Date().toISOString() },
            }
          );
        } else {
          await sbFetch(
            `/rest/v1/tiw_orders?coupon_code=eq.${encodeURIComponent(pr.coupon_code)}&status=eq.entregue&commission_status=eq.pendente`,
            {
              method: 'PATCH',
              headers: { ...headers, Prefer: 'return=minimal' },
              body: { commission_status: 'pago', commission_paid_at: new Date().toISOString() },
            }
          );
        }

        const comm = await dispatchCommEvent(
          'affiliate.payout_paid',
          {
            subject: `Pix de comissão enviado! (${pr.coupon_code})`,
            staffSummary: `✅ Saque Pix pago p/ *${pr.coupon_code}*: R$ ${Number(pr.amount).toFixed(2).replace('.', ',')}`,
            recipientEmail: pr.partner_email,
            vars: {
              name: pr.coupon_code,
              code: pr.coupon_code,
              amount: 'R$ ' + Number(pr.amount).toFixed(2).replace('.', ','),
              action_url: 'https://tiwshirts.space/parceiros',
            },
          },
          { headers }
        );
        return res.status(200).json({ success: true, comm_wa_url: comm.wa_url });
      }

      const requestId = Number(body.id);
      const action = String(body.action || '').trim().toLowerCase();
      if (!requestId || !['approve', 'reject'].includes(action)) {
        return res.status(400).json({ success: false, error: 'Informe id e action (approve ou reject).' });
      }

      const reqRes = await sbFetch(`/rest/v1/tiw_partner_requests?id=eq.${requestId}&select=*&limit=1`, { headers });
      const pr = reqRes.ok && Array.isArray(reqRes.data) ? reqRes.data[0] : null;
      if (!pr) return res.status(404).json({ success: false, error: 'Solicitação não encontrada.' });

      if (action === 'reject') {
        await sbFetch(`/rest/v1/tiw_partner_requests?id=eq.${requestId}`, {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=minimal' },
          body: {
            status: 'recusado',
            admin_notes: String(body.admin_notes || '').trim() || null,
            reviewed_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        });
        return res.status(200).json({ success: true, id: requestId, status: 'recusado' });
      }

      const code = normalizeCouponCode(body.code || pr.requested_code);
      const preset = TIER_PRESETS[body.tier || pr.tier] || TIER_PRESETS['10_10'];
      const discountPct = Number(body.discount_pct ?? preset.discount_pct);
      const commissionPct = Number(body.commission_pct ?? preset.commission_pct);

      const couponRes = await sbFetch('/rest/v1/tiw_coupons', {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=representation' },
        body: {
          code,
          partner_name: pr.partner_name,
          discount_pct: discountPct,
          commission_pct: commissionPct,
          active: true,
          coupon_kind: 'affiliate',
        },
      });

      if (!couponRes.ok) {
        return res.status(couponRes.status === 409 ? 409 : 400).json({
          success: false,
          error: couponRes.status === 409 ? `Já existe um cupom com o código ${code}.` : 'Não foi possível gerar o cupom.',
        });
      }

      const createdCoupon = Array.isArray(couponRes.data) ? couponRes.data[0] : couponRes.data;
      const partnerNotes = [pr.instagram, pr.notes].filter(Boolean).join(' · ');

      if (createdCoupon && createdCoupon.id) {
        const partnerBody = {
          coupon_id: createdCoupon.id,
          user_id: pr.user_id || null,
          partner_email: pr.email || null,
          partner_phone: pr.whatsapp || null,
          partner_pix: pr.pix_key || null,
          notes: partnerNotes || null,
          updated_at: new Date().toISOString(),
        };
        const pIns = await sbFetch('/rest/v1/tiw_coupon_partners', {
          method: 'POST',
          headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: partnerBody,
        });
        if (!pIns.ok) {
          // Fallback sem partner_email caso SQL novo ainda não tenha rodado
          delete partnerBody.partner_email;
          await sbFetch('/rest/v1/tiw_coupon_partners', {
            method: 'POST',
            headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: partnerBody,
          });
        }
      }

      let welcomeCoupon = null;
      if (createdCoupon && createdCoupon.id && commissionPct > 0) {
        const wRes = await provisionWelcomeCoupon({
          headers,
          affiliateCode: code,
          partnerName: pr.partner_name,
          userId: pr.user_id || null,
          partnerEmail: pr.email || null,
          partnerPhone: pr.whatsapp || null,
        });
        welcomeCoupon = wRes.coupon || null;
      }

      await sbFetch(`/rest/v1/tiw_partner_requests?id=eq.${requestId}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: {
          status: 'aprovado',
          coupon_id: createdCoupon ? createdCoupon.id : null,
          admin_notes: String(body.admin_notes || '').trim() || `Cupom ${code} aprovado (${discountPct}% OFF + ${commissionPct}% comissão)${welcomeCoupon ? ` + boas-vindas 35% (${welcomeCoupon.code})` : ''}.`,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      });

      const comm = await dispatchCommEvent(
        'affiliate.approved',
        {
          subject: `Seu cupom ${code} na TiwShirts foi aprovado!`,
          staffSummary: `✅ Cupom *${code}* aprovado p/ ${pr.partner_name} (${discountPct}% OFF / ${commissionPct}% COM)${welcomeCoupon ? ` + cupom pessoal 35% (${welcomeCoupon.code})` : ''}`,
          recipientPhone: pr.whatsapp,
          recipientEmail: pr.email,
          vars: {
            name: pr.partner_name,
            code,
            discount_pct: discountPct,
            commission_pct: commissionPct,
            share_url: buildShareUrl(code),
            action_url: 'https://tiwshirts.space/parceiros',
            welcome_block: formatWelcomeCommBlock(welcomeCoupon),
          },
        },
        { headers }
      );

      return res.status(200).json({
        success: true,
        id: requestId,
        status: 'aprovado',
        comm_wa_url: comm.wa_url,
        comm_channels: comm.channels || {},
        comm_message: comm.message || '',
        welcome_coupon: welcomeCoupon,
        coupon: {
          ...createdCoupon,
          partner_phone: pr.whatsapp,
          partner_pix: pr.pix_key,
          share_url: buildShareUrl(code),
        },
      });
    }

    return res.status(405).json({ success: false, error: 'Método não permitido.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message || 'Erro interno no módulo de afiliados.' });
  }
}

partnerRequestsHandler.computeAffiliateBalances = computeAffiliateBalances;
partnerRequestsHandler.isOrderCommissionReleased = isOrderCommissionReleased;
partnerRequestsHandler.resolveDeliveredAtMs = resolveDeliveredAtMs;
partnerRequestsHandler.AFFILIATE_PAID_STATUSES = AFFILIATE_PAID_STATUSES;

module.exports = partnerRequestsHandler;
