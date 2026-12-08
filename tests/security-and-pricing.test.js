const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  escapeHtml,
  safeTimingEqual,
  assertSafeHttpsUrl,
  parseBody,
  normalizeCouponCode,
  serviceOrAnonHeaders,
} = require('../api/_supabase');
const { quoteShippingOptions, buildConsolidatedVolume } = require('../api/shipping');
const ordersHandler = require('../api/orders');
const partnerRequestsHandler = require('../api/partner-requests');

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

test('escapeHtml neutraliza tags e aspas', () => {
  const dirty = `<script>alert("x'&")</script>`;
  assert.equal(escapeHtml(dirty), '&lt;script&gt;alert(&quot;x&#39;&amp;&quot;)&lt;/script&gt;');
});

test('safeTimingEqual compara corretamente tamanhos iguais e diferentes', () => {
  assert.equal(safeTimingEqual('segredo123', 'segredo123'), true);
  assert.equal(safeTimingEqual('segredo123', 'segredo124'), false);
  assert.equal(safeTimingEqual('segredo', 'segredo123'), false);
  assert.equal(safeTimingEqual('', ''), false);
});

test('assertSafeHttpsUrl bloqueia esquemas inseguros e IPs internos (anti-SSRF)', () => {
  assert.equal(assertSafeHttpsUrl('https://tiwshirts.space/ok'), 'https://tiwshirts.space/ok');
  assert.equal(
    assertSafeHttpsUrl('https://discord.com/api/webhooks/1/abc', { allowedHosts: ['discord.com'] }),
    'https://discord.com/api/webhooks/1/abc'
  );
  assert.throws(() => assertSafeHttpsUrl('http://tiwshirts.space'));
  assert.throws(() => assertSafeHttpsUrl('javascript:alert(1)'));
  assert.throws(() => assertSafeHttpsUrl('https://127.0.0.1/admin'));
  assert.throws(() => assertSafeHttpsUrl('https://169.254.169.254/latest/meta-data/'));
  assert.throws(() => assertSafeHttpsUrl('https://10.0.0.5/internal'));
  assert.throws(() => assertSafeHttpsUrl('https://evil.com/hook', { allowedHosts: ['discord.com'] }));
});

test('parseBody retorna 400 em JSON invalido e normalizeCouponCode limpa entrada', () => {
  assert.throws(
    () => parseBody({ body: '{"broken": ' }),
    (err) => err && err.statusCode === 400
  );
  assert.equal(normalizeCouponCode('  chico 10!@# '), 'CHICO10');
});

test('quoteShippingOptions valida CEP e buildConsolidatedVolume limita caixas anti-OOM', async () => {
  const bad = await quoteShippingOptions({ to_cep: '123' });
  assert.equal(bad.success, false);
  assert.equal(bad.status, 400);

  const ok = await quoteShippingOptions({ to_cep: '18090602', qty: 2 });
  assert.equal(ok.success, true);
  assert.ok(Array.isArray(ok.options) && ok.options.length > 0);
  assert.ok(ok.options[0].price <= ok.options[ok.options.length - 1].price);

  const vols = buildConsolidatedVolume(999999999);
  assert.equal(vols.length, 20);
});

test('POST /api/orders rejeita SKU adulterado (R$ 0,01), falta de aceite LGPD e webhook sem secret', async () => {
  const resNoLgpd = createMockRes();
  await ordersHandler(
    {
      method: 'POST',
      headers: { origin: 'https://tiwshirts.space' },
      query: {},
      body: {
        customer: { name: 'Teste', cep: '18090602' },
        items: [{ sku: 'maconheiro_pf_preto_g', qty: 1 }],
      },
    },
    resNoLgpd
  );
  assert.equal(resNoLgpd.statusCode, 400);

  const resTamper = createMockRes();
  await ordersHandler(
    {
      method: 'POST',
      headers: { origin: 'https://tiwshirts.space' },
      query: {},
      body: {
        lgpd_accepted: true,
        customer: { name: 'Teste', cep: '18090602' },
        items: [{ sku: 'maconheiro_hack_preto_g', qty: 1, price: 0.01 }],
      },
    },
    resTamper
  );
  assert.equal(resTamper.statusCode, 400);

  const resWebhook = createMockRes();
  await ordersHandler(
    {
      method: 'POST',
      headers: {},
      query: { webhook: 'infinitepay' },
      body: { order_nsu: 'TIW-FAKE-0001' },
    },
    resWebhook
  );
  assert.equal(resWebhook.statusCode, 401);
});

test('api/orders.js usa checkout unificado InfinitePay sem qrserver ou chave Pix hardcoded', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'api', 'orders.js'), 'utf8');
  assert.equal(src.includes('api.qrserver.com'), false);
  assert.equal(src.includes('+5515981512083'), false);
  assert.equal(src.includes('buildPixPayload'), false);
});

