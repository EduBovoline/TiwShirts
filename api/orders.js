// Vercel Serverless Function — /api/orders
// 1. InfinitePay Checkout Integrado (Pix R$ 0,00 + Cartão até 12x)
// 2. Pix EMV Direto na Tela (QR Code + Copia e Cola — Taxa R$ 0,00)
// 3. Suporte a cupons 10+10, cálculo exato em centavos e persistência no Supabase

const {
  WHATSAPP_TIW,
  setCors,
  anonHeaders,
  serviceOrAnonHeaders,
  getStaffContext,
  randomCode,
  safeTimingEqual,
  parseBody,
  sbFetch,
  isMissingTableError,
  fetchValidCoupon,
} = require('./_supabase');
const { quoteShippingOptions } = require('./shipping');
const { dispatchCommEvent } = require('./_comms');

const ALLOWED_ORDER_STATUSES = ['aguardando_pagamento', 'pago', 'producao', 'enviado', 'entregue', 'cancelado'];

const LINE_PRICES = {
  pf: 139.0,
  casca: 179.0,
  espacoso: 179.0,
};

const LINE_NAMES = {
  pf: 'Linha Clássica 30.1',
  casca: 'Linha OverHeavy 220g',
  espacoso: 'Linha OverLight Extra G',
};

function emvField(id, value) {
  const str = String(value);
  const len = String(str.length).padStart(2, '0');
  return `${id}${len}${str}`;
}

function crc16ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function buildPixPayload({ key, merchantName, merchantCity, amount, txid }) {
  const cleanKey = key || process.env.PIX_KEY || '+5515981512083';
  const name = (merchantName || 'TIWSHIRTS').slice(0, 25);
  const city = (merchantCity || 'SOROCABA').slice(0, 15);
  const cleanTxid = (txid || 'TIWSHIRTS').replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) || '***';

  const gui = emvField('00', 'br.gov.bcb.pix');
  const keyField = emvField('01', cleanKey);
  const mai = emvField('26', gui + keyField);

  const payload =
    emvField('00', '01') +
    mai +
    emvField('52', '0000') +
    emvField('53', '986') +
    (amount > 0 ? emvField('54', Number(amount).toFixed(2)) : '') +
    emvField('58', 'BR') +
    emvField('59', name) +
    emvField('60', city) +
    emvField('62', emvField('05', cleanTxid)) +
    '6304';

  return payload + crc16ccitt(payload);
}

