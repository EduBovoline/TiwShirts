const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const catalogHandler = require('../api/catalog');
const ordersHandler = require('../api/orders');

const ROOT = path.join(__dirname, '..');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
    end() {
      return this;
    },
  };
}

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function createMockElement(id = '') {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    tagName: 'DIV',
    value: '',
    checked: false,
    disabled: false,
    src: '',
    href: '',
    innerHTML: '',
    textContent: '',
    style: {},
    className: '',
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; },
    },
    children: [],
    parentNode: null,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      for (const fn of list) fn.call(this, evt);
    },
    closest() { return null; },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode) {
      newNode.parentNode = this;
      this.children.unshift(newNode);
      return newNode;
    },
  };
}

test('GET /api/catalog com tiw_inventory vazia restaura sob encomenda nas variantes oficiais sem inventar pronta entrega ou 3d', async () => {
  const prevFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/tiw_inventory')) {
        return { ok: true, status: 200, text: async () => '[]' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const res = createMockRes();
    await catalogHandler({ method: 'GET' }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.inventory_verified, true);
    const allSizes = res.body.products.flatMap((p) => p.options.flatMap((o) => o.sizes));
    assert.equal(allSizes.length, 145);
    assert.equal(allSizes.some((s) => s.status === 'PRONTA_ENTREGA'), false);
    assert.equal(allSizes.some((s) => s.status === 'ENVIO_3_DIAS'), false);
    assert.equal(allSizes.every((s) => s.status === 'PRE_COMPRA' && s.available === true && s.lead === '7 a 10 dias úteis'), true);

    for (const legalizaSku of [
      { sku: 'legaliza_pf_verde-militar_g', line: 'pf', color: 'verde-militar', size: 'G' },
      { sku: 'legaliza_casca_offwhite_m', line: 'casca', color: 'offwhite', size: 'M' },
      { sku: 'legaliza_espacoso_offwhite_g2', line: 'espacoso', color: 'offwhite', size: 'G2' },
    ]) {
      const checkNew = catalogHandler.resolveSkuAvailability(
        legalizaSku.sku,
        legalizaSku.line,
        legalizaSku.color,
        legalizaSku.size,
        { verified: true, finishedMap: {}, blankMap: {}, mtoMap: {} }
      );
      assert.equal(checkNew.status, 'PRE_COMPRA', `${legalizaSku.sku} deve estar disponivel no catalogo`);
      assert.equal(checkNew.available, true);
    }

    const outOfCatalog = catalogHandler.resolveSkuAvailability(
      'maconheiro_espacoso_offwhite_g2',
      'espacoso',
      'offwhite',
      'G2',
      { verified: true, finishedMap: {}, blankMap: {}, mtoMap: {} }
    );
    assert.equal(outOfCatalog.status, 'INDISPONIVEL');
    assert.equal(outOfCatalog.available, false);
    assert.equal(outOfCatalog.lead, null);
  } finally {
    global.fetch = prevFetch;
  }
});

test('GET /api/catalog em erro de leitura retorna 503 e nunca simula disponibilidade', async () => {
  const prevFetch = global.fetch;
  try {
    global.fetch = async () => ({ ok: false, status: 500, text: async () => 'db down' });
    const res = createMockRes();
    await catalogHandler({ method: 'GET' }, res);

    assert.equal(res.statusCode, 503);
    assert.equal(res.body.success, false);
    assert.equal(res.body.inventory_verified, false);
    const allSizes = res.body.products.flatMap((p) => p.options.flatMap((o) => o.sizes));
    assert.equal(allSizes.every((s) => s.status === 'INDISPONIVEL' && s.available === false), true);
  } finally {
    global.fetch = prevFetch;
  }
});

