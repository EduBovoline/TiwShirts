const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ordersHandler = require('../api/orders');
const { DEFAULT_TEMPLATES, dispatchCommEvent } = require('../api/_comms');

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

test('resolveItemDetails e formatItemsSummary reconstroem cor, modelagem e tamanho para pedido legado', () => {
  const legacyItem = {
    sku: 'legaliza_pf_preto_g',
    name: 'Legaliza Pra Pobre Também',
    fit: 'Linha Clássica 30.1',
    size: 'G',
    qty: 2,
    availability_status: 'PRE_COMPRA',
    lead: '7 a 10 dias úteis',
  };

  const details = ordersHandler.resolveItemDetails(legacyItem);
  assert.equal(details.color, 'preto');
  assert.equal(details.color_name, 'Preta');
  assert.equal(details.color_display, 'Preta');
  assert.equal(details.fit, 'Linha Clássica 30.1');
  assert.equal(details.size, 'G');
  assert.equal(details.qty, 2);

  const summary = ordersHandler.formatItemsSummary([legacyItem], { includeSku: true });
  assert.match(summary, /• 2x Legaliza Pra Pobre Também/);
  assert.match(summary, /Linha Clássica 30\.1/);
  assert.match(summary, /Cor: Preta/);
  assert.match(summary, /Tam: G/);
  assert.match(summary, /Pré-Compra \(7 a 10 dias úteis\)/);
  assert.match(summary, /\[legaliza_pf_preto_g\]/);
});

test('POST /api/orders grava color, color_name e variant_label e envia detalhes nos alertas de criacao e pagamento', async () => {
  const prevFetch = global.fetch;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevWebhookSecret = process.env.INFINITEPAY_WEBHOOK_SECRET;
  const ordersDb = new Map();
  const commLogs = [];
  const telegramPayloads = [];

  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_clarity_test';
    process.env.INFINITEPAY_WEBHOOK_SECRET = 'wh_clarity_secret_123';

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();

      if (u.includes('/rest/v1/tiw_inventory')) {
        return { ok: true, status: 200, text: async () => '[]' };
      }

      if (u.includes('/rest/v1/tiw_comm_settings')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify([
              {
                id: 1,
                auto_notify_orders: true,
                telegram_bot_token: '12345:TEST_TOKEN',
                telegram_chat_id: '99999',
              },
            ]),
        };
      }

      if (u.includes('/rest/v1/tiw_comm_logs') && method === 'POST') {
        commLogs.push(JSON.parse(opts.body));
        return { ok: true, status: 201, text: async () => '' };
      }

      if (u.includes('api.telegram.org')) {
        telegramPayloads.push(JSON.parse(opts.body));
        return { ok: true, status: 200, text: async () => '{"ok":true}' };
      }

      if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
        const record = JSON.parse(opts.body);
        ordersDb.set(record.order_id, record);
        return { ok: true, status: 201, text: async () => '' };
      }

      if (u.includes('/rest/v1/tiw_orders') && method === 'PATCH') {
        const match = u.match(/order_id=eq\.([^&]+)/);
        const orderId = match ? decodeURIComponent(match[1]) : '';
        const existing = ordersDb.get(orderId);
        if (!existing || existing.status !== 'aguardando_pagamento') {
          return { ok: true, status: 200, text: async () => '[]' };
        }
        const patch = JSON.parse(opts.body);
        const updated = { ...existing, ...patch };
        ordersDb.set(orderId, updated);
        return { ok: true, status: 200, text: async () => JSON.stringify([updated]) };
      }

      if (u.includes('/rest/v1/rpc/decrement_tiw_inventory')) {
        return { ok: true, status: 200, text: async () => '{}' };
      }

      if (u.includes('melhorenvio.com.br') || u.includes('viacep.com.br')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            u.includes('viacep')
              ? JSON.stringify({ localidade: 'Recife', uf: 'PE' })
              : JSON.stringify([{ id: 33, name: 'Standard', price: '21.38', delivery_time: 7, company: { name: 'JeT' } }]),
        };
      }

      if (u.includes('api.checkout.infinitepay.io')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ url: 'https://checkout.infinitepay.io/test/link' }),
        };
      }

      return { ok: true, status: 200, text: async () => '[]' };
    };

    const createRes = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: {},
        query: {},
        body: {
          lgpd_accepted: true,
          payment_method: 'infinitepay',
          shipping: { service_id: 33 },
          customer: {
            name: 'André Teste',
            email: 'andre@teste.com',
            phone: '81999990000',
            cpf: '12345678901',
            cep: '52051340',
            street: 'Rua Bento Loyola',
            number: '70',
            neighborhood: 'Casa Amarela',
            city: 'Recife',
            uf: 'PE',
          },
          items: [
            { sku: 'legaliza_pf_preto_g', qty: 1, name: 'Legaliza Pra Pobre Também', size: 'G' },
            { sku: 'legaliza_pf_verde-militar_m', qty: 1, name: 'Legaliza Pra Pobre Também', size: 'M' },
            { sku: 'tricomas_espacoso_offwhite_g3', qty: 1, name: 'Eu Amo Tricomas', size: 'G3' },
          ],
        },
      },
      createRes
    );

    assert.equal(createRes.statusCode, 201);
    const saved = ordersDb.get(createRes.body.order_id);
    assert.ok(saved, 'Pedido deveria estar gravado no Supabase mockado');
    assert.equal(saved.items.length, 3);

    assert.equal(saved.items[0].color, 'preto');
    assert.equal(saved.items[0].color_name, 'Preta');
    assert.equal(saved.items[1].color, 'verde-militar');
    assert.equal(saved.items[1].color_name, 'Verde');
    assert.equal(saved.items[2].color, 'offwhite');
    assert.equal(saved.items[2].color_name, 'Off-White');
    assert.equal(saved.items[2].variant_label, 'OG Kush');

    const createdTg = telegramPayloads.find((p) => String(p.text).includes('NOVO PEDIDO'));
    assert.ok(createdTg, 'Alerta Telegram de order.created deveria existir');
    assert.match(createdTg.text, /Legaliza Pra Pobre Também/);
    assert.match(createdTg.text, /Cor: Preta/);
    assert.match(createdTg.text, /Cor: Verde/);
    assert.match(createdTg.text, /OG Kush \(Off-White\)/);
    assert.match(createdTg.text, /Tam: G3/);
    assert.match(createdTg.text, /legaliza_pf_preto_g/);
    assert.match(createdTg.text, /Recife\/PE/);

    const createdWaLog = commLogs.find((l) => l.event_type === 'order.created' && l.channel === 'whatsapp_fila');
    assert.ok(createdWaLog, 'Log WhatsApp de order.created deveria existir');
    assert.match(createdWaLog.message_preview, /Peças:/);
    assert.match(createdWaLog.message_preview, /Cor: Preta/);

    const webhookRes = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'x-webhook-secret': 'wh_clarity_secret_123' },
        query: { webhook: 'infinitepay' },
        body: { order_nsu: saved.order_id, paid: true, status: 'paid' },
      },
      webhookRes
    );

    assert.equal(webhookRes.statusCode, 200);
    assert.equal(webhookRes.body.updated, true);

    const paidTg = telegramPayloads.find((p) => String(p.text).includes('PAGAMENTO CONFIRMADO'));
    assert.ok(paidTg, 'Alerta Telegram de order.paid deveria existir');
    assert.match(paidTg.text, /Legaliza Pra Pobre Também/);
    assert.match(paidTg.text, /Cor: Preta/);
    assert.match(paidTg.text, /OG Kush \(Off-White\)/);
    assert.match(paidTg.text, /legaliza_pf_verde-militar_m/);
    assert.match(paidTg.text, /CEP 52051340/);

    const paidWaLog = commLogs.find((l) => l.event_type === 'order.paid' && l.channel === 'whatsapp_fila');
    assert.ok(paidWaLog, 'Log WhatsApp de order.paid deveria existir');
    assert.match(paidWaLog.message_preview, /Peças:/);
    assert.match(paidWaLog.message_preview, /Tam: G3/);
  } finally {
    global.fetch = prevFetch;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
    if (prevWebhookSecret === undefined) delete process.env.INFINITEPAY_WEBHOOK_SECRET;
    else process.env.INFINITEPAY_WEBHOOK_SECRET = prevWebhookSecret;
  }
});

