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
} = require('../api/_supabase');
const { quoteShippingOptions, buildConsolidatedVolume } = require('../api/shipping');
const ordersHandler = require('../api/orders');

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