test('paginas publicas e kit de parceiros sem mencao 10+10 e kit.json valido', () => {
  const root = path.join(__dirname, '..');
  const pages = [
    'parceiros.html',
    'minha-conta.html',
    'indica.html',
    'politicas.html',
    'parceiros-obrigado.html',
    'materiais-parceiros.html',
    'atacado-obrigado.html',
  ];
  for (const p of pages) {
    const html = fs.readFileSync(path.join(root, p), 'utf8');
    assert.equal(html.includes('10+10'), false, p + ' nao deve conter 10+10');
    assert.equal(html.includes('10-10'), false, p + ' nao deve conter 10-10');
  }
  const kit = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'parceiros-kit', 'kit.json'), 'utf8'));
  assert.ok(Array.isArray(kit.items) && kit.items.length >= 10);
});

test('serviceOrAnonHeaders omite Authorization Bearer para chaves sb_secret_ e envia para JWT legado', () => {
  const prevSecret = process.env.SUPABASE_SECRET_KEY;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test123';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const hNew = serviceOrAnonHeaders();
    assert.equal(hNew.apikey, 'sb_secret_test123');
    assert.equal(hNew.Authorization, undefined);

    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJ.test.jwt';
    const hLegacy = serviceOrAnonHeaders();
    assert.equal(hLegacy.apikey, 'eyJ.test.jwt');
    assert.equal(hLegacy.Authorization, 'Bearer eyJ.test.jwt');
  } finally {
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
});

test('POST /api/partner-requests public_apply faz fallback anon quando Auth Admin retorna 401 Invalid API key', async () => {
  const prevFetch = global.fetch;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];

  try {
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'invalid_legacy_key_value';

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();
      const headers = opts.headers || {};
      const body = opts.body ? JSON.parse(opts.body) : null;
      calls.push({ url: u, method, headers, body });

      if (u.includes('/rest/v1/tiw_coupons?')) {
        return { ok: true, status: 200, text: async () => '[]' };
      }
      if (u.includes('/auth/v1/admin/users')) {
        return {
          ok: false,
          status: 401,
          text: async () => JSON.stringify({ msg: 'Invalid API key' }),
        };
      }
      if (u.includes('/rest/v1/tiw_partner_requests') && method === 'POST') {
        assert.equal(headers.Prefer, 'return=minimal');
        assert.equal(body.user_id, null);
        return { ok: true, status: 201, text: async () => '' };
      }
      if (u.includes('/rest/v1/tiw_comm_settings') || u.includes('/rest/v1/tiw_comm_logs')) {
        return { ok: true, status: 200, text: async () => '[]' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const res = createMockRes();
    await partnerRequestsHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          action: 'public_apply',
          lgpd_accepted: true,
          email: 'natasha@exemplo.com',
          password: 'segredo123',
          partner_name: 'Natasha Teste',
          requested_code: 'RELAXANATASHA',
          whatsapp: '15999999999',
        },
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.saved_in_db, true);
    assert.equal(res.body.account_created, false);
    assert.equal(JSON.stringify(res.body).includes('Invalid API key'), false);
    assert.ok(calls.some((c) => c.url.includes('/rest/v1/tiw_partner_requests') && c.method === 'POST'));
  } finally {
    global.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
});

test('admin.html e parceiros.html contem estrutura de gestao de estoque, email de afiliado e modo admin', () => {
  const root = path.join(__dirname, '..');
  const adminHtml = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  const parceirosHtml = fs.readFileSync(path.join(root, 'parceiros.html'), 'utf8');

  assert.ok(adminHtml.includes('id="inv-save-bar"'));
  assert.ok(adminHtml.includes('id="affiliate-preview-drawer"'));
  assert.ok(adminHtml.includes('id="cm-email"'));
  assert.ok(parceirosHtml.includes('id="admin-preview-bar"'));
  assert.ok(parceirosHtml.includes('id="admin-preview-select"'));
});

