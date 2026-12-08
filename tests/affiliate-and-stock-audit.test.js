const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    end() { return this; },
  };
  return res;
}

function createStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

function loadTiwCart({ search = '', fetchImpl } = {}) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'assets', 'tiw-cart.js'), 'utf8');
  const localStorage = createStorage();
  const dispatched = [];
  const win = {
    location: { origin: 'https://tiwshirts.space', search, hash: '' },
    localStorage,
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    },
    dispatchEvent(evt) { dispatched.push(evt); },
    gtag: () => {},
    clarity: () => {},
    fetch: fetchImpl || (async () => ({ ok: false, json: async () => null })),
  };
  const ctx = {
    window: win,
    localStorage,
    fetch: win.fetch,
    document: {},
    URLSearchParams,
    CustomEvent: win.CustomEvent,
    console,
    setTimeout,
    clearTimeout,
  };
  win.window = win;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { TiwCart: win.TiwCart, win, localStorage, dispatched };
}

function withEnv(vars, fn) {
  const backup = {};
  for (const [k, v] of Object.entries(vars)) {
    backup[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(backup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function withFreshRequire(modules, fn) {
  const resolved = modules.map((m) => require.resolve(m));
  for (const r of resolved) delete require.cache[r];
  try {
    return fn();
  } finally {
    for (const r of resolved) delete require.cache[r];
  }
}

test('Estoque e prazos: 1 dia útil vs 7 a 10 dias úteis + transicao de quantidade 1 -> 2 -> 1 e sacola mista', () => {
  const catalog = require('../api/catalog');

  // Produção com tiw_inventory vazio -> tricomas_pf_offwhite_gg cai em PRE_COMPRA ('7 a 10 dias úteis')
  const emptyInv = { verified: true, finishedMap: {}, blankMap: {}, mtoMap: {} };
  const prodLike = catalog.resolveSkuAvailability('tricomas_pf_offwhite_gg', 'pf', 'offwhite', 'GG', emptyInv);
  assert.equal(prodLike.status, 'PRE_COMPRA');
  assert.equal(prodLike.lead, '7 a 10 dias úteis');
  assert.equal(prodLike.label, '● Sob encomenda · Postagem em 7 a 10 dias úteis');

  // Prévia com 1 unidade conferida em estoque pronto -> PRONTA_ENTREGA em até 1 dia útil
  const readyInv = { verified: true, finishedMap: { tricomas_pf_offwhite_gg: 1 }, blankMap: {}, mtoMap: {} };
  const readySku = catalog.resolveSkuAvailability('tricomas_pf_offwhite_gg', 'pf', 'offwhite', 'GG', readyInv);
  assert.equal(readySku.status, 'PRONTA_ENTREGA');
  assert.equal(readySku.finished_qty, 1);
  assert.equal(readySku.lead, 'até 1 dia útil');
  assert.equal(readySku.label, '● Pronta entrega · Postagem em até 1 dia útil');

  // Carrinho com finished_qty=1: 1 un = 1 dia útil, 2 un = 1 pronta + 1 sob encomenda (7 a 10d), volta para 1 un = 1 dia útil
  const { TiwCart } = loadTiwCart();
  TiwCart.addItem({
    sku: 'tricomas_pf_offwhite_gg',
    id: 'tricomas',
    name: 'Eu Amo Tricomas',
    fit: 'Linha Clássica 30.1',
    size: 'GG',
    price: 139,
    qty: 1,
    status: 'PRONTA_ENTREGA',
    lead: 'até 1 dia útil',
    finished_qty: 1,
    blank_qty: 0,
    made_to_order_enabled: true,
  });

  let cart = TiwCart.getCart();
  assert.equal(cart[0].qty, 1);
  assert.equal(TiwCart.getEffectiveItemStatus(cart[0]), 'PRONTA_ENTREGA');
  assert.equal(TiwCart.getItemCartLeadLabel(cart[0]), 'Pronta entrega · Postagem em até 1 dia útil');
  assert.equal(TiwCart.getMaxProductionDays(cart), 1);

  TiwCart.changeQty(0, 1);
  cart = TiwCart.getCart();
  assert.equal(cart[0].qty, 2);
  assert.equal(TiwCart.getEffectiveItemStatus(cart[0]), 'PRE_COMPRA');
  assert.equal(
    TiwCart.getItemCartLeadLabel(cart[0]),
    '1 un. pronta entrega (até 1 dia útil) + 1 un. sob encomenda (7 a 10 dias úteis)'
  );
  assert.equal(TiwCart.getMaxProductionDays(cart), 10);

  TiwCart.changeQty(0, -1);
  cart = TiwCart.getCart();
  assert.equal(cart[0].qty, 1);
  assert.equal(TiwCart.getEffectiveItemStatus(cart[0]), 'PRONTA_ENTREGA');
  assert.equal(TiwCart.getMaxProductionDays(cart), 1);

  // Sacola mista (pronta até 1 dia útil + sob encomenda 7 a 10d) e separação do frete
  TiwCart.addItem({
    sku: 'tricomas_pf_preto_p',
    id: 'tricomas',
    name: 'Eu Amo Tricomas',
    fit: 'Linha Clássica 30.1',
    size: 'P',
    price: 139,
    qty: 1,
    status: 'PRE_COMPRA',
    lead: '7 a 10 dias úteis',
  });
  cart = TiwCart.getCart();
  assert.equal(TiwCart.getItemCartLeadLabel(cart[0]), 'Pronta entrega · Postagem em até 1 dia útil');
  assert.equal(TiwCart.getItemCartLeadLabel(cart[1]), 'Sob encomenda · Postagem em 7 a 10 dias úteis');
  const lines = JSON.parse(JSON.stringify(TiwCart.getLeadTimeLines(cart, { delivery_days: 5 })));
  assert.deepEqual(lines, {
    postagem: 'Postagem em 7 a 10 dias úteis',
    entrega: 'Entrega estimada: até 5 dias úteis após a postagem',
  });
});

test('Cupons: preservacao de janela de 7 dias, colisao ultimo-valido, URL invalida nao apaga valido e trava desconto 0', async () => {
  const validCoupons = {
    TIW10: { code: 'TIW10', partner_name: 'Tiw Partner', discount_pct: 10, commission_pct: 10, active: true },
    PARCEIROB: { code: 'PARCEIROB', partner_name: 'Loja B', discount_pct: 10, commission_pct: 10, active: true },
    ZERO0: { code: 'ZERO0', partner_name: 'Zero', discount_pct: 0, commission_pct: 10, active: true },
  };
  const mockFetch = async (url) => {
    const m = String(url).match(/code=([^&]+)/);
    const code = m ? decodeURIComponent(m[1]).toUpperCase() : '';
    const cp = validCoupons[code];
    if (cp) {
      return { ok: true, json: async () => ({ valid: true, coupon: cp }) };
    }
    return { ok: false, json: async () => ({ valid: false, message: 'Cupom inválido ou inativo.' }) };
  };

  // 1. Entrada por ?cupom=TIW10 salva janela de 7 dias
  const { TiwCart, localStorage } = loadTiwCart({ search: '?cupom=TIW10', fetchImpl: mockFetch });
  const initRes1 = await TiwCart.initCouponFromUrl();
  assert.equal(initRes1.ok, true);
  assert.equal(initRes1.coupon.code, 'TIW10');
  const savedBefore = JSON.parse(localStorage.getItem(TiwCart.COUPON_KEY));
  const forcedOlderExpiry = Date.now() + 2 * 24 * 60 * 60 * 1000;
  savedBefore.expiresAt = forcedOlderExpiry;
  localStorage.setItem(TiwCart.COUPON_KEY, JSON.stringify(savedBefore));

  // 2. Reabertura sem URL ?cupom revalida mantendo o expiresAt original (nao estende eternamente os 7 dias)
  const { TiwCart: TiwCartReloaded, win: win2 } = loadTiwCart({ search: '', fetchImpl: mockFetch });
  win2.localStorage.setItem(TiwCart.COUPON_KEY, JSON.stringify(savedBefore));
  const initRes2 = await TiwCartReloaded.initCouponFromUrl();
  assert.equal(initRes2.ok, true);
  assert.equal(initRes2.coupon.code, 'TIW10');
  assert.equal(initRes2.coupon.expiresAt, forcedOlderExpiry);

  // 3. URL invalida ?cupom=INVALIDO nao apaga cupom valido ja salvo, mas retorna ok=false
  win2.location.search = '?cupom=INVALIDO';
  const initInvalidUrl = await TiwCartReloaded.initCouponFromUrl();
  assert.equal(initInvalidUrl.ok, false);
  assert.equal(TiwCartReloaded.getCoupon().code, 'TIW10');

  // 4. URL com outro cupom valido ?cupom=PARCEIROB aplica regra last-valid-click-wins
  win2.location.search = '?cupom=PARCEIROB';
  const initCol = await TiwCartReloaded.initCouponFromUrl();
  assert.equal(initCol.ok, true);
  assert.equal(TiwCartReloaded.getCoupon().code, 'PARCEIROB');

  // 5. Cupom com discount_pct = 0 nao pode ser salvo como aplicado
  const zeroRes = await TiwCartReloaded.applyCoupon('ZERO0', false);
  assert.equal(zeroRes.ok, false);
  assert.equal(TiwCartReloaded.saveCoupon({ code: 'FAKE0', discount_pct: 0 }), null);

  // 6. Retirada do cupom zera desconto
  TiwCartReloaded.addItem({ sku: 'tricomas_pf_offwhite_gg', name: 'Eu Amo Tricomas', price: 139, qty: 1, status: 'PRONTA_ENTREGA' });
  assert.equal(TiwCartReloaded.getTotals(24.31).productsTotal, 125.1);
  TiwCartReloaded.removeCoupon();
  assert.equal(TiwCartReloaded.getCoupon(), null);
  assert.equal(TiwCartReloaded.getTotals(24.31).productsTotal, 139);
});

test('Backend /api/orders: centavos exatos, frete fora da comissao, entregue com delivered_at e estorno cancela comissao', async () => {
  const origFetch = global.fetch;
  const db = {
    orders: new Map(),
    inventory: [{ sku: 'tricomas_pf_offwhite_gg', finished_qty: 1, blank_qty: 0, made_to_order_enabled: true }],
  };

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();

    if (u.includes('api.infinitepay.io')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ url: 'https://checkout.infinitepay.io/tiwshirts/mock-123' }) };
    }
    if (u.includes('/rest/v1/tiw_coupons')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([{ code: 'TIW10', partner_name: 'Tiw Oficial', discount_pct: 10, commission_pct: 10, active: true }]),
      };
    }
    if (u.includes('/rest/v1/tiw_inventory')) {
      return { ok: true, status: 200, text: async () => JSON.stringify(db.inventory) };
    }
    if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
      const payload = JSON.parse(opts.body);
      db.orders.set(payload.order_id, { ...payload });
      return { ok: true, status: 201, text: async () => JSON.stringify([payload]) };
    }
    if (u.includes('/rest/v1/tiw_orders') && method === 'PATCH') {
      const mId = u.match(/order_id=eq\.([^&]+)/);
      const id = mId ? decodeURIComponent(mId[1]) : '';
      const row = db.orders.get(id);
      if (!row) return { ok: true, status: 200, text: async () => '[]' };
      const stEq = u.match(/status=eq\.([^&]+)/);
      const stIn = u.match(/status=in\.\(([^)]+)\)/);
      if (stEq && row.status !== stEq[1]) return { ok: true, status: 200, text: async () => '[]' };
      if (stIn && !stIn[1].split(',').includes(row.status)) return { ok: true, status: 200, text: async () => '[]' };
      const patch = JSON.parse(opts.body);
      Object.assign(row, patch);
      return { ok: true, status: 200, text: async () => JSON.stringify([row]) };
    }
    if (u.includes('/rest/v1/tiw_orders') && method === 'GET') {
      const mId = u.match(/order_id=eq\.([^&]+)/);
      const id = mId ? decodeURIComponent(mId[1]) : '';
      const row = db.orders.get(id);
      return { ok: true, status: 200, text: async () => JSON.stringify(row ? [row] : []) };
    }
    if (u.includes('/rest/v1/rpc/decrement_tiw_inventory')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ updated: 1 }) };
    }
    if (u.includes('tiw_comm_settings')) {
      return { ok: true, status: 200, text: async () => '[]' };
    }
    throw new Error(`Unexpected fetch URL in test: ${method} ${u}`);
  };

  try {
    await withEnv(
      {
        SUPABASE_URL: 'https://mock.supabase.co',
        SUPABASE_ANON_KEY: 'mock-anon',
        SUPABASE_SERVICE_ROLE_KEY: 'mock-svc',
        INFINITEPAY_WEBHOOK_SECRET: 'sec-123',
        SHIPPING_FIXED_FALLBACK: '24.31',
      },
      async () => {
        const ordersHandler = withFreshRequire(['../api/_supabase', '../api/catalog', '../api/shipping', '../api/orders'], () =>
          require('../api/orders')
        );

        // Pedido 1: Classica R$ 139 + frete fallback R$ 24.31 com TIW10
        const res1 = createMockRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { origin: 'https://tiwshirts.space' },
            query: {},
            body: {
              lgpd_accepted: true,
              coupon_code: 'TIW10',
              customer: { name: 'Cliente A', email: 'a@test.local', phone: '15999990000', cpf: '11122233344', cep: '18090602', street: 'Rua Um', number: '10', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
              items: [{ sku: 'tricomas_pf_offwhite_gg', qty: 1 }],
              shipping: { service_id: 1 },
            },
          },
          res1
        );
        assert.equal(res1.statusCode, 201);
        assert.equal(res1.body.subtotal, 139);
        assert.equal(res1.body.discount_amount, 13.9);
        assert.ok(res1.body.shipping_amount > 0);
        assert.equal(res1.body.total, Number((125.1 + res1.body.shipping_amount).toFixed(2)));
        assert.equal(res1.body.commission_amount, 12.51);

        // Pedido 2: Misto (Classica R$ 139 + OverHeavy R$ 179 = R$ 318) com TIW10
        const res2 = createMockRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { origin: 'https://tiwshirts.space' },
            query: {},
            body: {
              lgpd_accepted: true,
              coupon_code: 'TIW10',
              customer: { name: 'Cliente B', email: 'b@test.local', phone: '15999990001', cpf: '11122233355', cep: '18090602', street: 'Rua Dois', number: '20', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
              items: [{ sku: 'tricomas_pf_offwhite_gg', qty: 1 }, { sku: 'sugiro_casca_preto_gg', qty: 1 }],
              shipping: { service_id: 1 },
            },
          },
          res2
        );
        assert.equal(res2.statusCode, 201);
        assert.equal(res2.body.subtotal, 318);
        assert.equal(res2.body.discount_amount, 31.8);
        assert.equal(res2.body.commission_amount, 28.62);

        // Webhook aprovacao Pedido 1 + repeticao idempotente
        const whOk = createMockRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { origin: 'https://tiwshirts.space', 'x-webhook-secret': 'sec-123' },
            query: { webhook: 'infinitepay' },
            body: { order_nsu: res1.body.order_id, paid: true, status: 'approved' },
          },
          whOk
        );
        assert.equal(whOk.statusCode, 200);
        assert.equal(whOk.body.purchase_recorded, true);
        assert.equal(db.orders.get(res1.body.order_id).status, 'pago');

        const whDup = createMockRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { origin: 'https://tiwshirts.space', 'x-webhook-secret': 'sec-123' },
            query: { webhook: 'infinitepay' },
            body: { order_nsu: res1.body.order_id, paid: true, status: 'approved' },
          },
          whDup
        );
        assert.equal(whDup.statusCode, 200);
        assert.equal(whDup.body.duplicate, true);
        assert.equal(whDup.body.purchase_recorded, false);

        // Webhook de estorno/refunded cancela pedido pago E commission_status = 'cancelado'
        const whRefund = createMockRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { origin: 'https://tiwshirts.space', 'x-webhook-secret': 'sec-123' },
            query: { webhook: 'infinitepay' },
            body: { order_nsu: res1.body.order_id, status: 'refunded' },
          },
          whRefund
        );
        assert.equal(whRefund.statusCode, 200);
        assert.equal(whRefund.body.updated, true);
        assert.equal(db.orders.get(res1.body.order_id).status, 'cancelado');
        assert.equal(db.orders.get(res1.body.order_id).commission_status, 'cancelado');
      }
    );
  } finally {
    global.fetch = origFetch;
  }
});