async function createInfinitePayCheckout({ handle, orderId, orderNsu, items, shipping, customer, siteOrigin }) {
  const cleanHandle = String(handle || process.env.INFINITEPAY_HANDLE || 'edu_bovoline').replace(/^\$/, '').trim();
  const baseUrl = siteOrigin || process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space';
  const redirectUrl = `${baseUrl}/obrigado?pedido=${encodeURIComponent(orderId)}&status=pago`;
  const nsu = String(orderNsu || orderId).slice(0, 50);

  // Descrições neutras de vestuário para evitar bloqueios por palavras-chave nas adquirentes
  const infiniteItems = items.map((it) => {
    const parts = String(it.sku || '').split('_');
    const refCode = (parts[0] || 'tiw').toUpperCase();
    const lineLabel = LINE_NAMES[parts[1]] || it.fit || 'Streetwear';
    const colorLabel = (parts[2] || '').toUpperCase();
    const desc = `Camiseta TiwShirts ${lineLabel} ${colorLabel} (${it.size}) [${refCode}]`.replace(/\s+/g, ' ').trim();
    return {
      name: desc,
      description: desc,
      quantity: Number(it.qty) || 1,
      price: Number(it.discounted_unit_cents || Math.round(Number(it.unit_price) * 100)),
    };
  });

  if (shipping && Number(shipping.price) > 0) {
    const shipCents = Math.round(Number(shipping.price) * 100);
    const shipDesc = `Frete ${shipping.company || ''} ${shipping.name || ''}`.replace(/\s+/g, ' ').trim();
    infiniteItems.push({
      name: shipDesc,
      description: shipDesc,
      quantity: 1,
      price: shipCents,
    });
  }

  const cleanPhone = String((customer && customer.phone) || '').replace(/\D/g, '');
  const formattedPhone = cleanPhone
    ? (cleanPhone.startsWith('55') ? `+${cleanPhone}` : `+55${cleanPhone}`)
    : undefined;
  const cleanCep = String((customer && customer.cep) || '').replace(/\D/g, '');

  const queryParams = new URLSearchParams();
  queryParams.set(
    'items',
    JSON.stringify(
      infiniteItems.map((i) => ({
        name: i.name,
        price: i.price,
        quantity: i.quantity,
      }))
    )
  );
  queryParams.set('order_nsu', nsu);
  queryParams.set('redirect_url', redirectUrl);
  if (customer && customer.name) queryParams.set('customer_name', customer.name);
  if (customer && customer.email) queryParams.set('customer_email', customer.email);
  if (cleanPhone) queryParams.set('customer_cellphone', cleanPhone);
  if (cleanCep) queryParams.set('address_cep', cleanCep);

  let checkoutUrl = `https://checkout.infinitepay.io/${encodeURIComponent(cleanHandle)}?${queryParams.toString()}`;

  try {
    const webhookSecret = (process.env.INFINITEPAY_WEBHOOK_SECRET || '').trim();
    const webhookUrl = webhookSecret
      ? `${baseUrl}/api/orders?webhook=infinitepay&secret=${encodeURIComponent(webhookSecret)}`
      : `${baseUrl}/api/orders?webhook=infinitepay`;
    const apiPayload = {
      handle: cleanHandle,
      order_nsu: nsu,
      redirect_url: redirectUrl,
      webhook_url: webhookUrl,
      items: infiniteItems.map((i) => ({
        quantity: i.quantity,
        price: i.price,
        description: i.description,
      })),
    };
    if (customer && (customer.name || customer.email || formattedPhone)) {
      apiPayload.customer = {
        name: customer.name || undefined,
        email: customer.email || undefined,
        phone_number: formattedPhone,
      };
    }
    if (cleanCep && cleanCep.length === 8) {
      apiPayload.address = {
        cep: cleanCep,
        street: (customer && customer.address) || 'Endereco informado no pedido',
        number: 'SN',
      };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (process.env.INFINITEPAY_API_KEY) {
      headers['X-Api-Key'] = process.env.INFINITEPAY_API_KEY;
    }

    const endpoint = 'https://api.checkout.infinitepay.io/links';

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify(apiPayload),
    });
    if (resp && resp.ok) {
      const data = await resp.json();
      if (data && (data.url || data.checkout_url)) {
        checkoutUrl = data.url || data.checkout_url;
      }
    }
  } catch (e) {
    // Mantém a URL universal do Checkout Integrado InfinitePay
  }

  return checkoutUrl;
}

