// Vercel Serverless Function — /api/orders
// 1. Checkout Unificado InfinitePay (Pix Taxa Zero + Cartão até 12x) com confirmação por webhook
// 2. Suporte a cupons de parceiros, frete verificado Melhor Envio, cálculo exato em centavos e Supabase

const crypto = require('crypto');
const {
  WHATSAPP_TIW,
  setCors,
  anonHeaders,
  getServiceKey,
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
const { loadInventoryState, resolveSkuAvailability, COLORS, CATALOG } = require('./catalog');

const ALLOWED_ORDER_STATUSES = ['aguardando_pagamento', 'pago', 'producao', 'enviado', 'entregue', 'cancelado'];
const APPROVED_ORDER_STATUSES = ['pago', 'producao', 'enviado', 'entregue'];

function getStatusSecret() {
  return String(
    process.env.ORDER_STATUS_SECRET ||
      process.env.INFINITEPAY_WEBHOOK_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      'tiw-local-status-secret'
  ).trim();
}

function signOrderStatusToken(orderId) {
  const cleanId = String(orderId || '').trim().toUpperCase();
  if (!cleanId) return '';
  return crypto
    .createHmac('sha256', getStatusSecret())
    .update(`status:${cleanId}`)
    .digest('hex')
    .slice(0, 32);
}

function verifyOrderStatusToken(orderId, token) {
  const expected = signOrderStatusToken(orderId);
  const provided = String(token || '').trim();
  if (!expected || !provided) return false;
  return safeTimingEqual(provided, expected);
}

function classifyGatewayPaymentStatus(body) {
  const b = body && typeof body === 'object' ? body : {};
  const candidates = [
    b.payment_status,
    b.transaction_status,
    b.status,
    b.state,
    b.event,
    b.type,
    b.data && b.data.status,
    b.data && b.data.payment_status,
  ]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim().toLowerCase());

  const refusedTokens = [
    'refused',
    'declined',
    'failed',
    'denied',
    'canceled',
    'cancelled',
    'voided',
    'refunded',
    'chargeback',
    'expired',
    'rejected',
    'cancelado',
    'recusado',
    'payment_failed',
    'order.canceled',
    'order.cancelled',
    'transaction.failed',
  ];
  const pendingTokens = [
    'pending',
    'waiting',
    'waiting_payment',
    'processing',
    'in_process',
    'created',
    'unpaid',
    'authorized',
    'open',
    'aguardando',
    'aguardando_pagamento',
  ];
  const approvedTokens = [
    'paid',
    'approved',
    'succeeded',
    'captured',
    'confirmed',
    'completed',
    'settled',
    'pago',
    'order.paid',
    'payment.approved',
    'payment_approved',
  ];

  for (const val of candidates) {
    if (refusedTokens.some((tok) => val === tok || val.includes(tok))) return 'refused';
  }
  for (const val of candidates) {
    if (pendingTokens.some((tok) => val === tok || val.includes(tok))) return 'pending';
  }
  if (b.paid === false) return 'pending';
  for (const val of candidates) {
    if (approvedTokens.some((tok) => val === tok || val.includes(tok))) return 'approved';
  }
  if (b.paid === true) return 'approved';
  if (Number(b.paid_amount || 0) > 0) return 'approved';
  return 'pending';
}

function isPostPaymentCancelWebhook(body) {
  const b = body && typeof body === 'object' ? body : {};
  const vals = [b.payment_status, b.transaction_status, b.status, b.state, b.event, b.type, b.data && b.data.status, b.data && b.data.payment_status]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim().toLowerCase());
  const postTokens = ['refunded', 'chargeback', 'estornado', 'estorno', 'canceled', 'cancelled', 'order.canceled', 'order.cancelled'];
  return vals.some((val) => postTokens.some((tok) => val === tok || val.includes(tok)));
}

function buildPurchaseAnalyticsPayload(order) {
  const o = order && typeof order === 'object' ? order : {};
  const shipPrice =
    o.shipping_amount !== undefined && o.shipping_amount !== null
      ? Number(o.shipping_amount)
      : o.customer && o.customer.shipping && o.customer.shipping.price !== undefined
        ? Number(o.customer.shipping.price)
        : 0;
  const total = Number(Number(o.total || 0).toFixed(2));
  const discount = Number(Number(o.discount_amount || 0).toFixed(2));
  const subtotal = Number(Number(o.subtotal !== undefined && o.subtotal !== null ? o.subtotal : total).toFixed(2));
  const rawItems = Array.isArray(o.items) ? o.items : [];
  const items = rawItems.map((it) => ({
    item_id: String((it && it.sku) || ''),
    item_name: String((it && it.name) || 'Camiseta TiwShirts'),
    item_variant: [it && it.fit, it && it.size].filter(Boolean).join(' · '),
    price: Number(Number((it && (it.unit_price !== undefined ? it.unit_price : it.price)) || 0).toFixed(2)),
    quantity: Math.max(1, Number((it && it.qty) || 1)),
  }));

  const payload = {
    transaction_id: String(o.order_id || ''),
    currency: 'BRL',
    value: total,
    subtotal,
    discount,
    shipping: Number(Number(shipPrice || 0).toFixed(2)),
    items,
  };
  if (o.coupon_code) payload.coupon = String(o.coupon_code);
  return payload;
}

