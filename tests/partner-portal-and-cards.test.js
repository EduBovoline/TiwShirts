const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

test('parceiros.html: abertura clara, cadastro enxuto, revisao honesta, acessibilidade e extrato completo', () => {
  const html = fs.readFileSync(path.join(ROOT, 'parceiros.html'), 'utf8');
  const politicas = fs.readFileSync(path.join(ROOT, 'politicas.html'), 'utf8');

  // Dois proximos passos na abertura e regras explicadas
  for (const needle of [
    'Criar meu cupom',
    'Entrar no painel',
    '10% OFF',
    '10% de comissão',
    'R$ 12,51',
    'R$ 16,11',
    '/politicas#afiliados',
    '/politicas#lgpd',
    'revisão manual',
    'Usado para avisar quando seu cupom passar pela revisão',
    'id="primary-copy-link-btn"',
    'id="quick-kit-btn"',
    'id="payout-progress-box"',
    'role="tablist"',
    'role="tab"',
    'aria-live="polite"',
    'role="alert"',
    ':focus-visible',
    'senha anterior foi mantida',
    'signupData.identities.length === 0',
    'VOCÊ ESTÁ VENDO A PRÉVIA DE UM AFILIADO',
    '/auth/v1/otp?redirect_to=',
    '/auth/v1/recover?redirect_to=',
  ]) {
    assert.ok(html.includes(needle), `parceiros.html deve conter "${needle}"`);
  }

  assert.ok(politicas.includes('id="afiliados"'), 'politicas.html deve ter ancora #afiliados');

  // Cadastro enxuto: sem ap-pix e sem ap-doc na primeira tela; apenas no saque (#po-pix, #po-doc)
  assert.equal(html.includes('id="ap-pix"'), false, 'ap-pix deve sair do cadastro inicial');
  assert.equal(html.includes('id="ap-doc"'), false, 'ap-doc deve sair do cadastro inicial');
  assert.ok(html.includes('id="po-pix"') && html.includes('id="po-doc"'));

  // Diferencia codigo disponivel de ativo e exibe 5 estados do extrato
  assert.ok(html.includes('disponível para pedir'));
  for (const stateTxt of [
    'pedido pendente',
    'aguardando pagamento',
    'a liberar (entrega + 7d)',
    'liberada p/ saque',
    'cancelada',
    'paga no Pix',
  ]) {
    assert.ok(html.includes(stateTxt), `Extrato deve contemplar estado "${stateTxt}"`);
  }

  // Copia limpa sem 10+10, serigrafia/DTF ou promessa indevida
  assert.equal(/\b(dtf|serigrafia|silk|10\+10|10-10|lacrada)\b/i.test(html), false);
});

