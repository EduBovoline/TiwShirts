const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function createMockElement(id = '') {
  const attrs = new Map();
  return {
    id,
    innerHTML: '',
    textContent: '',
    href: '',
    style: {},
    className: '',
    classList: {
      classes: new Set(),
      add(c) {
        this.classes.add(c);
      },
      remove(c) {
        this.classes.delete(c);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
  };
}

// Decodificador ISO/IEC 18004 independente para validar matriz QR V1-V6 Level L Mask 0
function decodeIsoQrMatrix(mat) {
  const EC_SPEC_L = {
    1: { total: 26, data: 19, ec: 7, blocks: 1, align: null },
    2: { total: 44, data: 34, ec: 10, blocks: 1, align: 18 },
    3: { total: 70, data: 55, ec: 15, blocks: 1, align: 22 },
    4: { total: 100, data: 80, ec: 20, blocks: 1, align: 26 },
    5: { total: 134, data: 108, ec: 26, blocks: 1, align: 30 },
    6: { total: 172, data: 136, ec: 18, blocks: 2, align: 34 },
  };
  const size = mat.length;
  const ver = (size - 17) / 4;
  assert.ok(EC_SPEC_L[ver], `Versão QR inesperada: ${ver} (size=${size})`);
  const spec = EC_SPEC_L[ver];

  let fmt1 = 0;
  let fmt2 = 0;
  for (let k = 0; k < 15; k++) {
    const r1 = k < 6 ? k : k < 8 ? k + 1 : size - 15 + k;
    fmt1 |= (mat[r1][8] ? 1 : 0) << k;
    const c2 = k < 8 ? size - 1 - k : k === 8 ? 7 : 14 - k;
    fmt2 |= (mat[8][c2] ? 1 : 0) << k;
  }
  const bchRem = (val) => {
    let b = val;
    for (let i = 14; i >= 10; i--) {
      if ((b >> i) & 1) b ^= 0x537 << (i - 10);
    }
    return b;
  };
  const u1 = fmt1 ^ 0x5412;
  const u2 = fmt2 ^ 0x5412;
  const bchValid = bchRem(u1) === 0 && bchRem(u2) === 0 && fmt1 === fmt2;
  const ecBits = (u1 >> 13) & 3;
  const maskBits = (u1 >> 10) & 7;

  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (r0, c0, h, w) => {
    for (let r = r0; r < r0 + h; r++) {
      for (let c = c0; c < c0 + w; c++) {
        if (r >= 0 && r < size && c >= 0 && c < size) reserved[r][c] = true;
      }
    }
  };
  mark(0, 0, 9, 9);
  mark(0, size - 8, 9, 8);
  mark(size - 8, 0, 8, 9);
  for (let i = 0; i < size; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
  }
  if (spec.align) mark(spec.align - 2, spec.align - 2, 5, 5);

  const bits = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!reserved[r][c]) {
          const m = maskBits === 0 ? ((r + c) % 2 === 0 ? 1 : 0) : 0;
          bits.push((mat[r][c] ? 1 : 0) ^ m);
        }
      }
    }
    up = !up;
  }

  const allCodewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let cw = 0;
    for (let j = 0; j < 8; j++) cw = (cw << 1) | bits[i + j];
    allCodewords.push(cw);
  }
  const codewords = allCodewords.slice(0, spec.total);

  // Reed-Solomon GF(256) syndrome check (0x11d)
  const GF_EXP = new Array(512);
  const GF_LOG = new Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  const gfMul = (a, b) => (a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0);

  const dataPerBlock = Math.floor(spec.data / spec.blocks);
  let nonZeroSyndromes = 0;
  const deinterleavedData = [];
  for (let b = 0; b < spec.blocks; b++) {
    const block = [];
    for (let i = 0; i < dataPerBlock; i++) {
      const byteVal = codewords[i * spec.blocks + b];
      block.push(byteVal);
      deinterleavedData.push(byteVal);
    }
    for (let i = 0; i < spec.ec; i++) {
      block.push(codewords[spec.data + i * spec.blocks + b]);
    }
    for (let s = 0; s < spec.ec; s++) {
      let val = 0;
      const root = GF_EXP[s];
      for (let i = 0; i < block.length; i++) val = gfMul(val, root) ^ block[i];
      if (val !== 0) nonZeroSyndromes++;
    }
  }

  const mode = (deinterleavedData[0] >> 4) & 0xf;
  const len = ((deinterleavedData[0] & 0xf) << 4) | ((deinterleavedData[1] >> 4) & 0xf);
  const out = [];
  for (let i = 0; i < len; i++) {
    const hi = deinterleavedData[1 + i] & 0xf;
    const lo = (deinterleavedData[2 + i] >> 4) & 0xf;
    out.push((hi << 4) | lo);
  }
  return {
    version: ver,
    size,
    fmtHex: '0x' + fmt1.toString(16),
    bchValid,
    ecBits,
    maskBits,
    nonZeroSyndromes,
    mode,
    len,
    decoded: Buffer.from(out).toString('utf8'),
  };
}