async function dispatchServerPurchaseEvent(purchasePayload) {
  if (!purchasePayload || !purchasePayload.transaction_id) return { sent: false };
  if (typeof ordersHandler._onPurchaseEvent === 'function') {
    await ordersHandler._onPurchaseEvent(purchasePayload);
  }
  const apiSecret = String(process.env.GA4_API_SECRET || '').trim();
  const measurementId = String(process.env.GA4_MEASUREMENT_ID || 'G-7QTQRLBB51').trim();
  if (!apiSecret || !measurementId) {
    return { sent: false, reason: 'ga4_api_secret_unset' };
  }
  const clientId = crypto
    .createHash('sha256')
    .update(`ga4:${purchasePayload.transaction_id}`)
    .digest('hex')
    .slice(0, 24);
  try {
    const mpUrl = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
    const resp = await fetch(mpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({
        client_id: `${clientId}.1`,
        events: [{ name: 'purchase', params: purchasePayload }],
      }),
    });
    return { sent: Boolean(resp && resp.ok), status: resp ? resp.status : 0 };
  } catch (e) {
    return { sent: false, error: e.message };
  }
}

const LINE_PRICES = {
  pf: 139.0,
  casca: 179.0,
  espacoso: 179.0,
};

const WHOLESALE_LINE_PRICES = {
  pf: 69.0,
  casca: 89.0,
  espacoso: 89.0,
};

const LINE_NAMES = {
  pf: 'Linha Clássica 30.1',
  casca: 'Linha OverHeavy 220g',
  espacoso: 'Linha OverLight Extra G',
};

const AVAILABILITY_LABELS = {
  PRONTA_ENTREGA: 'Pronta-Entrega',
  ENVIO_3_DIAS: 'Envio em 3 dias',
  PRE_COMPRA: 'Pré-Compra',
};

function resolveItemDetails(it) {
  const obj = it && typeof it === 'object' ? it : {};
  const sku = String(obj.sku || '').trim();
  const parts = sku ? sku.split('_') : [];
  const productId = String(parts[0] || '').trim().toLowerCase();
  const lineId = String(parts[1] || '').trim().toLowerCase();
  const colorId = String(obj.color || parts[2] || '').trim().toLowerCase();

  const colorObj = colorId ? COLORS.find((c) => c.id === colorId) : null;
  const catalogEntry = productId ? CATALOG.find((e) => e.product === productId) : null;
  const combo = catalogEntry
    ? catalogEntry.combos.find((c) => c.line === lineId && c.color === colorId)
    : null;

  const colorName = String(
    obj.color_name || (colorObj ? colorObj.name : '') || (colorId ? colorId.replace(/-/g, ' ') : '')
  ).trim();
  const variantLabel = String(obj.variant_label || (combo && combo.label) || '').trim();
  const colorDisplay =
    variantLabel && colorName
      ? `${variantLabel} (${colorName})`
      : variantLabel || colorName || '';

  const fit = String(obj.fit || LINE_NAMES[lineId] || '').trim();
  const size = String(obj.size || parts[3] || '').trim().toUpperCase();
  const qty = Math.max(1, Number(obj.qty || 1));
  const name = String(obj.name || 'Camiseta TiwShirts').trim();
  const availabilityStatus = String(obj.availability_status || '').trim();
  const lead = String(obj.lead || '').trim();

  return {
    sku,
    qty,
    name,
    fit,
    color: colorId,
    color_name: colorName,
    variant_label: variantLabel,
    color_display: colorDisplay,
    size,
    availability_status: availabilityStatus,
    lead,
  };
}

function formatItemsSummary(items, opts = {}) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map((raw) => {
      const d = resolveItemDetails(raw);
      const availLabel = AVAILABILITY_LABELS[d.availability_status] || '';
      const availPart = availLabel
        ? d.lead
          ? `${availLabel} (${d.lead})`
          : availLabel
        : d.lead || '';
      const meta = [
        d.fit,
        d.color_display ? `Cor: ${d.color_display}` : '',
        d.size ? `Tam: ${d.size}` : '',
        availPart,
      ]
        .filter(Boolean)
        .join(' | ');
      const skuSuffix = opts.includeSku && d.sku ? ` [${d.sku}]` : '';
      return `• ${d.qty}x ${d.name}${meta ? ` | ${meta}` : ''}${skuSuffix}`;
    })
    .join('\n');
}

function formatStructuredAddress({ street, number, complement, neighborhood, city, uf }) {
  const s = String(street || '').trim();
  const n = String(number || '').trim();
  const comp = String(complement || '').trim();
  const nb = String(neighborhood || '').trim();
  const ct = String(city || '').trim();
  const st = String(uf || '').trim().toUpperCase().slice(0, 2);
  if (!s) return '';
  const line1 = s + (n ? `, ${n}` : '') + (comp ? ` (${comp})` : '');
  const cityUf = ct ? (st ? `${ct}/${st}` : ct) : '';
  return [line1, nb, cityUf].filter(Boolean).join(' - ');
}