test('GET /api/catalog diferencia 3 estados (24h, 3d com reserva, ate 10d sob encomenda) e valida Eu Amo Tricomas GG off-white vs P preta', async () => {
  const prevFetch = global.fetch;
  try {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify([
          { key: 'tricomas_pf_offwhite_gg', kind: 'finished', qty: 1 },
          { key: 'maconheiro_pf_preto_p', kind: 'made_to_order', qty: 0 },
        ]),
    });

    const res = createMockRes();
    await catalogHandler({ method: 'GET' }, res);

    assert.equal(res.statusCode, 200);
    const allSizes = res.body.products.flatMap((p) => p.options.flatMap((o) => o.sizes));
    assert.equal(allSizes.some((s) => s.status === 'ENVIO_3_DIAS'), false, 'sem reserva blank nao pode haver envio 3d');

    const tricomas = res.body.products.find((p) => p.id === 'tricomas');
    const offwhiteGg = tricomas.options.find((o) => o.key === 'pf:offwhite').sizes.find((s) => s.size === 'GG');
    const pretaP = tricomas.options.find((o) => o.key === 'pf:preto').sizes.find((s) => s.size === 'P');
    assert.equal(offwhiteGg.status, 'PRONTA_ENTREGA');
    assert.equal(offwhiteGg.available, true);
    assert.equal(offwhiteGg.lead, 'até 1 dia útil');
    assert.equal(pretaP.status, 'PRE_COMPRA');
    assert.equal(pretaP.available, true);
    assert.equal(pretaP.lead, '7 a 10 dias úteis');

    const maconheiro = res.body.products.find((p) => p.id === 'maconheiro');
    const disabledMto = maconheiro.options.find((o) => o.key === 'pf:preto').sizes.find((s) => s.size === 'P');
    assert.equal(disabledMto.status, 'INDISPONIVEL');
    assert.equal(disabledMto.available, false);

    // Com reserva blank configurada -> ENVIO_3_DIAS
    const invWithBlank = { verified: true, finishedMap: {}, blankMap: { 'casca:offwhite:M': 1 }, mtoMap: {} };
    const blankAvail = catalogHandler.resolveSkuAvailability('justdoobit_casca_offwhite_m', 'casca', 'offwhite', 'M', invWithBlank);
    assert.equal(blankAvail.status, 'ENVIO_3_DIAS');
    assert.equal(blankAvail.lead, '3 dias úteis');
    assert.equal(blankAvail.available, true);
  } finally {
    global.fetch = prevFetch;
  }
});

test('UI product-page.js bloqueia compra e exibe Indisponivel quando /api/catalog retorna erro ou variante sem saldo', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'camiseta', 'just-doob-it.html'), 'utf8');
  const m = html.match(/window\.TIW_PRODUCT\s*=\s*(\{[\s\S]*?\});<\/script>/);
  const productData = JSON.parse(m[1]);

  const localStorage = createStorage();
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, createMockElement(id));
    return els.get(id);
  };
  const windowObj = {
    location: { origin: 'https://tiwshirts.space', search: '', hash: '' },
    localStorage,
    navigator: {},
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: function CustomEvent(n, i) { this.type = n; this.detail = i && i.detail; },
    fetch: async () => ({ ok: false, status: 503, json: async () => ({ success: false, inventory_verified: false }) }),
    setTimeout,
    clearTimeout,
    TIW_PRODUCT: productData,
  };
  windowObj.window = windowObj;
  const document = {
    activeElement: null,
    getElementById: getEl,
    querySelector(sel) {
      if (sel === '.btn-outline-add') return getEl('__add_btn');
      return null;
    },
    querySelectorAll() { return []; },
    createElement() { return createMockElement(''); },
    addEventListener() {},
  };
  const sandbox = {
    window: windowObj,
    document,
    localStorage,
    navigator: windowObj.navigator,
    fetch: windowObj.fetch,
    URLSearchParams,
    CustomEvent: windowObj.CustomEvent,
    setTimeout,
    clearTimeout,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'tiw-cart.js'), 'utf8'), sandbox);
  windowObj.TiwCart = sandbox.window.TiwCart;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'product-page.js'), 'utf8'), sandbox);
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(getEl('p-stock-badge').textContent, '● Indisponível no momento');
  assert.equal(getEl('p-buy-btn').disabled, true);
  assert.equal(getEl('p-buy-btn').textContent, 'INDISPONÍVEL NO MOMENTO');
  assert.equal(getEl('__add_btn').disabled, true);
  windowObj.tiwAddToCart();
  assert.equal(windowObj.TiwCart.getCount(), 0);
});