test('Medição funil sintético: link InfinitePay registra order_created (0 purchase), pendente/abandonado/recusado geram 0 purchase, confirmado conta 1x com TIW10 e itens mesmo após reload e webhook repetido', async () => {
  const prevFetch = global.fetch;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevWebhookSecret = process.env.INFINITEPAY_WEBHOOK_SECRET;

  const ordersDb = new Map();
  let decrementCalls = 0;
  const serverPurchaseEvents = [];
  ordersHandler._onPurchaseEvent = async (ev) => {
    serverPurchaseEvents.push(ev);
  };

  try {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_measurement';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_measurement';
    process.env.INFINITEPAY_WEBHOOK_SECRET = 'wh_test_measurement_123';

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();

      if (u.includes('/rest/v1/tiw_inventory')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([{ key: 'tricomas_pf_offwhite_gg', kind: 'finished', qty: 1 }]),
        };
      }
      if (u.includes('/rest/v1/tiw_coupons')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([
              { code: 'TIW10', partner_name: 'Parceiro Sintético', discount_pct: 10, commission_pct: 10, active: true, expires_at: null },
            ]),
        };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
        const row = JSON.parse(opts.body);
        ordersDb.set(row.order_id, { ...row, created_at: new Date().toISOString() });
        return { ok: true, status: 201, text: async () => '' };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'GET') {
        const m = u.match(/order_id=eq\.([^&]+)/);
        const oid = m ? decodeURIComponent(m[1]).toUpperCase() : '';
        const found = ordersDb.get(oid);
        return { ok: true, status: 200, text: async () => JSON.stringify(found ? [found] : []) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'PATCH') {
        const mO = u.match(/order_id=eq\.([^&]+)/);
        const mS = u.match(/status=eq\.([^&]+)/);
        const mIn = u.match(/status=in\.\(([^)]+)\)/);
        const oid = mO ? decodeURIComponent(mO[1]).toUpperCase() : '';
        const existing = ordersDb.get(oid);
        const exp = mS ? decodeURIComponent(mS[1]) : null;
        const allowedIn = mIn ? decodeURIComponent(mIn[1]).split(',') : null;
        if (!existing || (exp && existing.status !== exp) || (allowedIn && !allowedIn.includes(existing.status))) {
          return { ok: true, status: 200, text: async () => '[]' };
        }
        const patch = JSON.parse(opts.body);
        const updated = { ...existing, ...patch };
        ordersDb.set(oid, updated);
        return { ok: true, status: 200, text: async () => JSON.stringify([updated]) };
      }
      if (u.includes('/rest/v1/rpc/decrement_tiw_inventory')) {
        decrementCalls += 1;
        return { ok: true, status: 200, text: async () => JSON.stringify({ updated: 1 }) };
      }
      if (u.includes('api.checkout.infinitepay.io')) {
        const parsed = JSON.parse(opts.body || '{}');
        return { ok: true, status: 200, json: async () => ({ checkout_url: `https://checkout.infinitepay.io/link/${parsed.order_nsu}` }) };
      }
      if (u.includes('melhorenvio.com.br') || u.includes('viacep.com.br') || u.includes('resend.com')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const clientGaEvents = [];
    const clientStorage = createStorage();
    const cartCtx = {
      window: {
        location: { origin: 'https://tiwshirts.space', search: '?cupom=TIW10', hash: '' },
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
      CustomEvent: function CustomEvent(n, i) {
        this.type = n;
        this.detail = i && i.detail;
      },
      console,
    };
    cartCtx.window.window = cartCtx.window;
    cartCtx.fetch = cartCtx.window.fetch;
    vm.createContext(cartCtx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'tiw-cart.js'), 'utf8'), cartCtx);

    const { TiwCart } = cartCtx.window;
    const syntheticCustomer = {
      name: 'Teste Sintetico Medicao',
      cpf: '11122233344',
      email: 'sintetico@exemplo.invalid',
      phone: '15999990000',
      cep: '18090602',
      street: 'Rua Sintética',
      number: '10',
      neighborhood: 'Centro',
      city: 'Sorocaba',
      uf: 'SP',
    };

    const createSyntheticViaUi = async () => {
      TiwCart.saveCoupon({ code: 'TIW10', partner_name: 'Parceiro Sintético', discount_pct: 10, commission_pct: 10 });
      TiwCart.addItem({
        sku: 'tricomas_pf_offwhite_gg',
        name: 'Eu Amo Tricomas',
        fit: 'Linha Clássica 30.1 OG Kush (Off-White)',
        size: 'GG',
        price: 139,
        qty: 1,
        status: 'PRONTA_ENTREGA',
        lead: 'até 1 dia útil',
      });
      return TiwCart.submitOrder({ lgpdAccepted: true, customer: syntheticCustomer });
    };

    // Cria 3 pedidos gerando link da InfinitePay
    const abandoned = await createSyntheticViaUi();
    const refused = await createSyntheticViaUi();
    const approved = await createSyntheticViaUi();
    assert.equal(abandoned.ok, true);
    assert.equal(refused.ok, true);
    assert.equal(approved.ok, true);

    const orderCreatedEvents = clientGaEvents.filter((e) => e.name === 'order_created');
    assert.equal(orderCreatedEvents.length, 3, 'Gerar link da InfinitePay deve registrar order_created para cada pedido');
    assert.equal(orderCreatedEvents[2].params.transaction_id, approved.order.orderId);
    assert.equal(orderCreatedEvents[2].params.coupon, 'TIW10');
    assert.equal(orderCreatedEvents[2].params.items[0].item_id, 'tricomas_pf_offwhite_gg');
    assert.equal(clientGaEvents.filter((e) => e.name === 'purchase').length, 0, 'Gerar link da InfinitePay nunca pode disparar purchase no cliente');
    assert.equal(serverPurchaseEvents.length, 0, 'Gerar link da InfinitePay nunca pode disparar purchase no servidor');

    // Runner fiel de obrigado.html
    const obrigadoHtml = fs.readFileSync(path.join(ROOT, 'obrigado.html'), 'utf8');
    const obrigadoScript = obrigadoHtml
      .match(/<script>\s*\(function \(\) \{[\s\S]*?<\/script>/g)
      .pop()
      .replace(/^<script>|<\/script>$/g, '');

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
      await new Promise((r) => setTimeout(r, 25));
      return { firedGa, getDocEl };
    };

    // 1) Abandonado (incluindo tentativa de forjar ?status=pago&approved=1) -> 0 purchase
    const obAbandNormal = await runObrigado(`?pedido=${abandoned.order.orderId}&st=${abandoned.order.statusToken}`, createStorage());
    const obAbandForged = await runObrigado(`?pedido=${abandoned.order.orderId}&st=${abandoned.order.statusToken}&status=pago&approved=1`, createStorage());
    assert.equal(obAbandNormal.firedGa.filter((e) => e.name === 'purchase').length, 0);
    assert.equal(obAbandForged.firedGa.filter((e) => e.name === 'purchase').length, 0);
    assert.ok(obAbandForged.getDocEl('status-badge').textContent.includes('Aguardando'));

    // 2) Pendente via webhook -> 0 purchase no servidor e no cliente
    const whPending = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: {},
        query: { webhook: 'infinitepay', secret: 'wh_test_measurement_123' },
        body: { order_nsu: `${approved.order.orderId}-TIW10`, status: 'pending', paid: false, paid_amount: 0 },
      },
      whPending
    );
    assert.equal(whPending.statusCode, 200);
    assert.equal(whPending.body.payment_state, 'pending');
    assert.equal(whPending.body.purchase_recorded, false);
    assert.equal(serverPurchaseEvents.length, 0);
    const obPending = await runObrigado(`?pedido=${approved.order.orderId}&st=${approved.order.statusToken}`, createStorage());
    assert.equal(obPending.firedGa.filter((e) => e.name === 'purchase').length, 0);

    // 3) Recusado via webhook -> 0 purchase no servidor e no cliente
    const whRefused = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: {},
        query: { webhook: 'infinitepay', secret: 'wh_test_measurement_123' },
        body: { order_nsu: `${refused.order.orderId}-TIW10`, status: 'refused' },
      },
      whRefused
    );
    assert.equal(whRefused.statusCode, 200);
    assert.equal(whRefused.body.payment_state, 'refused');
    assert.equal(whRefused.body.purchase_recorded, false);
    assert.equal(serverPurchaseEvents.length, 0);
    const obRefused = await runObrigado(`?pedido=${refused.order.orderId}&st=${refused.order.statusToken}`, createStorage());
    assert.equal(obRefused.firedGa.filter((e) => e.name === 'purchase').length, 0);
    assert.ok(obRefused.getDocEl('status-badge').textContent.includes('Não Aprovado'));

    // 4) Confirmado pelo servidor -> exatamente 1 purchase no servidor, mesmo repetindo webhook
    const whPaid1 = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: {},
        query: { webhook: 'infinitepay', secret: 'wh_test_measurement_123' },
        body: {
          order_nsu: `${approved.order.orderId}-TIW10`,
          status: 'paid',
          paid: true,
          paid_amount: Math.round(approved.order.total * 100),
        },
      },
      whPaid1
    );
    assert.equal(whPaid1.statusCode, 200);
    assert.equal(whPaid1.body.payment_state, 'approved');
    assert.equal(whPaid1.body.updated, true);
    assert.equal(whPaid1.body.duplicate, false);
    assert.equal(whPaid1.body.purchase_recorded, true);
    assert.equal(serverPurchaseEvents.length, 1);
    assert.equal(decrementCalls, 1);

    const srvPurchase = serverPurchaseEvents[0];
    assert.equal(srvPurchase.transaction_id, approved.order.orderId);
    assert.equal(srvPurchase.coupon, 'TIW10');
    assert.equal(srvPurchase.items.length, 1);
    assert.equal(srvPurchase.items[0].item_id, 'tricomas_pf_offwhite_gg');
    assert.equal(srvPurchase.items[0].quantity, 1);
    assert.equal(srvPurchase.value, approved.order.total);
    assert.equal(srvPurchase.discount, 13.9);
    assert.ok(srvPurchase.shipping > 0);
    assert.equal(JSON.stringify(srvPurchase).includes('Teste Sintetico'), false);
    assert.equal(JSON.stringify(srvPurchase).includes('sintetico@exemplo.invalid'), false);

    // Repetir confirmação do servidor (2x)
    for (let r = 0; r < 2; r++) {
      const whDup = createMockRes();
      await ordersHandler(
        {
          method: 'POST',
          headers: {},
          query: { webhook: 'infinitepay', secret: 'wh_test_measurement_123' },
          body: { order_nsu: `${approved.order.orderId}-TIW10`, status: 'paid', paid: true },
        },
        whDup
      );
      assert.equal(whDup.statusCode, 200);
      assert.equal(whDup.body.updated, false);
      assert.equal(whDup.body.duplicate, true);
      assert.equal(whDup.body.purchase_recorded, false);
    }
    assert.equal(serverPurchaseEvents.length, 1);
    assert.equal(decrementCalls, 1);

    // 5) Abrir /obrigado após confirmação dispara 1x no cliente e 0x ao recarregar
    const obSharedStorage = createStorage();
    const obOk1 = await runObrigado(`?pedido=${approved.order.orderId}&st=${approved.order.statusToken}`, obSharedStorage);
    const cliPurchases = obOk1.firedGa.filter((e) => e.name === 'purchase');
    assert.equal(cliPurchases.length, 1);
    assert.equal(cliPurchases[0].params.transaction_id, approved.order.orderId);
    assert.equal(cliPurchases[0].params.coupon, 'TIW10');
    assert.equal(cliPurchases[0].params.items.length, 1);
    assert.equal(cliPurchases[0].params.items[0].item_id, 'tricomas_pf_offwhite_gg');
    assert.equal(cliPurchases[0].params.value, approved.order.total);
    assert.equal(cliPurchases[0].params.discount, 13.9);
    assert.ok(cliPurchases[0].params.shipping > 0);
    assert.equal(JSON.stringify(cliPurchases[0].params).includes('Teste Sintetico'), false);

    const obReload1 = await runObrigado(`?pedido=${approved.order.orderId}&st=${approved.order.statusToken}`, obSharedStorage);
    const obReload2 = await runObrigado(`?pedido=${approved.order.orderId}&st=${approved.order.statusToken}`, obSharedStorage);
    assert.equal(obReload1.firedGa.filter((e) => e.name === 'purchase').length, 0);
    assert.equal(obReload2.firedGa.filter((e) => e.name === 'purchase').length, 0);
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