test('POST /api/orders B2B exige autorizacao (403), exige multiplo de 12 (400) e cobra atacado R$69/R$89 com fallback anon (201)', async () => {
  const prevFetch = global.fetch;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;

  try {
    // 1. Sem autorizacao B2B -> 403
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/rpc/verify_b2b_access')) {
        return { ok: true, status: 200, text: async () => '[]' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };
    const resUnauth = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          order_type: 'b2b',
          b2b_protocol: 'B2B-FAKE',
          b2b_access_code: 'WRONG1',
          lgpd_accepted: true,
          customer: { name: 'Teste', cep: '18090602' },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 12 }],
        },
      },
      resUnauth
    );
    assert.equal(resUnauth.statusCode, 403);

    // 2. Autorizado, mas 10 pecas (nao multiplo de 12) -> 400
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/rpc/verify_b2b_access')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([{ protocol: 'B2B-TEST-001', nome: 'Teste', loja: 'Skateshop Teste', cidade: 'Sorocaba / SP', email: 't@t.com', zap: '15999999999' }]),
        };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };
    const resBadMoq = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          order_type: 'b2b',
          b2b_protocol: 'B2B-TEST-001',
          b2b_access_code: 'TIW-OK1234',
          lgpd_accepted: true,
          customer: { name: 'Teste', cep: '18090602' },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 10 }],
        },
      },
      resBadMoq
    );
    assert.equal(resBadMoq.statusCode, 400);

    // 3. Autorizado, 12 pecas (6 Classica + 4 OverHeavy + 2 OverLight = R$ 948,00), service key 401 -> fallback anon 201
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'bad_service_key';
    const orderPosts = [];
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();
      const headers = opts.headers || {};

      if (u.includes('/rest/v1/rpc/verify_b2b_access')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([{ protocol: 'B2B-TEST-001', nome: 'Teste', loja: 'Skateshop Teste', cidade: 'Sorocaba / SP', email: 't@t.com', zap: '15999999999' }]),
        };
      }
      if (u.includes('viacep.com.br')) {
        return { ok: true, status: 200, json: async () => ({ cep: '18090602', localidade: 'Sorocaba', uf: 'SP' }) };
      }
      if (u.includes('api.checkout.infinitepay.io')) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
        orderPosts.push({ apikey: headers.apikey, body: JSON.parse(opts.body) });
        if (headers.apikey === 'bad_service_key') {
          return { ok: false, status: 401, text: async () => JSON.stringify({ message: 'Invalid API key' }) };
        }
        return { ok: true, status: 201, text: async () => '' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const resOk = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          order_type: 'b2b',
          b2b_protocol: 'B2B-TEST-001',
          b2b_access_code: 'TIW-OK1234',
          coupon_code: 'CHICO10',
          lgpd_accepted: true,
          customer: {
            name: 'Teste',
            store_name: 'Skateshop Teste',
            cnpj: '49040721000114',
            cep: '18090602',
            street: 'Rua X',
            number: '10',
            neighborhood: 'Centro',
            city: 'Sorocaba',
            uf: 'SP',
            phone: '15999999999',
            email: 't@t.com',
          },
          items: [
            { sku: 'maconheiro_pf_preto_g', qty: 6, unit_price: 0.01 },
            { sku: 'justdoobit_casca_preto_m', qty: 4, unit_price: 0.01 },
            { sku: 'tricomas_espacoso_preto_g1', qty: 2, unit_price: 0.01 },
          ],
        },
      },
      resOk
    );

    assert.equal(resOk.statusCode, 201);
    assert.equal(resOk.body.success, true);
    assert.equal(resOk.body.order_type, 'b2b');
    assert.equal(resOk.body.total_qty, 12);
    assert.equal(resOk.body.boxes, 1);
    assert.equal(resOk.body.subtotal, 948);
    assert.equal(resOk.body.discount_amount, 0);
    assert.ok(String(resOk.body.order_id).startsWith('TIW-B2B-'));
    assert.equal(orderPosts.length, 2);
  } finally {
    global.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
});

test('atacado-loja.html, admin.html e vercel.json possuem estrutura B2B, noindex e edicao de endereco', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'atacado-loja.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  const vercelCfg = fs.readFileSync(path.join(root, 'vercel.json'), 'utf8');

  assert.ok(html.includes('id="b2b-gate-view"'));
  assert.ok(html.includes('id="b2b-store-view"'));
  assert.ok(html.includes('id="b2b-moq-bar"'));
  assert.ok(html.includes('id="b2b-cart-drawer"'));
  assert.ok(html.includes('id="chk-street"'));
  assert.ok(html.includes('id="chk-number"'));
  assert.equal(html.includes('id="chk-addr"'), false);
  assert.ok(adminHtml.includes('id="od-edit-addr-form"'));
  assert.ok(adminHtml.includes('saveOrderAddress'));
  assert.ok(vercelCfg.includes('atacado-loja'));
});