test('materiais-parceiros.html e kit.json: 3 passos, amostra vs confirmado, QR offline, copias revisadas e sem termos proibidos', () => {
  const html = fs.readFileSync(path.join(ROOT, 'materiais-parceiros.html'), 'utf8');
  const kitRaw = fs.readFileSync(path.join(ROOT, 'assets', 'parceiros-kit', 'kit.json'), 'utf8');

  for (const needle of [
    'id="passo-1"',
    'id="passo-2"',
    'id="passo-3"',
    'Loja completa (todas as estampas)',
    'id="coupon-verify-status"',
    'Modo amostra:',
    'não exportamos arte com SEUCUPOM',
    'id="reset-photo-sync-btn"',
    'id="gen-include-qr"',
    'id="gen-style"',
    'Sedgwick Ave Display',
    'Anton',
    'TEM DESCONTO',
    'this.value === \'feed\'',
    'Versão curta (c/ aviso de comissão)',
    'id="live-stock-pill"',
    'id="gen-error"',
    'id="retry-render-btn"',
  ]) {
    assert.ok(html.includes(needle), `materiais-parceiros.html deve conter "${needle}"`);
  }

  assert.equal(
    html.includes('COLE A FIGURINHA DE LINK AQUI'),
    false,
    'Card não deve conter espaço tracejado para colar figurinha'
  );

  assert.equal(/\b(dtf|serigrafia|silk|sublima[cç][aã]o|alta defini[cç][aã]o|lacrada|pronta entrega fixa)\b/i.test(html), false);
  assert.equal(/\b(dtf|serigrafia|silk|alta defini[cç][aã]o|lacrada)\b/i.test(kitRaw), false);

  // Testa gerador offline TiwQR embutido em materiais-parceiros.html
  const m = html.match(/var TiwQR = \(function \(\) \{[\s\S]*?return \{ buildMatrix: buildMatrix, drawToCanvas: drawToCanvas \};\s*\}\)\(\);/);
  assert.ok(m, 'TiwQR inline deve existir');
  const ctx = { TextEncoder };
  vm.createContext(ctx);
  vm.runInContext(m[0], ctx);

  const mat = ctx.TiwQR.buildMatrix('https://tiwshirts.space/camiseta/eu-amo-tricomas?cor=offwhite&cupom=TIW10');
  assert.ok(Array.isArray(mat) && mat.length >= 29 && mat.length === mat[0].length, 'Matriz QR deve ser quadrada');
  // Verifica finder pattern 7x7 no canto superior esquerdo
  for (let i = 0; i < 7; i++) {
    assert.equal(mat[0][i], true);
    assert.equal(mat[6][i], true);
    assert.equal(mat[i][0], true);
    assert.equal(mat[i][6], true);
  }
  assert.equal(mat[3][3], true);
  assert.equal(mat[1][1], false);
});

test('POST /api/partner-requests request_payout registra partner_doc opcional sem quebrar compatibilidade', async () => {
  const partnerApi = require('../api/partner-requests');
  const origFetch = global.fetch;
  const daysAgo = (d) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();
  let insertedBody = null;

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.endsWith('/auth/v1/user')) {
      return { ok: true, json: async () => ({ id: 'u1', email: 'parceiro@test.local', email_confirmed_at: '2026-11-01T00:00:00Z' }) };
    }
    if (u.includes('/rest/v1/tiw_user_roles')) {
      return { ok: true, text: async () => '[]' };
    }
    if (u.includes('/rest/v1/rpc/get_my_partner_dashboard')) {
      return { ok: true, text: async () => JSON.stringify([{ code: 'TIW10', commission_pending: 60.0 }]) };
    }
    if (u.includes('/rest/v1/rpc/get_my_partner_orders')) {
      return {
        ok: true,
        text: async () => JSON.stringify([
          { order_id: 'ORD-A', coupon_code: 'TIW10', status: 'entregue', commission_amount: 60.0, commission_status: 'pendente', delivered_at: daysAgo(10) },
        ]),
      };
    }
    if (u.includes('/rest/v1/tiw_payout_requests') && (opts.method || 'GET').toUpperCase() === 'GET') {
      return { ok: true, text: async () => '[]' };
    }
    if (u.includes('/rest/v1/tiw_payout_requests') && (opts.method || 'GET').toUpperCase() === 'POST') {
      insertedBody = JSON.parse(opts.body);
      return { ok: true, text: async () => JSON.stringify([{ id: 101, ...insertedBody }]) };
    }
    return { ok: true, text: async () => '[]' };
  };

  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = 'https://mock.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'mock-anon';

  try {
    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(d) { this.body = d; return this; },
      end() { return this; },
    };
    await partnerApi(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space', authorization: 'Bearer tok-xyz' },
        query: {},
        body: { action: 'request_payout', coupon_code: 'TIW10', pix_key: 'pix@parceiro', partner_doc: '123.456.789-00' },
      },
      res
    );
    assert.equal(res.statusCode, 201);
    assert.equal(insertedBody.amount, 60);
    assert.equal(insertedBody.receipt_note, 'Doc fiscal: 123.456.789-00');
  } finally {
    global.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = prevKey;
  }
});