test('POST /api/orders bloqueia D2C sem saldo (409) e evento purchase so dispara 1x apos aprovacao no gateway sem PII', async () => {
  const prevFetch = global.fetch;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevWebhookSecret = process.env.INFINITEPAY_WEBHOOK_SECRET;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;

  const ordersDb = new Map();
  let decrementCalls = 0;
  const serverPurchaseEvents = [];
  ordersHandler._onPurchaseEvent = async (ev) => {
    serverPurchaseEvents.push(ev);
  };

  try {
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_key';
    process.env.INFINITEPAY_WEBHOOK_SECRET = 'wh_test_secret_123';

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();

      if (u.includes('/rest/v1/tiw_inventory')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([
              { key: 'justdoobit_pf_branco_m', kind: 'finished', qty: 1 },
              { key: 'tricomas_pf_offwhite_gg', kind: 'finished', qty: 1 },
              { key: 'maconheiro_pf_preto_p', kind: 'made_to_order', qty: 0 },
            ]),
        };
      }
      if (u.includes('/rest/v1/tiw_coupons')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([{ code: 'TIW10', partner_name: 'Teste Parceiro', discount_pct: 10, commission_pct: 10, active: true }]),
        };
      }
      if (u.includes('viacep.com.br')) {
        return { ok: true, status: 200, json: async () => ({ cep: '18090602', localidade: 'Sorocaba', uf: 'SP' }) };
      }
      if (u.includes('api.checkout.infinitepay.io')) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
        const row = JSON.parse(opts.body);
        ordersDb.set(row.order_id, { ...row, created_at: new Date().toISOString() });
        return { ok: true, status: 201, text: async () => '' };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'GET') {
        const match = u.match(/order_id=eq\.([^&]+)/);
        const oid = match ? decodeURIComponent(match[1]) : '';
        const found = ordersDb.get(oid);
        return { ok: true, status: 200, text: async () => JSON.stringify(found ? [found] : []) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'PATCH') {
        const matchOrder = u.match(/order_id=eq\.([^&]+)/);
        const matchStatus = u.match(/status=eq\.([^&]+)/);
        const oid = matchOrder ? decodeURIComponent(matchOrder[1]) : '';
        const expectedSt = matchStatus ? decodeURIComponent(matchStatus[1]) : null;
        const patch = JSON.parse(opts.body);
        const existing = ordersDb.get(oid);
        if (!existing || (expectedSt && existing.status !== expectedSt)) {
          return { ok: true, status: 200, text: async () => '[]' };
        }
        const updated = { ...existing, ...patch };
        ordersDb.set(oid, updated);
        return { ok: true, status: 200, text: async () => JSON.stringify([updated]) };
      }
      if (u.includes('/rest/v1/rpc/decrement_tiw_inventory')) {
        decrementCalls += 1;
        return { ok: true, status: 200, text: async () => JSON.stringify({ updated: 1 }) };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    // 1. Bloqueia item fora do catalogo e variante explicitamente desativada com 409
    const resOutCat = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Ana', email: 'a@a.com', phone: '15999999999', cpf: '12345678900', cep: '18090602', street: 'Rua Um', number: '10', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
          items: [{ sku: 'maconheiro_espacoso_offwhite_g2', qty: 1 }],
        },
      },
      resOutCat
    );
    assert.equal(resOutCat.statusCode, 409);

    const resUnavail = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Ana', email: 'a@a.com', phone: '15999999999', cpf: '12345678900', cep: '18090602', street: 'Rua Um', number: '10', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
          items: [{ sku: 'maconheiro_pf_preto_p', qty: 1 }],
        },
      },
      resUnavail
    );
    assert.equal(resUnavail.statusCode, 409);

    // Aceita Eu Amo Tricomas Classica P preta sob encomenda (ate 10 dias uteis)
    const resMtoTricomas = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Ana', email: 'a@a.com', phone: '15999999999', cpf: '12345678900', cep: '18090602', street: 'Rua Um', number: '10', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
          items: [{ sku: 'tricomas_pf_preto_p', qty: 1 }],
        },
      },
      resMtoTricomas
    );
    assert.equal(resMtoTricomas.statusCode, 201);
    assert.equal(resMtoTricomas.body.items[0].availability_status, 'PRE_COMPRA');
    assert.equal(resMtoTricomas.body.items[0].lead, '7 a 10 dias úteis');

    // 2. Cria pedido valido via TiwCart.submitOrder (NAO dispara purchase)
    const clientGaEvents = [];
    const clientStorage = createStorage();
    const cartCtx = {
      window: {
        location: { origin: 'https://tiwshirts.space', search: '', hash: '' },
        localStorage: clientStorage,
        gtag: (cmd, name, params) => clientGaEvents.push({ cmd, name, params }),
        clarity: () => {},
        fetch: async (url, opts) => {
          if (String(url).includes('/api/orders')) {
            const reqMock = { method: 'POST', headers: { origin: 'https://tiwshirts.space' }, query: {}, body: JSON.parse(opts.body) };
            const rMock = createMockRes();
            await ordersHandler(reqMock, rMock);
            return { ok: rMock.statusCode >= 200 && rMock.statusCode < 300, status: rMock.statusCode, json: async () => rMock.body };
          }
          return { ok: false, json: async () => null };
        },
      },
      localStorage: clientStorage,
      fetch: null,
      URLSearchParams,
      CustomEvent: function CustomEvent(n, i) { this.type = n; this.detail = i && i.detail; },
      console,
    };
    cartCtx.window.window = cartCtx.window;
    cartCtx.fetch = cartCtx.window.fetch;
    vm.createContext(cartCtx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'tiw-cart.js'), 'utf8'), cartCtx);

    const { TiwCart } = cartCtx.window;
    TiwCart.saveCoupon({ code: 'TIW10', partner_name: 'Teste', discount_pct: 10, commission_pct: 10 });
    TiwCart.addItem({ sku: 'justdoobit_pf_branco_m', name: 'Just Doob It', fit: 'Linha Clássica 30.1', size: 'M', price: 139, qty: 1, status: 'PRONTA_ENTREGA', lead: '24h' });

    const created = await TiwCart.submitOrder({
      lgpdAccepted: true,
      customer: {
        name: 'Cliente PII Secreto',
        cpf: '99988877766',
        email: 'secreto@cliente.com',
        phone: '15998887766',
        cep: '18090602',
        street: 'Av. Brasil',
        number: '100',
        neighborhood: 'Centro',
        city: 'Sorocaba',
        uf: 'SP',
      },
    });
    assert.equal(created.ok, true);
    const orderId = created.order.orderId;
    const statusToken = created.order.statusToken;
    assert.ok(statusToken);
    assert.equal(created.order.thankYouUrl.includes('status=pago'), false, 'thankYouUrl nao pode forjar status=pago');
    assert.equal(clientGaEvents.some((e) => e.name === 'purchase'), false, 'submitOrder nao pode disparar purchase');
    assert.equal(serverPurchaseEvents.length, 0);

    // Helper para rodar o script real de obrigado.html contra GET /api/orders?public_status=1
    const obrigadoHtml = fs.readFileSync(path.join(ROOT, 'obrigado.html'), 'utf8');
    const obrigadoScript = obrigadoHtml.match(/<script>\s*\(function \(\) \{[\s\S]*?<\/script>/g).pop().replace(/^<script>|<\/script>$/g, '');
    const runObrigado = async (searchStr, sharedStorage) => {
      const firedGa = [];
      const docEls = new Map();
      const getDocEl = (id) => {
        if (!docEls.has(id)) docEls.set(id, createMockElement(id));
        return docEls.get(id);
      };
      const obCtx = {
        window: {
          location: { search: searchStr },
          localStorage: sharedStorage,
          gtag: (cmd, name, params) => firedGa.push({ cmd, name, params }),
          clarity: () => {},
          fetch: async (u) => {
            const parsed = new URL(u, 'https://tiwshirts.space');
            const rMock = createMockRes();
            await ordersHandler(
              { method: 'GET', headers: {}, query: Object.fromEntries(parsed.searchParams.entries()) },
              rMock
            );
            return { ok: rMock.statusCode === 200, status: rMock.statusCode, json: async () => rMock.body };
          },
        },
        document: { getElementById: getDocEl },
        localStorage: sharedStorage,
        URLSearchParams,
        gtag: null,
        clarity: null,
        fetch: null,
        console,
      };
      obCtx.gtag = obCtx.window.gtag;
      obCtx.clarity = obCtx.window.clarity;
      obCtx.fetch = obCtx.window.fetch;
      vm.createContext(obCtx);
      vm.runInContext(obrigadoScript, obCtx);
      await new Promise((r) => setTimeout(r, 30));
      return { firedGa, getDocEl };
    };

    // 3. Mesmo abrindo obrigado.html com ?status=pago forjado enquanto pendente, NAO dispara purchase
    const obForged = await runObrigado(`?pedido=${orderId}&st=${statusToken}&status=pago`, createStorage());
    assert.equal(obForged.firedGa.some((e) => e.name === 'purchase'), false);
    assert.ok(obForged.getDocEl('status-badge').textContent.includes('Aguardando'));

    // 4. Webhook pending -> nao marca pago, nao baixa estoque, nao dispara purchase
    const resPendWh = createMockRes();
    await ordersHandler(
      { method: 'POST', headers: {}, query: { webhook: 'infinitepay', secret: 'wh_test_secret_123' }, body: { order_nsu: `${orderId}-TIW10`, status: 'pending', paid_amount: 0 } },
      resPendWh
    );
    assert.equal(resPendWh.statusCode, 200);
    assert.equal(resPendWh.body.payment_state, 'pending');
    assert.equal(resPendWh.body.purchase_recorded, false);
    assert.equal(ordersDb.get(orderId).status, 'aguardando_pagamento');
    assert.equal(serverPurchaseEvents.length, 0);

    // 5. Webhook approved -> aprova 1x, baixa estoque 1x, dispara 1 evento purchase sem PII e valores conferidos
    const resApprWh = createMockRes();
    await ordersHandler(
      { method: 'POST', headers: {}, query: { webhook: 'infinitepay', secret: 'wh_test_secret_123' }, body: { order_nsu: `${orderId}-TIW10`, status: 'paid', paid_amount: Math.round(created.order.total * 100) } },
      resApprWh
    );
    assert.equal(resApprWh.statusCode, 200);
    assert.equal(resApprWh.body.payment_state, 'approved');
    assert.equal(resApprWh.body.updated, true);
    assert.equal(resApprWh.body.duplicate, false);
    assert.equal(resApprWh.body.purchase_recorded, true);
    assert.equal(decrementCalls, 1);
    assert.equal(serverPurchaseEvents.length, 1);

    const srvEv = serverPurchaseEvents[0];
    assert.equal(srvEv.transaction_id, orderId);
    assert.equal(srvEv.currency, 'BRL');
    assert.equal(srvEv.value, created.order.total);
    assert.equal(srvEv.discount, 13.9);
    assert.ok(srvEv.shipping > 0);
    assert.equal(srvEv.coupon, 'TIW10');
    const serializedSrv = JSON.stringify(srvEv);
    assert.equal(serializedSrv.includes('Cliente PII Secreto'), false);
    assert.equal(serializedSrv.includes('secreto@cliente.com'), false);
    assert.equal(serializedSrv.includes('99988877766'), false);
    assert.equal(serializedSrv.includes('15998887766'), false);
    assert.equal(serializedSrv.includes('Av. Brasil'), false);

    // 6. Webhook repetido -> idempotente (nao duplica purchase nem baixa de estoque)
    const resDupWh = createMockRes();
    await ordersHandler(
      { method: 'POST', headers: {}, query: { webhook: 'infinitepay', secret: 'wh_test_secret_123' }, body: { order_nsu: `${orderId}-TIW10`, status: 'paid' } },
      resDupWh
    );
    assert.equal(resDupWh.statusCode, 200);
    assert.equal(resDupWh.body.updated, false);
    assert.equal(resDupWh.body.duplicate, true);
    assert.equal(resDupWh.body.purchase_recorded, false);
    assert.equal(decrementCalls, 1);
    assert.equal(serverPurchaseEvents.length, 1);

    // 7. obrigado.html no pedido aprovado dispara 1x e NAO duplica ao reabrir
    const obStorage = createStorage();
    const obFirst = await runObrigado(`?pedido=${orderId}&st=${statusToken}`, obStorage);
    const obPurchases1 = obFirst.firedGa.filter((e) => e.name === 'purchase');
    assert.equal(obPurchases1.length, 1);
    assert.equal(obPurchases1[0].params.transaction_id, orderId);
    assert.equal(obPurchases1[0].params.currency, 'BRL');
    assert.equal(obPurchases1[0].params.value, created.order.total);
    assert.equal(obPurchases1[0].params.discount, 13.9);
    assert.equal(obPurchases1[0].params.shipping, created.order.shipping.price);
    assert.equal(JSON.stringify(obPurchases1[0].params).includes('Cliente PII'), false);

    const obReload = await runObrigado(`?pedido=${orderId}&st=${statusToken}`, obStorage);
    assert.equal(obReload.firedGa.filter((e) => e.name === 'purchase').length, 0, 'Recarregar /obrigado nao pode duplicar purchase');

    // 8. Pedido recusado no webhook -> vai para cancelado e obrigado.html nao dispara purchase
    const resCreateRefused = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Outro', email: 'o@o.com', phone: '15999999999', cpf: '12345678900', cep: '18090602', street: 'Rua B', number: '20', neighborhood: 'Centro', city: 'Sorocaba', uf: 'SP' },
          items: [{ sku: 'justdoobit_pf_branco_m', qty: 1 }],
        },
      },
      resCreateRefused
    );
    assert.equal(resCreateRefused.statusCode, 201);
    const refId = resCreateRefused.body.order_id;
    const refTok = resCreateRefused.body.status_token;

    const resRefWh = createMockRes();
    await ordersHandler(
      { method: 'POST', headers: {}, query: { webhook: 'infinitepay', secret: 'wh_test_secret_123' }, body: { order_nsu: refId, status: 'refused' } },
      resRefWh
    );
    assert.equal(resRefWh.statusCode, 200);
    assert.equal(resRefWh.body.payment_state, 'refused');
    assert.equal(resRefWh.body.purchase_recorded, false);
    assert.equal(ordersDb.get(refId).status, 'cancelado');

    const obRefused = await runObrigado(`?pedido=${refId}&st=${refTok}`, createStorage());
    assert.equal(obRefused.firedGa.filter((e) => e.name === 'purchase').length, 0);
    assert.ok(obRefused.getDocEl('status-badge').textContent.includes('Não Aprovado'));
  } finally {
    delete ordersHandler._onPurchaseEvent;
    global.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
    if (prevWebhookSecret === undefined) delete process.env.INFINITEPAY_WEBHOOK_SECRET;
    else process.env.INFINITEPAY_WEBHOOK_SECRET = prevWebhookSecret;
  }
});