function validateCustomerAddress(customer) {
  const c = customer && typeof customer === 'object' ? customer : {};
  const street = String(c.street || '').trim();
  const number = String(c.number || '').trim();
  const complement = String(c.complement || '').trim();
  const neighborhood = String(c.neighborhood || '').trim();
  const city = String(c.city || '').trim();
  const uf = String(c.uf || '').trim().toUpperCase().slice(0, 2);
  const rawAddress = String(c.address || '').trim();
  const hasStructured = Boolean(street || number || neighborhood || city || uf);

  if (hasStructured) {
    if (street.length < 2 || number.length < 1) {
      return {
        valid: false,
        error: 'Informe a rua/logradouro e o número do endereço de entrega (use S/N se não houver número).',
      };
    }
    return {
      valid: true,
      street,
      number,
      complement,
      neighborhood,
      city,
      uf,
      address: formatStructuredAddress({ street, number, complement, neighborhood, city, uf }),
    };
  }

  if (
    rawAddress.length < 5 ||
    /,\s*N[º°]?\s*(?:-|$)/i.test(rawAddress) ||
    !/\d|s\/n|\bsn\b/i.test(rawAddress)
  ) {
    return {
      valid: false,
      error: 'Informe a rua/logradouro e o número do endereço de entrega (use S/N se não houver número).',
    };
  }

  return {
    valid: true,
    street: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    uf: '',
    address: rawAddress,
  };
}