test('POST /api/orders bloqueia endereco sem rua/numero (inclusive CEP unico de distrito) e aceita estruturado', async () => {
  const prevFetch = global.fetch;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;

  try {
    // 1. Distrito unico (caso TIW-1G6Q-O9TY: "Monte Verde - Camanducaia/MG") -> 400
    const resDistrict = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Roberto', cep: '37653000', address: 'Monte Verde - Camanducaia/MG' },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 1 }],
        },
      },
      resDistrict
    );
    assert.equal(resDistrict.statusCode, 400);
    assert.ok(String(resDistrict.body.error || '').toLowerCase().includes('rua'));

    // 2. Placeholder "Rua das Flores, Nº  - Centro - Sorocaba/SP" -> 400
    const resEmptyNum = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Roberto', cep: '18090602', address: 'Rua das Flores, Nº  - Centro - Sorocaba/SP' },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 1 }],
        },
      },
      resEmptyNum
    );
    assert.equal(resEmptyNum.statusCode, 400);

    // 3. Estruturado sem numero -> 400
    const resMissingNum = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: { name: 'Roberto', cep: '37653000', street: 'Av. Monte Verde', number: '', neighborhood: 'Monte Verde', city: 'Camanducaia', uf: 'MG' },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 1 }],
        },
      },
      resMissingNum
    );
    assert.equal(resMissingNum.statusCode, 400);

    // 4. Estruturado completo -> 201 com persistencia dos campos
    let savedOrder = null;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.includes('viacep.com.br')) {
        return { ok: true, status: 200, json: async () => ({ cep: '37653000', localidade: 'Camanducaia', uf: 'MG', bairro: 'Monte Verde', logradouro: '' }) };
      }
      if (u.includes('api.checkout.infinitepay.io')) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (u.includes('/rest/v1/tiw_inventory')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([{ key: 'maconheiro_pf_preto_g', kind: 'finished', qty: 2 }]),
        };
      }
      if (u.includes('/rest/v1/tiw_orders') && String(opts.method || '').toUpperCase() === 'POST') {
        savedOrder = JSON.parse(opts.body);
        return { ok: true, status: 201, text: async () => '' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const resOk = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          customer: {
            name: 'Roberto Trindade',
            cpf: '12345678900',
            email: 'r@exemplo.com',
            phone: '11999999999',
            cep: '37653000',
            street: 'Av. Monte Verde',
            number: '450',
            complement: 'Casa 2',
            neighborhood: 'Monte Verde',
            city: 'Camanducaia',
            uf: 'MG',
          },
          items: [{ sku: 'maconheiro_pf_preto_g', qty: 1 }],
        },
      },
      resOk
    );
    assert.equal(resOk.statusCode, 201);
    assert.equal(savedOrder.customer.street, 'Av. Monte Verde');
    assert.equal(savedOrder.customer.number, '450');
    assert.equal(savedOrder.customer.complement, 'Casa 2');
    assert.equal(savedOrder.customer.neighborhood, 'Monte Verde');
    assert.equal(savedOrder.customer.city, 'Camanducaia');
    assert.equal(savedOrder.customer.uf, 'MG');
    assert.equal(savedOrder.customer.address, 'Av. Monte Verde, 450 (Casa 2) - Monte Verde - Camanducaia/MG');
  } finally {
    global.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
});

test('PATCH /api/orders permite admin atualizar customer_address preservando dados do pedido', async () => {
  const prevFetch = global.fetch;
  let patchedPayload = null;

  try {
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();
      if (u.includes('/auth/v1/user')) {
        return { ok: true, status: 200, json: async () => ({ id: 'u1', email: 'edubovoline@gmail.com' }) };
      }
      if (u.includes('/rest/v1/tiw_staff_roles')) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ role: 'admin', active: true }]) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'GET') {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([
            {
              order_id: 'TIW-1G6Q-O9TY',
              customer: {
                name: 'Roberto Trindade',
                cpf: '36792428833',
                cep: '37653000',
                address: 'Monte Verde - Camanducaia/MG',
                shipping: { company: 'JeT', price: 24.31 },
              },
            },
          ]),
        };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'PATCH') {
        patchedPayload = JSON.parse(opts.body);
        return { ok: true, status: 200, text: async () => JSON.stringify([{ order_id: 'TIW-1G6Q-O9TY', ...patchedPayload }]) };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const resPatch = createMockRes();
    await ordersHandler(
      {
        method: 'PATCH',
        headers: { origin: 'https://tiwshirts.space', authorization: 'Bearer tok_admin' },
        query: {},
        body: {
          order_id: 'TIW-1G6Q-O9TY',
          customer_address: {
            cep: '37653-000',
            street: 'Av. Monte Verde',
            number: '1200',
            complement: 'Loja A',
            neighborhood: 'Monte Verde',
            city: 'Camanducaia',
            uf: 'MG',
          },
        },
      },
      resPatch
    );

    assert.equal(resPatch.statusCode, 200);
    assert.equal(resPatch.body.success, true);
    assert.equal(patchedPayload.customer.name, 'Roberto Trindade');
    assert.equal(patchedPayload.customer.cpf, '36792428833');
    assert.equal(patchedPayload.customer.shipping.price, 24.31);
    assert.equal(patchedPayload.customer.street, 'Av. Monte Verde');
    assert.equal(patchedPayload.customer.number, '1200');
    assert.equal(patchedPayload.customer.address, 'Av. Monte Verde, 1200 (Loja A) - Monte Verde - Camanducaia/MG');
  } finally {
    global.fetch = prevFetch;
  }
});