test('dispatchCommEvent rende DEFAULT_TEMPLATES com bloco de pecas quando items_summary e informado', async () => {
  const prevFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/tiw_comm_settings')) {
        return { ok: true, status: 200, text: async () => JSON.stringify([{ id: 1, auto_notify_orders: true }]) };
      }
      return { ok: true, status: 201, text: async () => '' };
    };

    assert.match(DEFAULT_TEMPLATES['order.created'], /\{\{items_block\}\}/);
    assert.match(DEFAULT_TEMPLATES['order.paid'], /\{\{items_block\}\}/);

    const outWithItems = await dispatchCommEvent('order.paid', {
      recipientPhone: '81999990000',
      vars: {
        name: 'André',
        order_id: 'TIW-E810-28A1',
        total: 'R$ 271,58',
        items_summary: '• 2x Legaliza Pra Pobre Também | Linha Clássica 30.1 | Cor: Preta | Tam: G',
      },
    });
    assert.match(outWithItems.message, /Peças:\n• 2x Legaliza Pra Pobre Também/);

    const outWithoutItems = await dispatchCommEvent('order.paid', {
      recipientPhone: '81999990000',
      vars: {
        name: 'André',
        order_id: 'TIW-E810-28A1',
        total: 'R$ 271,58',
      },
    });
    assert.doesNotMatch(outWithoutItems.message, /Peças:/);
    assert.doesNotMatch(outWithoutItems.message, /\{\{/);
  } finally {
    global.fetch = prevFetch;
  }
});

test('admin.html exibe cor, tamanho, SKU, ficha de producao, coluna Pecas no CSV e tem JS valido', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');

  assert.match(html, /function parseOrderItem\(/);
  assert.match(html, /function formatOrderItemPlain\(/);
  assert.match(html, /function buildOrderProductionSheet\(/);
  assert.match(html, /function copyOrderProductionSheet\(/);
  assert.match(html, /Copiar Ficha de Produção/);
  assert.match(html, /SKU:\s*\$\{esc\(d\.sku/);
  assert.match(html, /Cor:\s*\$\{esc\(d\.colorDisplay\)\}/);
  assert.match(html, /Tam:\s*\$\{esc\(d\.size\)\}/);
  assert.match(html, /'Pecas',\s*'Frete'/);

  const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length > 0, 'admin.html deveria conter script inline');
  scriptMatches.forEach((m, idx) => {
    const code = m[1].trim();
    if (!code) return;
    new vm.Script(code, { filename: `admin.html#script-${idx}` });
  });
});