test('Janela de 7 dias pos-entrega, status entregue e trava de saque Pix >= R$ 50,00', async () => {
  const partnerApi = require('../api/partner-requests');
  const now = Date.now();
  const daysAgo = (d) => new Date(now - d * 24 * 60 * 60 * 1000).toISOString();

  const ordersSample = [
    // Ainda nao entregue (enviado) -> garantia
    { order_id: 'O1', coupon_code: 'TIW10', status: 'enviado', total: 161.1, commission_amount: 16.11, commission_status: 'pendente' },
    // Entregue ha 3 dias -> ainda na janela de 7 dias CDC
    { order_id: 'O2', coupon_code: 'TIW10', status: 'entregue', total: 125.1, commission_amount: 12.51, commission_status: 'pendente', delivered_at: daysAgo(3) },
    // Entregue ha 8 dias -> LIBERADO!
    { order_id: 'O3', coupon_code: 'TIW10', status: 'entregue', total: 161.1, commission_amount: 16.11, commission_status: 'pendente', delivered_at: daysAgo(8) },
    // Cancelado -> fora de tudo
    { order_id: 'O4', coupon_code: 'TIW10', status: 'cancelado', total: 161.1, commission_amount: 16.11, commission_status: 'cancelado' },
  ];

  const balBelow50 = partnerApi.computeAffiliateBalances(ordersSample, { couponCode: 'TIW10', now });
  assert.equal(balBelow50.orders_paid, 3);
  assert.equal(balBelow50.commission_released, 16.11);
  assert.equal(balBelow50.commission_pending_release, 28.62);
  assert.equal(balBelow50.commission_pending, 44.73);
  assert.equal(balBelow50.commission_canceled, 16.11);
  assert.deepEqual(balBelow50.released_order_ids, ['O3']);

  // Com mais R$ 37,53 entregues ha 10 dias -> liberado = 53.64 (>= 50)
  const ordersAbove50 = [
    ...ordersSample,
    { order_id: 'O5', coupon_code: 'TIW10', status: 'entregue', total: 375.3, commission_amount: 37.53, commission_status: 'pendente', customer: { delivered_at: daysAgo(10) } },
  ];
  const balAbove50 = partnerApi.computeAffiliateBalances(ordersAbove50, { couponCode: 'TIW10', now });
  assert.equal(balAbove50.commission_released, 53.64);
  assert.deepEqual(balAbove50.released_order_ids, ['O3', 'O5']);

  // Valida endpoint POST /api/partner-requests action=request_payout bloqueando < 50 e liberando >= 50
  const origFetch = global.fetch;
  let mockOrders = ordersSample;
  let insertedPayout = null;
  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) {
      return { ok: true, json: async () => ({ id: 'u1', email: 'parceiro@test.local', email_confirmed_at: '2026-11-01T00:00:00Z' }) };
    }
    if (u.includes('/rest/v1/tiw_user_roles')) {
      return { ok: true, text: async () => '[]' };
    }
    if (u.includes('/rest/v1/rpc/get_my_partner_dashboard')) {
      return { ok: true, text: async () => JSON.stringify([{ code: 'TIW10', commission_pending: 44.73 }]) };
    }
    if (u.includes('/rest/v1/rpc/get_my_partner_orders')) {
      return { ok: true, text: async () => JSON.stringify(mockOrders) };
    }
    if (u.includes('/rest/v1/tiw_payout_requests') && (opts.method || 'GET').toUpperCase() === 'GET') {
      return { ok: true, text: async () => '[]' };
    }
    if (u.includes('/rest/v1/tiw_payout_requests') && (opts.method || 'GET').toUpperCase() === 'POST') {
      insertedPayout = JSON.parse(opts.body);
      return { ok: true, text: async () => JSON.stringify([{ id: 99, ...insertedPayout }]) };
    }
    return { ok: true, text: async () => '[]' };
  };

  try {
    await withEnv({ SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'mock-anon' }, async () => {
      // Caso 1: apenas R$ 16,11 liberados -> bloqueia saque com erro 400
      const rLow = createMockRes();
      await partnerApi(
        {
          method: 'POST',
          headers: { origin: 'https://tiwshirts.space', authorization: 'Bearer tok-123' },
          query: {},
          body: { action: 'request_payout', coupon_code: 'TIW10', pix_key: 'pix@parceiro.local' },
        },
        rLow
      );
      assert.equal(rLow.statusCode, 400);
      assert.ok(rLow.body.error.includes('50,00'));

      // Caso 2: R$ 53,64 liberados -> aprova saque apenas do saldo liberado (nao inclui O1 nem O2!)
      mockOrders = ordersAbove50;
      const rOk = createMockRes();
      await partnerApi(
        {
          method: 'POST',
          headers: { origin: 'https://tiwshirts.space', authorization: 'Bearer tok-123' },
          query: {},
          body: { action: 'request_payout', coupon_code: 'TIW10', pix_key: 'pix@parceiro.local' },
        },
        rOk
      );
      assert.equal(rOk.statusCode, 201);
      assert.equal(insertedPayout.amount, 53.64);
    });
  } finally {
    global.fetch = origFetch;
  }
});