test('Central de Cards: Eu Amo Tricomas -> OG Kush (offwhite) alinha foto real da loja, link copiado e QR ISO/IEC 18004 decodificável', () => {
  const matHtml = fs.readFileSync(path.join(ROOT, 'materiais-parceiros.html'), 'utf8');
  const tricomasHtml = fs.readFileSync(path.join(ROOT, 'camiseta', 'eu-amo-tricomas.html'), 'utf8');

  // 1. Confirma o produto real e a variante OG Kush off-white na página da loja
  const prodMatch = tricomasHtml.match(/window\.TIW_PRODUCT\s*=\s*(\{[\s\S]*?\});/);
  assert.ok(prodMatch, 'window.TIW_PRODUCT encontrado em camiseta/eu-amo-tricomas.html');
  const tiwProduct = JSON.parse(prodMatch[1]);
  const ogVariant = tiwProduct.variants.find((v) => v.lineId === 'pf' && v.colorId === 'offwhite');
  assert.ok(ogVariant, 'Variante Clássica OG Kush (offwhite) presente');
  assert.equal(ogVariant.colorwayLabel, 'OG Kush');
  const storePhotoPath = '/' + tiwProduct.images[ogVariant.imgFrom].replace(/^\//, '');
  assert.equal(storePhotoPath, '/assets/tricomas-ogkush-1.jpeg');
  assert.equal(fs.existsSync(path.join(ROOT, 'assets', 'tricomas-ogkush-1.jpeg')), true);

  // 2. Confirma que materiais-parceiros.html mapeia exatamente a mesma foto e opçőes
  assert.ok(matHtml.includes("offwhite: '/assets/tricomas-ogkush-1.jpeg'"));
  assert.ok(matHtml.includes('<option value="/assets/tricomas-ogkush-1.jpeg">Eu Amo Tricomas — OG Kush (Off-White)</option>'));
  assert.ok(matHtml.includes("{ id: 'offwhite', label: 'OG Kush (Off-White)' }"));
  assert.ok(matHtml.includes('drawToCanvas(url, qrCanvas.getContext(\'2d\'), 0, 0, qrCanvas.width, 4)'));
  assert.ok(matHtml.includes('drawToCanvas(getShareUrl(), qrExport.getContext(\'2d\'), 0, 0, 480, 4)'));

  // 3. Extrai TiwQR real e verifica decodificação ISO/IEC 18004 literal para a URL da variante e para versões V2..V6
  const s = matHtml.indexOf('var TiwQR = (function () {');
  const e = matHtml.indexOf('return { buildMatrix: buildMatrix, drawToCanvas: drawToCanvas };', s);
  const tiwQrSrc = matHtml.slice(s, matHtml.indexOf('})();', e) + 5);
  const TiwQR = new Function(tiwQrSrc + '; return TiwQR;')();

  const expectedUrl = 'https://tiwshirts.space/camiseta/eu-amo-tricomas?cor=offwhite&cupom=TIW10';
  const mat = TiwQR.buildMatrix(expectedUrl);
  const decoded = decodeIsoQrMatrix(mat);
  assert.equal(decoded.bchValid, true, 'Format info BCH(15,5) deve ser válido (0x77c4)');
  assert.equal(decoded.fmtHex, '0x77c4');
  assert.equal(decoded.ecBits, 1); // EC Level L
  assert.equal(decoded.maskBits, 0); // Mask 0
  assert.equal(decoded.nonZeroSyndromes, 0, 'Todas as síndromes Reed-Solomon devem ser zero');
  assert.equal(decoded.decoded, expectedUrl, 'QR decodificado deve corresponder exatamente ao link copiado');

  // Testa também V2, V3, V5 e V6 (que usa 2 blocos intercalados)
  for (const extraUrl of [
    'https://tiwshirts.space/',
    'https://tiwshirts.space/?cupom=TIW10',
    'https://tiwshirts.space/camiseta/legaliza-pra-pobre-tambem?cupom=PARCEIRO01',
    'https://tiwshirts.space/camiseta/eu-amo-tricomas?cor=azul-marinho&cupom=PARCEIRO_LONGO_TESTE_0123456789',
  ]) {
    const res = decodeIsoQrMatrix(TiwQR.buildMatrix(extraUrl));
    assert.equal(res.bchValid, true);
    assert.equal(res.nonZeroSyndromes, 0);
    assert.equal(res.decoded, extraUrl);
  }
});