test('7 paginas de produto, index.html e materiais-parceiros seguem padrao editorial sem DTF/serigrafia/silk e sem pote na galeria de cores', () => {
  const camisetaDir = path.join(ROOT, 'camiseta');
  const files = fs.readdirSync(camisetaDir).filter((f) => f.endsWith('.html'));
  assert.equal(files.length, 7);

  const techniqueRegex = /\b(dtf|serigrafia|silk|sublima[cç][aã]o|dtg)\b/i;

  for (const file of files) {
    const html = fs.readFileSync(path.join(camisetaDir, file), 'utf8');
    assert.equal(techniqueRegex.test(html), false, `${file} nao deve mencionar tecnica de impressao`);
    assert.ok(html.includes('class="p-jar-card"'), `${file} deve mostrar pote reutilizavel perto da compra`);
    assert.ok(html.includes('A foto mostra a embalagem, não uma cor ou variação'), `${file} deve esclarecer que pote nao e outra cor`);
    assert.equal(html.includes('<div class="p-tag">CLÁSSICA 30.1'), false, `${file} nao deve abrir com especificacao tecnica`);
    assert.ok(html.includes('Comparativo de Caimento, Medidas e Acabamento'), `${file} deve usar caimento/medidas/acabamento como prova secundaria`);

    const thumbsBlock = (html.match(/<div class="p-thumbs">([\s\S]*?)<\/div>\s*<\/section>/) || [])[1] || '';
    assert.equal(thumbsBlock.includes('pote-shoot-vert-1'), false, `${file} nao deve colocar foto do pote nas miniaturas da camiseta`);

    const prodMatch = html.match(/window\.TIW_PRODUCT\s*=\s*(\{[\s\S]*?\});<\/script>/);
    const prod = JSON.parse(prodMatch[1]);
    assert.equal(prod.images.some((img) => img.includes('pote-shoot-vert-1')), false, `${file} images[] nao deve misturar pote`);
    assert.ok(html.includes('R$ 139') && html.includes('R$ 179'), `${file} deve preservar precos oficiais`);
  }

  for (const storeFile of ['index.html', 'materiais-parceiros.html', 'atacado.html', 'assets/home.js', 'assets/product-page.js']) {
    const content = fs.readFileSync(path.join(ROOT, storeFile), 'utf8');
    assert.equal(techniqueRegex.test(content), false, `${storeFile} nao deve mencionar DTF/serigrafia/silk`);
  }
});