module.exports = async (req, res) => {
  setCors(res, 'GET, POST, PATCH, DELETE, OPTIONS', req);
  if (req.method === 'OPTIONS') return res.status(204).end();

  // GET: Consultar pedidos registrados (somente equipe autorizada)
  if (req.method === 'GET') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!['admin', 'gestor_loja', 'gestor_parceiros'].includes(staff.role)) {
      return res.status(403).json({ success: false, error: 'Permissão insuficiente para consultar pedidos.' });
    }
    try {
      const result = await sbFetch('/rest/v1/tiw_orders?select=*&order=created_at.desc', { headers: staff.headers });
      if (!result.ok) {
        const status = result.status === 401 || result.status === 403 ? result.status : 500;
        return res.status(status).json({ success: false, error: 'Erro ao consultar pedidos.' });
      }
      return res.status(200).json({ success: true, orders: Array.isArray(result.data) ? result.data : [] });
    } catch (e) {
      return res.status(500).json({ success: false, error: 'Erro interno ao consultar pedidos.' });
    }
  }

  // PATCH: Atualizar status do pedido ou comissão (somente Gestor da Loja / Parceiros / Admin)
  if (req.method === 'PATCH') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!['admin', 'gestor_loja', 'gestor_parceiros'].includes(staff.role)) {
      return res.status(403).json({ success: false, error: 'Permissão insuficiente para alterar pedidos.' });
    }
    try {
      const body = parseBody(req);
      const { order_id, status, commission_status, tracking_code } = body;
      if (!order_id) return res.status(400).json({ success: false, error: 'order_id obrigatório' });
      if (status && !ALLOWED_ORDER_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: 'Status de pedido inválido.' });
      }
      if (commission_status && !['pendente', 'pago', 'cancelado', 'sem_comissao'].includes(commission_status)) {
        return res.status(400).json({ success: false, error: 'Status de comissão inválido.' });
      }
      if (status && !['admin', 'gestor_loja'].includes(staff.role)) {
        return res.status(403).json({ success: false, error: 'Apenas Gestor da Loja ou Admin altera status operacional.' });
      }

      const headers = staff.headers;
      const patchData = {};
      if (status) patchData.status = status;
      if (tracking_code !== undefined) {
        patchData.tracking_code = String(tracking_code || '').trim() || null;
        if (patchData.tracking_code && status === 'enviado') {
          patchData.shipped_at = new Date().toISOString();
        }
      }
      if (status === 'cancelado') {
        patchData.commission_status = 'cancelado';
      } else if (commission_status) {
        patchData.commission_status = commission_status;
        if (commission_status === 'pago') {
          patchData.commission_paid_at = new Date().toISOString();
        }
      }

      if (Object.keys(patchData).length === 0) {
        return res.status(400).json({ success: false, error: 'Informe status ou commission_status.' });
      }

      let updRes = await sbFetch(`/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(order_id)}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: patchData,
      });

      if (!updRes.ok && isMissingTableError(updRes) && ('tracking_code' in patchData || 'shipped_at' in patchData)) {
        delete patchData.tracking_code;
        delete patchData.shipped_at;
        updRes = await sbFetch(`/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(order_id)}`, {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=representation' },
          body: patchData,
        });
      }

      if (!updRes.ok) {
        return res.status(updRes.status).json({ success: false, error: 'Erro ao atualizar pedido.' });
      }

      const updatedOrder = Array.isArray(updRes.data) && updRes.data[0] ? updRes.data[0] : null;
      let commResult = null;
      if (updatedOrder && status && ['pago', 'producao', 'enviado'].includes(status)) {
        const cust = updatedOrder.customer || {};
        const evMap = { pago: 'order.paid', producao: 'order.producao', enviado: 'order.enviado' };
        commResult = await dispatchCommEvent(
          evMap[status],
          {
            subject: `Atualização do Pedido ${order_id} · TiwShirts`,
            staffSummary: `📦 Pedido *${order_id}* movido para *${status.toUpperCase()}* (${cust.name || 'Cliente'})`,
            recipientPhone: cust.phone,
            recipientEmail: cust.email,
            vars: {
              name: cust.name || 'Cliente',
              order_id,
              total: 'R$ ' + Number(updatedOrder.total || 0).toFixed(2).replace('.', ','),
              tracking_code: tracking_code || updatedOrder.tracking_code || 'em breve',
              action_url: `https://tiwshirts.space/rastreio?pedido=${encodeURIComponent(order_id)}`,
            },
          },
          { headers }
        );
      }

      return res.status(200).json({ success: true, order_id, ...patchData, comm: commResult });
    } catch (e) {
      return res.status(e.statusCode || 500).json({ success: false, error: e.statusCode === 400 ? e.message : 'Erro interno ao atualizar pedido.' });
    }
  }

  // DELETE: Excluir pedido de teste não pago (somente Admin + guarda fiscal de 5 anos)
  if (req.method === 'DELETE') {
    const staff = await getStaffContext(req);
    if (!staff) {
      return res.status(401).json({ success: false, error: 'Autenticação administrativa necessária.' });
    }
    if (!staff.isAdmin) {
      return res.status(403).json({ success: false, error: 'Apenas o Admin Geral pode excluir pedidos.' });
    }
    const orderId = String((req.query && req.query.order_id) || '').trim();
    if (!orderId) {
      return res.status(400).json({ success: false, error: 'order_id obrigatório para exclusão.' });
    }
    try {
      const delRes = await sbFetch(
        `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(orderId)}&status=in.(aguardando_pagamento,cancelado)`,
        {
          method: 'DELETE',
          headers: { ...staff.headers, Prefer: 'return=representation' },
        }
      );
      if (!delRes.ok) {
        return res.status(delRes.status).json({ success: false, error: 'Erro ao excluir pedido.' });
      }
      if (!Array.isArray(delRes.data) || delRes.data.length === 0) {
        return res.status(409).json({
          success: false,
          error: 'Pedido não encontrado ou já pago/enviado (bloqueado pela guarda fiscal de 5 anos).',
        });
      }
      return res.status(200).json({ success: true, deleted_order_id: orderId });
    } catch (e) {
      return res.status(500).json({ success: false, error: 'Erro interno ao excluir pedido.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Método não permitido' });
  }

  try {
    const body = parseBody(req);

    // Webhook da InfinitePay (fail-closed + idempotência + baixa de estoque)
    if (req.query && req.query.webhook === 'infinitepay') {
      const expectedSecret = (process.env.INFINITEPAY_WEBHOOK_SECRET || '').trim();
      const providedSecret = String((req.query && req.query.secret) || req.headers['x-webhook-secret'] || '');
      if (!expectedSecret || !safeTimingEqual(providedSecret, expectedSecret)) {
        return res.status(401).json({ success: false, error: 'Webhook não autorizado.' });
      }

      const rawNsu = body.order_nsu || body.order_id || '';
      const orderMatch = String(rawNsu).match(/^(TIW-[A-Z0-9]+-[A-Z0-9]+)/i);
      const orderNsu = orderMatch ? orderMatch[1].toUpperCase() : String(rawNsu).trim();
      if (!orderNsu) {
        return res.status(400).json({ success: false, error: 'order_nsu ausente.' });
      }
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return res.status(503).json({ success: false, error: 'Service key indisponível.' });
      }

      try {
        const svcHeaders = serviceOrAnonHeaders({ Prefer: 'return=representation' });
        const upd = await sbFetch(
          `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(orderNsu)}&status=eq.aguardando_pagamento`,
          {
            method: 'PATCH',
            headers: svcHeaders,
            body: { status: 'pago' },
          }
        );
        if (!upd.ok) {
          console.error('Erro ao atualizar pedido via webhook:', upd.status);
          return res.status(500).json({ success: false, error: 'Falha ao confirmar pedido.' });
        }

        const paidOrder = Array.isArray(upd.data) ? upd.data[0] : null;
        if (paidOrder) {
          // Baixa atômica best-effort do estoque de peças prontas
          await sbFetch('/rest/v1/rpc/decrement_tiw_inventory', {
            method: 'POST',
            headers: svcHeaders,
            body: { p_items: paidOrder.items || [] },
          }).catch(() => {});

          const cust = paidOrder.customer || {};
          await dispatchCommEvent(
            'order.paid',
            {
              subject: `Pagamento confirmado! Obrigado pelo pedido ${orderNsu} · TiwShirts`,
              staffSummary: `✅ *PAGAMENTO CONFIRMADO (Webhook InfinitePay)* · Pedido *${orderNsu}* (${cust.name || 'Cliente'}) · R$ ${Number(paidOrder.total || 0).toFixed(2).replace('.', ',')}`,
              recipientPhone: cust.phone,
              recipientEmail: cust.email,
              vars: {
                name: cust.name || 'Cliente',
                order_id: orderNsu,
                total: 'R$ ' + Number(paidOrder.total || 0).toFixed(2).replace('.', ','),
                action_url: `https://tiwshirts.space/obrigado?pedido=${encodeURIComponent(orderNsu)}&status=pago`,
              },
            },
            { headers: svcHeaders }
          ).catch(() => {});
        }
        return res.status(200).json({
          success: true,
          received: true,
          updated: Boolean(paidOrder),
          order_nsu: orderNsu,
        });
      } catch (e) {
        console.error('Erro inesperado no webhook InfinitePay:', e.message);
        return res.status(500).json({ success: false, error: 'Erro interno no webhook.' });
      }
    }

    const { customer, items, payment_method, coupon_code, shipping, lgpd_accepted } = body;
    if (lgpd_accepted !== true) {
      return res.status(400).json({
        success: false,
        error: 'É obrigatório aceitar a Política de Privacidade (LGPD) e os Termos de Troca (CDC) para finalizar o pedido.',
      });
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
      return res.status(400).json({ success: false, error: 'Carrinho inválido ou vazio.' });
    }

    const cleanCustomerCep = String((customer && customer.cep) || '').replace(/\D/g, '');
    if (cleanCustomerCep.length !== 8) {
      return res.status(400).json({ success: false, error: 'Informe um CEP válido com 8 dígitos para calcular o frete.' });
    }

    let validCoupon = null;
    if (coupon_code) {
      const check = await fetchValidCoupon(coupon_code);
      if (check.valid) {
        validCoupon = check.coupon;
      } else if (!check.setupRequired) {
        return res.status(400).json({ success: false, error: check.message || 'Cupom inválido.' });
      }
    }

    const discountPct = validCoupon ? validCoupon.discount_pct : 0;
    const commissionPct = validCoupon ? validCoupon.commission_pct : 0;

    let subtotalCents = 0;
    let totalCents = 0;

    const normalizedItems = [];
    for (const it of items) {
      const sku = String((it && it.sku) || '').trim();
      const parts = sku.split('_');
      const lineId = parts[1];
      if (!sku || !lineId || !Object.prototype.hasOwnProperty.call(LINE_PRICES, lineId)) {
        return res.status(400).json({ success: false, error: 'SKU ou modelagem inválida no carrinho.' });
      }
      const qty = Number(it.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        return res.status(400).json({ success: false, error: 'Quantidade inválida no carrinho (1 a 50 por item).' });
      }
      const unitPrice = LINE_PRICES[lineId];
      const unitCents = Math.round(unitPrice * 100);
      const discountedUnitCents = Math.round((unitCents * (100 - discountPct)) / 100);

      subtotalCents += unitCents * qty;
      totalCents += discountedUnitCents * qty;

      normalizedItems.push({
        sku,
        qty,
        unit_price: Number((discountedUnitCents / 100).toFixed(2)),
        original_unit_price: Number((unitCents / 100).toFixed(2)),
        discounted_unit_cents: discountedUnitCents,
        name: String(it.name || 'Camiseta TiwShirts').slice(0, 80),
        fit: LINE_NAMES[lineId],
        size: String(it.size || 'M').slice(0, 12),
        lead: it.lead ? String(it.lead).slice(0, 60) : null,
      });
    }

    const subtotal = Number((subtotalCents / 100).toFixed(2));
    const productsTotal = Number((totalCents / 100).toFixed(2));
    const discountAmount = Number((subtotal - productsTotal).toFixed(2));

    // Validação estrita de frete no servidor (obrigatório com CEP 8 dígitos)
    let shippingAmount = 0;
    let shippingInfo = null;
    try {
      const serverQuote = await quoteShippingOptions({
        to_cep: cleanCustomerCep,
        items: normalizedItems,
      });
      if (serverQuote && serverQuote.success && Array.isArray(serverQuote.options) && serverQuote.options.length > 0) {
        const requestedServiceId = shipping ? Number(shipping.service_id || shipping.id) : null;
        const matched = (requestedServiceId
          ? serverQuote.options.find((opt) => Number(opt.service_id) === requestedServiceId)
          : null) || serverQuote.options[0];
        shippingAmount = Number(Number(matched.price || 0).toFixed(2));
        shippingInfo = {
          service_id: Number(matched.service_id || matched.id || 1),
          name: String(matched.name || ''),
          company: String(matched.company || 'Correios'),
          price: shippingAmount,
          delivery_days: Number(matched.delivery_days || 5),
          verified_server_side: true,
        };
      }
    } catch (e) {
      console.error('Erro ao cotar frete server-side:', e.message);
    }

    if (!shippingInfo || shippingAmount <= 0) {
      return res.status(503).json({
        success: false,
        error: 'Não foi possível validar o frete para este CEP agora. Tente novamente em instantes.',
      });
    }

    const total = Number((productsTotal + shippingAmount).toFixed(2));
    const commissionAmount = validCoupon ? Number(((productsTotal * commissionPct) / 100).toFixed(2)) : 0;
    const commissionStatus = validCoupon ? 'pendente' : 'sem_comissao';

    const ts = Date.now().toString(36).toUpperCase().slice(-4);
    const rand = randomCode(2);
    const orderId = `TIW-${ts}-${rand}`;
    const orderNsu = validCoupon ? `${orderId}-${validCoupon.code}`.slice(0, 50) : orderId;

    const pixCode = buildPixPayload({
      amount: total,
      txid: orderNsu.replace(/[^A-Z0-9]/g, ''),
    });

    const pixQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=10&data=${encodeURIComponent(pixCode)}`;

    const checkoutUrl = await createInfinitePayCheckout({
      orderId,
      orderNsu,
      items: normalizedItems,
      shipping: shippingInfo,
      customer,
    });

    const customerData = {
      name: String((customer && customer.name) || '').trim(),
      email: String((customer && customer.email) || '').trim(),
      phone: String((customer && customer.phone) || '').trim(),
      cpf: String((customer && customer.cpf) || '').trim(),
      address: String((customer && customer.address) || '').trim(),
      cep: cleanCustomerCep,
      shipping: shippingInfo,
      lgpd_accepted: true,
      lgpd_accepted_at: new Date().toISOString(),
      lgpd_version: 'politicas-v1-2026',
    };

    const baseRecord = {
      order_id: orderId,
      status: 'aguardando_pagamento',
      payment_method: payment_method || 'pix',
      total,
      customer: customerData,
      items: normalizedItems,
      pix_code: pixCode,
      checkout_url: checkoutUrl,
    };

    const extendedRecord = {
      ...baseRecord,
      subtotal,
      discount_amount: discountAmount,
      coupon_code: validCoupon ? validCoupon.code : null,
      commission_pct: commissionPct,
      commission_amount: commissionAmount,
      commission_status: commissionStatus,
    };

    const dbWriteHeaders = serviceOrAnonHeaders({ Prefer: 'return=minimal' });
    let persisted = false;
    try {
      const insertRes = await sbFetch('/rest/v1/tiw_orders', {
        method: 'POST',
        headers: dbWriteHeaders,
        body: extendedRecord,
      });

      if (insertRes.ok) {
        persisted = true;
      } else if (insertRes.status === 400 || isMissingTableError(insertRes)) {
        const baseRes = await sbFetch('/rest/v1/tiw_orders', {
          method: 'POST',
          headers: dbWriteHeaders,
          body: baseRecord,
        });
        persisted = Boolean(baseRes.ok);
        if (!baseRes.ok) console.error('Erro fallback baseRecord tiw_orders:', baseRes.status);
      } else {
        console.error('Erro ao gravar pedido no Supabase:', insertRes.status);
      }
    } catch (dbErr) {
      console.error('Exceção ao gravar pedido no Supabase:', dbErr.message);
    }

    if (!persisted) {
      return res.status(503).json({
        success: false,
        error: 'Não foi possível registrar seu pedido no servidor agora. Tente novamente ou finalize pelo WhatsApp (15 98151-2083).',
      });
    }

    const itemsSummary = normalizedItems.map((i) => `• ${i.qty}x ${i.name} (${i.fit}, ${i.size})`).join('\n');
    const couponLine = validCoupon
      ? `\n*Cupom aplicado:* ${validCoupon.code} (-${discountPct}% · Desc. R$ ${discountAmount.toFixed(2).replace('.', ',')})`
      : '';
    const shippingLine = shippingInfo
      ? `\n*Frete (${shippingInfo.company} ${shippingInfo.name}):* R$ ${shippingAmount.toFixed(2).replace('.', ',')} (até ${shippingInfo.delivery_days} dias úteis)`
      : '';
    const waPixText = encodeURIComponent(
      `Olá TiwShirts! Acabei de gerar o pedido *${orderId}* no valor de *R$ ${total.toFixed(2).replace('.', ',')}* via Pix.${couponLine}${shippingLine}\n\n` +
        `*Cliente:* ${customerData.name}\n` +
        `*WhatsApp:* ${customerData.phone}\n` +
        `*Endereço de Entrega:* ${customerData.address}, CEP ${customerData.cep}\n\n` +
        `*Peças:*\n${itemsSummary}\n\n` +
        `Segue o comprovante de pagamento!`
    );
    const waUrl = `https://wa.me/${WHATSAPP_TIW}?text=${waPixText}`;

    await dispatchCommEvent('order.created', {
      subject: `Recebemos seu pedido ${orderId} · TiwShirts`,
      staffSummary: `🛒 *NOVO PEDIDO ${orderId}*: R$ ${total.toFixed(2).replace('.', ',')} (${String(payment_method || 'pix').toUpperCase()}) · ${customerData.name}${validCoupon ? ` · Cupom ${validCoupon.code}` : ''}`,
      recipientPhone: customerData.phone,
      recipientEmail: customerData.email,
      vars: {
        name: customerData.name || 'Cliente',
        order_id: orderId,
        total: 'R$ ' + total.toFixed(2).replace('.', ','),
        action_url: checkoutUrl,
      },
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      order_id: orderId,
      order_nsu: orderNsu,
      status: 'aguardando_pagamento',
      payment_method: payment_method || 'pix',
      checkout_provider: 'infinitepay',
      subtotal,
      discount_amount: discountAmount,
      shipping_amount: shippingAmount,
      shipping: shippingInfo,
      total,
      coupon_code: validCoupon ? validCoupon.code : null,
      discount_pct: discountPct,
      commission_pct: commissionPct,
      commission_amount: commissionAmount,
      pix_code: pixCode,
      pix_qr_url: pixQrUrl,
      checkout_url: checkoutUrl,
      init_point: checkoutUrl,
      thank_you_url: `${(process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space').replace(/\/$/, '')}/obrigado?pedido=${encodeURIComponent(orderId)}`,
      wa_url: waUrl,
      customer: customerData,
      items: normalizedItems,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.statusCode === 400 ? err.message : 'Erro interno ao criar pedido.',
    });
  }
};