async function createInfinitePayCheckout({ handle, orderId, orderNsu, statusToken, items, shipping, customer, siteOrigin }) {
  const cleanHandle = String(handle || process.env.INFINITEPAY_HANDLE || 'edu_bovoline').replace(/^\$/, '').trim();
  const baseUrl = siteOrigin || process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space';
  const tok = statusToken || signOrderStatusToken(orderId);
  const redirectUrl = `${baseUrl}/obrigado?pedido=${encodeURIComponent(orderId)}&st=${encodeURIComponent(tok)}`;
  const nsu = String(orderNsu || orderId).slice(0, 50);

  // Descrições neutras de vestuário para evitar bloqueios por palavras-chave nas adquirentes
  const infiniteItems = items.map((it) => {
    const d = resolveItemDetails(it);
    const parts = String(d.sku || '').split('_');
    const refCode = (parts[0] || 'tiw').toUpperCase();
    const lineLabel = LINE_NAMES[parts[1]] || d.fit || 'Streetwear';
    const colorLabel = (d.color_name || parts[2] || '').toUpperCase();
    const desc = `Camiseta TiwShirts ${lineLabel} ${colorLabel} Tam ${d.size || it.size} [${refCode}]`.replace(/\s+/g, ' ').trim();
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
        street: (customer && (customer.street || customer.address)) || 'Endereco informado no pedido',
        number: (customer && customer.number) || 'SN',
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

async function ordersHandler(req, res) {
  setCors(res, 'GET, POST, PATCH, DELETE, OPTIONS', req);
  if (req.method === 'OPTIONS') return res.status(204).end();

  // GET público seguro (sem PII) para verificar aprovação de pagamento na página /obrigado
  if (req.method === 'GET' && req.query && String(req.query.public_status || '') === '1') {
    const rawOrderId = String(req.query.order_id || req.query.pedido || '').trim().toUpperCase();
    const token = String(req.query.st || req.query.token || '').trim();
    if (!rawOrderId || !verifyOrderStatusToken(rawOrderId, token)) {
      return res.status(403).json({ success: false, error: 'Token de verificação do pedido inválido.' });
    }
    try {
      const lookup = await sbFetch(
        `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(rawOrderId)}&select=order_id,status,total,subtotal,discount_amount,coupon_code,items,customer,created_at&limit=1`,
        { headers: serviceOrAnonHeaders() }
      );
      if (!lookup.ok) {
        return res.status(lookup.status === 404 ? 404 : 500).json({ success: false, error: 'Erro ao consultar status do pedido.' });
      }
      const orderRow = Array.isArray(lookup.data) && lookup.data[0] ? lookup.data[0] : null;
      if (!orderRow) {
        return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
      }
      const normalizedStatus = String(orderRow.status || 'aguardando_pagamento').toLowerCase();
      const approved = APPROVED_ORDER_STATUSES.includes(normalizedStatus);
      const purchase = buildPurchaseAnalyticsPayload(orderRow);
      return res.status(200).json({
        success: true,
        order_id: orderRow.order_id,
        status: normalizedStatus,
        approved,
        purchase,
        totals: {
          subtotal: purchase.subtotal,
          discount: purchase.discount,
          shipping: purchase.shipping,
          total: purchase.value,
          coupon: purchase.coupon || null,
        },
        created_at: orderRow.created_at || null,
      });
    } catch (e) {
      return res.status(500).json({ success: false, error: 'Erro interno ao consultar status do pedido.' });
    }
  }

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
      const { order_id, status, commission_status, tracking_code, customer_address } = body;
      if (!order_id) return res.status(400).json({ success: false, error: 'order_id obrigatório' });
      if (status && !ALLOWED_ORDER_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: 'Status de pedido inválido.' });
      }
      if (commission_status && !['pendente', 'pago', 'cancelado', 'sem_comissao'].includes(commission_status)) {
        return res.status(400).json({ success: false, error: 'Status de comissão inválido.' });
      }
      if ((status || customer_address) && !['admin', 'gestor_loja'].includes(staff.role)) {
        return res.status(403).json({ success: false, error: 'Apenas Gestor da Loja ou Admin altera dados operacionais/endereço.' });
      }

      const headers = staff.headers;
      const patchData = {};
      let deliveredAtIso = null;
      if (status) {
        patchData.status = status;
        if (status === 'entregue') {
          deliveredAtIso = new Date().toISOString();
          patchData.delivered_at = deliveredAtIso;
        }
      }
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

      if (customer_address && typeof customer_address === 'object') {
        const street = String(customer_address.street || '').trim();
        const number = String(customer_address.number || '').trim();
        const complement = String(customer_address.complement || '').trim();
        const neighborhood = String(customer_address.neighborhood || '').trim();
        const city = String(customer_address.city || '').trim();
        const uf = String(customer_address.uf || '').trim().toUpperCase().slice(0, 2);
        const rawCep = customer_address.cep !== undefined ? String(customer_address.cep).replace(/\D/g, '') : '';

        if (street.length < 2 || number.length < 1) {
          return res.status(400).json({ success: false, error: 'Informe rua/logradouro e número válidos para o endereço.' });
        }
        if (customer_address.cep !== undefined && rawCep.length !== 8) {
          return res.status(400).json({ success: false, error: 'CEP deve conter exatamente 8 dígitos.' });
        }

        const existingRes = await sbFetch(
          `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(order_id)}&select=order_id,customer&limit=1`,
          { headers }
        );
        if (!existingRes.ok) {
          return res.status(existingRes.status).json({ success: false, error: 'Erro ao consultar endereço atual do pedido.' });
        }
        const existingRow = Array.isArray(existingRes.data) && existingRes.data[0] ? existingRes.data[0] : null;
        if (!existingRow) {
          return res.status(404).json({ success: false, error: 'Pedido não encontrado.' });
        }
        const prevCustomer = existingRow.customer && typeof existingRow.customer === 'object' ? existingRow.customer : {};
        const finalCep = rawCep.length === 8 ? rawCep : String(prevCustomer.cep || '').replace(/\D/g, '');
        const formatted = formatStructuredAddress({ street, number, complement, neighborhood, city, uf });
        patchData.customer = {
          ...prevCustomer,
          cep: finalCep,
          street,
          number,
          complement,
          neighborhood,
          city,
          uf,
          address: formatted,
        };
      }

      if (Object.keys(patchData).length === 0) {
        return res.status(400).json({ success: false, error: 'Informe status, commission_status, tracking_code ou customer_address.' });
      }

      let updRes = await sbFetch(`/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(order_id)}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: patchData,
      });

      if (!updRes.ok && isMissingTableError(updRes) && ('tracking_code' in patchData || 'shipped_at' in patchData || 'delivered_at' in patchData)) {
        delete patchData.tracking_code;
        delete patchData.shipped_at;
        if ('delivered_at' in patchData && deliveredAtIso && !patchData.customer) {
          delete patchData.delivered_at;
          const prevRes = await sbFetch(
            `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(order_id)}&select=order_id,customer&limit=1`,
            { headers }
          );
          const prevRow = prevRes.ok && Array.isArray(prevRes.data) && prevRes.data[0] ? prevRes.data[0] : null;
          const prevCust = prevRow && prevRow.customer && typeof prevRow.customer === 'object' ? prevRow.customer : {};
          patchData.customer = { ...prevCust, delivered_at: deliveredAtIso };
        } else {
          delete patchData.delivered_at;
        }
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
        const patchItemsSummary = formatItemsSummary(updatedOrder.items || []);
        const evMap = { pago: 'order.paid', producao: 'order.producao', enviado: 'order.enviado' };
        commResult = await dispatchCommEvent(
          evMap[status],
          {
            subject: `Atualização do Pedido ${order_id} · TiwShirts`,
            staffSummary: `📦 Pedido *${order_id}* movido para *${status.toUpperCase()}* (${cust.name || 'Cliente'})${patchItemsSummary ? `\n\nPeças:\n${patchItemsSummary}` : ''}`,
            recipientPhone: cust.phone,
            recipientEmail: cust.email,
            vars: {
              name: cust.name || 'Cliente',
              order_id,
              total: 'R$ ' + Number(updatedOrder.total || 0).toFixed(2).replace('.', ','),
              tracking_code: tracking_code || updatedOrder.tracking_code || 'em breve',
              items_summary: patchItemsSummary,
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
      if (!getServiceKey()) {
        return res.status(503).json({ success: false, error: 'Service key indisponível.' });
      }

      try {
        const paymentState = classifyGatewayPaymentStatus(body);
        const svcHeaders = serviceOrAnonHeaders({ Prefer: 'return=representation' });
        const statusToken = signOrderStatusToken(orderNsu);

        if (paymentState === 'pending') {
          return res.status(200).json({
            success: true,
            received: true,
            payment_state: 'pending',
            updated: false,
            duplicate: false,
            purchase_recorded: false,
            order_nsu: orderNsu,
          });
        }

        if (paymentState === 'refused') {
          const isPostCancel = isPostPaymentCancelWebhook(body);
          const statusFilter = isPostCancel
            ? 'status=in.(aguardando_pagamento,pago,producao,enviado,entregue)'
            : 'status=eq.aguardando_pagamento';
          const cancelUpd = await sbFetch(
            `/rest/v1/tiw_orders?order_id=eq.${encodeURIComponent(orderNsu)}&${statusFilter}`,
            {
              method: 'PATCH',
              headers: svcHeaders,
              body: { status: 'cancelado', commission_status: 'cancelado' },
            }
          );
          if (!cancelUpd.ok) {
            console.error('Erro ao cancelar pedido recusado via webhook:', cancelUpd.status);
            return res.status(500).json({ success: false, error: 'Falha ao atualizar pedido recusado.' });
          }
          const canceledOrder = Array.isArray(cancelUpd.data) ? cancelUpd.data[0] : null;
          return res.status(200).json({
            success: true,
            received: true,
            payment_state: 'refused',
            updated: Boolean(canceledOrder),
            duplicate: false,
            purchase_recorded: false,
            order_nsu: orderNsu,
          });
        }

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
        let purchasePayload = null;
        if (paidOrder) {
          // Baixa atômica best-effort do estoque de peças prontas (uma única vez)
          await sbFetch('/rest/v1/rpc/decrement_tiw_inventory', {
            method: 'POST',
            headers: svcHeaders,
            body: { p_items: paidOrder.items || [] },
          }).catch(() => {});

          purchasePayload = buildPurchaseAnalyticsPayload(paidOrder);
          await dispatchServerPurchaseEvent(purchasePayload).catch(() => {});

          const cust = paidOrder.customer || {};
          const paidStaffItems = formatItemsSummary(paidOrder.items || [], { includeSku: true });
          const paidCustomerItems = formatItemsSummary(paidOrder.items || []);
          const paidShip = cust.shipping
            ? `\nFrete: ${cust.shipping.company || ''} ${cust.shipping.name || ''} (R$ ${Number(cust.shipping.price || 0).toFixed(2).replace('.', ',')})`.replace(/\s+/g, ' ').trim()
            : '';
          const paidAddr = cust.address
            ? `\nEntrega: ${cust.address}${cust.cep ? ` · CEP ${cust.cep}` : ''}`
            : cust.cep
              ? `\nCEP: ${cust.cep}`
              : '';
          await dispatchCommEvent(
            'order.paid',
            {
              subject: `Pagamento confirmado! Obrigado pelo pedido ${orderNsu} · TiwShirts`,
              staffSummary: `✅ *PAGAMENTO CONFIRMADO (Webhook InfinitePay)* · Pedido *${orderNsu}* (${cust.name || 'Cliente'}) · R$ ${Number(paidOrder.total || 0).toFixed(2).replace('.', ',')}${paidStaffItems ? `\n\nPeças:\n${paidStaffItems}` : ''}${paidShip ? `\n${paidShip}` : ''}${paidAddr}`,
              recipientPhone: cust.phone,
              recipientEmail: cust.email,
              vars: {
                name: cust.name || 'Cliente',
                order_id: orderNsu,
                total: 'R$ ' + Number(paidOrder.total || 0).toFixed(2).replace('.', ','),
                items_summary: paidCustomerItems,
                action_url: `https://tiwshirts.space/obrigado?pedido=${encodeURIComponent(orderNsu)}&st=${encodeURIComponent(statusToken)}`,
              },
            },
            { headers: svcHeaders }
          ).catch(() => {});
        }
        return res.status(200).json({
          success: true,
          received: true,
          payment_state: 'approved',
          updated: Boolean(paidOrder),
          duplicate: !paidOrder,
          purchase_recorded: Boolean(paidOrder),
          ...(purchasePayload ? { purchase_event: purchasePayload } : {}),
          order_nsu: orderNsu,
        });
      } catch (e) {
        console.error('Erro inesperado no webhook InfinitePay:', e.message);
        return res.status(500).json({ success: false, error: 'Erro interno no webhook.' });
      }
    }

    const { customer, items, payment_method, coupon_code, shipping, lgpd_accepted } = body;
    const isB2BOrder = String(body.order_type || '').toLowerCase() === 'b2b';
    if (lgpd_accepted !== true) {
      return res.status(400).json({
        success: false,
        error: 'É obrigatório aceitar a Política de Privacidade (LGPD) e os Termos de Troca (CDC) para finalizar o pedido.',
      });
    }
    const maxDistinctItems = isB2BOrder ? 60 : 30;
    const maxItemQty = isB2BOrder ? 240 : 50;
    if (!Array.isArray(items) || items.length === 0 || items.length > maxDistinctItems) {
      return res.status(400).json({ success: false, error: 'Carrinho inválido ou vazio.' });
    }

    let b2bBuyer = null;
    let b2bProtocol = String(body.b2b_protocol || '').trim().toUpperCase();
    if (isB2BOrder) {
      const staff = await getStaffContext(req);
      const isB2BStaff = Boolean(staff && ['admin', 'gestor_loja', 'gestor_marca'].includes(staff.role));
      if (isB2BStaff) {
        b2bProtocol = b2bProtocol || 'ADMIN-PREVIEW';
        b2bBuyer = { protocol: b2bProtocol, nome: staff.name || 'Admin TiwShirts', loja: (customer && (customer.store_name || customer.name)) || 'TiwShirts (Modo Admin)' };
      } else {
        const accessCode = String(body.b2b_access_code || '').trim();
        if (b2bProtocol && accessCode.length >= 6) {
          const rpcRes = await sbFetch('/rest/v1/rpc/verify_b2b_access', {
            method: 'POST',
            headers: anonHeaders(),
            body: { p_protocol: b2bProtocol, p_access_code: accessCode },
          });
          if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
            b2bBuyer = rpcRes.data[0];
          }
        }
      }
      if (!b2bBuyer) {
        return res.status(403).json({
          success: false,
          error: 'Acesso atacado B2B não autorizado. Faça login na loja restrita com seu protocolo e chave aprovada.',
        });
      }
    }

    const cleanCustomerCep = String((customer && customer.cep) || '').replace(/\D/g, '');
    if (cleanCustomerCep.length !== 8) {
      return res.status(400).json({ success: false, error: 'Informe um CEP válido com 8 dígitos para calcular o frete.' });
    }

    const addrCheck = validateCustomerAddress(customer);
    if (!addrCheck.valid) {
      return res.status(400).json({ success: false, error: addrCheck.error });
    }

    let validCoupon = null;
    if (!isB2BOrder && coupon_code) {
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
    let totalQty = 0;

    const priceTable = isB2BOrder ? WHOLESALE_LINE_PRICES : LINE_PRICES;
    let invState = null;
    if (!isB2BOrder) {
      invState = await loadInventoryState();
      if (!invState.verified) {
        return res.status(503).json({
          success: false,
          error: 'Não foi possível conferir a disponibilidade do estoque agora. Tente novamente em instantes.',
        });
      }
    }

    const normalizedItems = [];
    for (const it of items) {
      const sku = String((it && it.sku) || '').trim();
      const parts = sku.split('_');
      const lineId = parts[1];
      const colorId = parts[2] || '';
      const skuSize = String(parts[3] || it.size || '').toUpperCase();
      if (!sku || !lineId || !Object.prototype.hasOwnProperty.call(priceTable, lineId)) {
        return res.status(400).json({ success: false, error: 'SKU ou modelagem inválida no carrinho.' });
      }
      const qty = Number(it.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > maxItemQty) {
        return res.status(400).json({ success: false, error: `Quantidade inválida no carrinho (1 a ${maxItemQty} por item).` });
      }

      let verifiedLead = it.lead ? String(it.lead).slice(0, 60) : null;
      let availabilityStatus = null;
      if (!isB2BOrder) {
        const avail = resolveSkuAvailability(sku, lineId, colorId, skuSize, invState);
        if (!avail.available) {
          return res.status(409).json({
            success: false,
            error: `A variante ${String(it.name || sku)} (${skuSize || it.size || ''}) está indisponível no momento.`,
          });
        }
        verifiedLead = avail.lead;
        availabilityStatus = avail.status;
        if (avail.status === 'PRONTA_ENTREGA' && qty > avail.finished_qty && avail.blank_qty === 0) {
          if (!avail.made_to_order_enabled) {
            return res.status(409).json({
              success: false,
              error: `Quantidade solicitada de ${String(it.name || sku)} (${skuSize || it.size || ''}) acima do saldo em pronta entrega (${avail.finished_qty} un.).`,
            });
          }
          verifiedLead = '7 a 10 dias úteis';
          availabilityStatus = 'PRE_COMPRA';
        }
      }

      totalQty += qty;
      const unitPrice = priceTable[lineId];
      const unitCents = Math.round(unitPrice * 100);
      const discountedUnitCents = Math.round((unitCents * (100 - discountPct)) / 100);

      subtotalCents += unitCents * qty;
      totalCents += discountedUnitCents * qty;

      const details = resolveItemDetails({
        sku,
        name: String(it.name || 'Camiseta TiwShirts').slice(0, 80),
        size: String(it.size || skuSize || 'M').slice(0, 12),
        fit: LINE_NAMES[lineId],
        qty,
        lead: verifiedLead,
        availability_status: availabilityStatus,
      });

      normalizedItems.push({
        sku,
        qty,
        unit_price: Number((discountedUnitCents / 100).toFixed(2)),
        original_unit_price: Number((unitCents / 100).toFixed(2)),
        discounted_unit_cents: discountedUnitCents,
        name: String(it.name || 'Camiseta TiwShirts').slice(0, 80),
        fit: LINE_NAMES[lineId],
        color: details.color || null,
        color_name: details.color_name || details.color || null,
        ...(details.variant_label ? { variant_label: details.variant_label } : {}),
        size: String(it.size || skuSize || 'M').slice(0, 12),
        lead: verifiedLead,
        ...(availabilityStatus ? { availability_status: availabilityStatus } : {}),
      });
    }

    if (isB2BOrder && (totalQty < 12 || totalQty % 12 !== 0)) {
      return res.status(400).json({
        success: false,
        error: `Pedidos de atacado B2B exigem mínimo de 12 peças e múltiplos exatos de 12 (12, 24, 36...). Total atual: ${totalQty} peça(s).`,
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
    const commissionAmount =
      validCoupon && commissionPct > 0 ? Math.round((totalCents * commissionPct) / 100) / 100 : 0;
    const commissionStatus =
      validCoupon && commissionPct > 0 && commissionAmount > 0 ? 'pendente' : 'sem_comissao';

    const ts = Date.now().toString(36).toUpperCase().slice(-4);
    const rand = randomCode(2);
    const orderId = isB2BOrder ? `TIW-B2B-${ts}${rand}` : `TIW-${ts}-${rand}`;
    const orderNsu = validCoupon ? `${orderId}-${validCoupon.code}`.slice(0, 50) : orderId;
    const statusToken = signOrderStatusToken(orderId);
    const normalizedPaymentMethod = 'infinitepay';

    const checkoutUrl = await createInfinitePayCheckout({
      orderId,
      orderNsu,
      statusToken,
      items: normalizedItems,
      shipping: shippingInfo,
      customer: { ...(customer || {}), street: addrCheck.street || addrCheck.address, number: addrCheck.number || 'SN', address: addrCheck.address },
    });

    const customerData = {
      name: String((customer && customer.name) || (b2bBuyer && b2bBuyer.nome) || '').trim(),
      email: String((customer && customer.email) || (b2bBuyer && b2bBuyer.email) || '').trim(),
      phone: String((customer && customer.phone) || (b2bBuyer && b2bBuyer.zap) || '').trim(),
      cpf: String((customer && customer.cpf) || '').trim(),
      address: addrCheck.address,
      ...(addrCheck.street ? { street: addrCheck.street } : {}),
      ...(addrCheck.number ? { number: addrCheck.number } : {}),
      ...(addrCheck.complement ? { complement: addrCheck.complement } : {}),
      ...(addrCheck.neighborhood ? { neighborhood: addrCheck.neighborhood } : {}),
      ...(addrCheck.city ? { city: addrCheck.city } : {}),
      ...(addrCheck.uf ? { uf: addrCheck.uf } : {}),
      cep: cleanCustomerCep,
      shipping: shippingInfo,
      lgpd_accepted: true,
      lgpd_accepted_at: new Date().toISOString(),
      lgpd_version: 'politicas-v1-2026',
      ...(isB2BOrder
        ? {
            order_type: 'b2b',
            b2b_protocol: b2bProtocol,
            store_name: String((customer && customer.store_name) || (b2bBuyer && b2bBuyer.loja) || '').trim(),
            cnpj: String((customer && (customer.cnpj || customer.cpf)) || '').trim(),
            notes: String((customer && customer.notes) || '').trim(),
            total_qty: totalQty,
            boxes: totalQty / 12,
          }
        : {}),
    };

    const baseRecord = {
      order_id: orderId,
      status: 'aguardando_pagamento',
      payment_method: normalizedPaymentMethod,
      total,
      customer: customerData,
      items: normalizedItems,
      pix_code: null,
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
      let insertRes = await sbFetch('/rest/v1/tiw_orders', {
        method: 'POST',
        headers: dbWriteHeaders,
        body: extendedRecord,
      });

      if (!insertRes.ok && insertRes.status === 401) {
        insertRes = await sbFetch('/rest/v1/tiw_orders', {
          method: 'POST',
          headers: anonHeaders({ Prefer: 'return=minimal' }),
          body: extendedRecord,
        });
      }

      if (insertRes.ok) {
        persisted = true;
      } else if (insertRes.status === 400 || isMissingTableError(insertRes)) {
        let baseRes = await sbFetch('/rest/v1/tiw_orders', {
          method: 'POST',
          headers: dbWriteHeaders,
          body: baseRecord,
        });
        if (!baseRes.ok && baseRes.status === 401) {
          baseRes = await sbFetch('/rest/v1/tiw_orders', {
            method: 'POST',
            headers: anonHeaders({ Prefer: 'return=minimal' }),
            body: baseRecord,
          });
        }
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

    const itemsSummary = formatItemsSummary(normalizedItems);
    const staffItemsSummary = formatItemsSummary(normalizedItems, { includeSku: true });
    const staffCityUf = customerData.city
      ? `${customerData.city}${customerData.uf ? '/' + customerData.uf : ''}`
      : '';
    const staffShipText = shippingInfo
      ? `Frete: ${shippingInfo.company} ${shippingInfo.name} (R$ ${shippingAmount.toFixed(2).replace('.', ',')})`
      : '';
    const couponLine = validCoupon
      ? `\n*Cupom aplicado:* ${validCoupon.code} (-${discountPct}% · Desc. R$ ${discountAmount.toFixed(2).replace('.', ',')})`
      : '';
    const shippingLine = shippingInfo
      ? `\n*Frete (${shippingInfo.company} ${shippingInfo.name}):* R$ ${shippingAmount.toFixed(2).replace('.', ',')} (até ${shippingInfo.delivery_days} dias úteis)`
      : '';
    const waSupportText = isB2BOrder
      ? encodeURIComponent(
          `Olá TiwShirts! Acabei de fechar o pedido Atacado B2B *${orderId}* (${totalQty} peças / ${totalQty / 12} caixa(s)) no total de *R$ ${total.toFixed(2).replace('.', ',')}* via InfinitePay.${shippingLine}\n\n` +
            `*Loja:* ${customerData.store_name || customerData.name} (Protocolo ${b2bProtocol})\n` +
            `*CNPJ/CPF:* ${customerData.cnpj || customerData.cpf || 'A informar'}\n` +
            `*Responsável:* ${customerData.name} · *WhatsApp:* ${customerData.phone}\n` +
            `*Entrega:* ${customerData.address}, CEP ${customerData.cep}\n\n` +
            `*Grade fechada:*\n${itemsSummary}`
        )
      : encodeURIComponent(
          `Olá TiwShirts! Acabei de gerar o pedido *${orderId}* no valor de *R$ ${total.toFixed(2).replace('.', ',')}* via InfinitePay (Pix taxa zero / Cartão).${couponLine}${shippingLine}\n\n` +
            `*Cliente:* ${customerData.name}\n` +
            `*WhatsApp:* ${customerData.phone}\n` +
            `*Endereço de Entrega:* ${customerData.address}, CEP ${customerData.cep}\n\n` +
            `*Peças:*\n${itemsSummary}\n\n` +
            `Preciso de ajuda / quero tirar uma dúvida sobre meu pedido.`
        );
    const waUrl = `https://wa.me/${WHATSAPP_TIW}?text=${waSupportText}`;

    await dispatchCommEvent('order.created', {
      subject: isB2BOrder
        ? `Novo pedido Atacado B2B ${orderId} · ${customerData.store_name || customerData.name}`
        : `Recebemos seu pedido ${orderId} · TiwShirts`,
      staffSummary: isB2BOrder
        ? `📦 *NOVO PEDIDO ATACADO B2B ${orderId}*: ${totalQty} peças (${totalQty / 12} cx) · R$ ${total.toFixed(2).replace('.', ',')} · ${customerData.store_name || customerData.name} (CNPJ: ${customerData.cnpj || '—'})${staffCityUf ? ` · ${staffCityUf}` : ''}${staffItemsSummary ? `\n\nPeças:\n${staffItemsSummary}` : ''}${staffShipText ? `\n${staffShipText}` : ''}`
        : `🛒 *NOVO PEDIDO ${orderId}*: R$ ${total.toFixed(2).replace('.', ',')} (INFINITEPAY) · ${customerData.name}${staffCityUf ? ` · ${staffCityUf}` : ''}${validCoupon ? ` · Cupom ${validCoupon.code}` : ''}${staffItemsSummary ? `\n\nPeças:\n${staffItemsSummary}` : ''}${staffShipText ? `\n${staffShipText}` : ''}`,
      recipientPhone: customerData.phone,
      recipientEmail: customerData.email,
      vars: {
        name: customerData.name || 'Cliente',
        order_id: orderId,
        total: 'R$ ' + total.toFixed(2).replace('.', ','),
        items_summary: itemsSummary,
        action_url: checkoutUrl,
      },
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      order_id: orderId,
      order_type: isB2BOrder ? 'b2b' : 'd2c',
      total_qty: totalQty,
      boxes: isB2BOrder ? totalQty / 12 : null,
      order_nsu: orderNsu,
      status: 'aguardando_pagamento',
      payment_method: normalizedPaymentMethod,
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
      pix_code: null,
      pix_qr_url: null,
      checkout_url: checkoutUrl,
      init_point: checkoutUrl,
      status_token: statusToken,
      thank_you_url: `${(process.env.PUBLIC_SITE_URL || 'https://tiwshirts.space').replace(/\/$/, '')}/obrigado?pedido=${encodeURIComponent(orderId)}&st=${encodeURIComponent(statusToken)}`,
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
}

ordersHandler.signOrderStatusToken = signOrderStatusToken;
ordersHandler.verifyOrderStatusToken = verifyOrderStatusToken;
ordersHandler.classifyGatewayPaymentStatus = classifyGatewayPaymentStatus;
ordersHandler.buildPurchaseAnalyticsPayload = buildPurchaseAnalyticsPayload;
ordersHandler.dispatchServerPurchaseEvent = dispatchServerPurchaseEvent;
ordersHandler.resolveItemDetails = resolveItemDetails;
ordersHandler.formatItemsSummary = formatItemsSummary;

module.exports = ordersHandler;
