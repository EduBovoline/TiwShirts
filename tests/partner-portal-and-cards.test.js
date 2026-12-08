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

test('materiais-parceiros.html e kit.json: cupom travado sem fallback TIW10, UX direta e sem termos proibidos', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'materiais-parceiros.html'), 'utf8');
  const kitRaw = fs.readFileSync(path.join(ROOT, 'assets', 'parceiros-kit', 'kit.json'), 'utf8');

  for (const needle of [
    'Seu material de divulgação',
    'Escolha a estampa, baixe o kit e compartilhe. Seu cupom já vai em tudo.',
    'id="partner-greeting"',
    'id="coupon-lock-pill"',
    'id="coupon-verify-status"',
    'id="coupon-blocked-panel"',
    'id="workspace-ready"',
    'id="print-grid"',
    'id="color-pills"',
    '<details class="customize-box" id="customize-details">',
    '<summary>Personalizar</summary>',
    'id="download-kit-btn"',
    'Baixar kit de divulgação',
    'QR Code para WhatsApp, balcão ou feed.',
    'Loja completa (todas as estampas)',
    'id="reset-photo-sync-btn"',
    'id="gen-include-qr"',
    'id="gen-style"',
    'Sedgwick Ave Display',
    'Anton',
    'TEM DESCONTO',
    'this.value === \'feed\'',
    'Versão curta (c/ aviso de comissão)',
    'id="gen-error"',
    'id="retry-render-btn"',
  ]) {
    assert.ok(html.includes(needle), `materiais-parceiros.html deve conter "${needle}"`);
  }

  for (const forbidden of [
    'TIW10',
    'AMOSTRA10',
    'SEUCUPOM',
    'id="kit-code"',
    'Confirmar na loja',
    'Estoque ao vivo',
    'live-stock-pill',
    'Modo amostra',
    'COLE A FIGURINHA DE LINK AQUI',
    'paciente',
  ]) {
    assert.equal(html.includes(forbidden), false, `materiais-parceiros.html não deve conter "${forbidden}"`);
  }

  assert.equal(/\b(dtf|serigrafia|silk|sublima[cç][aã]o|alta defini[cç][aã]o|lacrada|pronta entrega fixa)\b/i.test(html), false);
  assert.equal(/\b(dtf|serigrafia|silk|alta defini[cç][aã]o|lacrada)\b/i.test(kitRaw), false);

  // Testa gerador offline TiwQR embutido em materiais-parceiros.html
  const m = html.match(/var TiwQR = \(function \(\) \{[\s\S]*?return \{ buildMatrix: buildMatrix, drawToCanvas: drawToCanvas \};\s*\}\)\(\);/);
  assert.ok(m, 'TiwQR inline deve existir');
  const qrCtx = { TextEncoder };
  vm.createContext(qrCtx);
  vm.runInContext(m[0], qrCtx);

  const mat = qrCtx.TiwQR.buildMatrix('https://tiwshirts.space/camiseta/eu-amo-tricomas?cor=offwhite&cupom=RELAXANATASHA');
  assert.ok(Array.isArray(mat) && mat.length >= 29 && mat.length === mat[0].length, 'Matriz QR deve ser quadrada');
  for (let i = 0; i < 7; i++) {
    assert.equal(mat[0][i], true);
    assert.equal(mat[6][i], true);
    assert.equal(mat[i][0], true);
    assert.equal(mat[i][6], true);
  }
  assert.equal(mat[3][3], true);
  assert.equal(mat[1][1], false);

  // Runner VM do script principal de materiais-parceiros.html
  const appScriptMatch = html.match(/<script>\s*\(\s*function\s*\(\)\s*\{[\s\S]*\}\)\(\);\s*<\/script>\s*<\/body>/);
  const fullScriptMatch = html.match(/<script>\s*\/\*\s*=+[\s\S]*<\/script>\s*<\/body>/);
  assert.ok(fullScriptMatch, 'Script principal de materiais-parceiros.html encontrado');
  const fullJs = fullScriptMatch[0].replace(/^<script>|<\/script>\s*<\/body>$/g, '');

  const runMateriaisVm = async ({ search = '', partnerSession = null, couponsMap = {}, partnerScopePayload = null }) => {
    const els = new Map();
    const mkEl = (id) => {
      if (els.has(id)) return els.get(id);
      const attrs = new Map();
      const el = {
        id,
        value: id === 'gen-format' ? 'story' : id === 'gen-style' ? 'street' : id === 'gen-photo' ? '/assets/pote-shoot-vert-1.webp' : '',
        checked: false,
        disabled: false,
        innerHTML: '',
        textContent: '',
        className: '',
        style: { display: 'none' },
        options: [
          { value: '/assets/pote-shoot-vert-1.webp' },
          { value: '/assets/tricomas-ogkush-1.jpeg' },
        ],
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) || null; },
        addEventListener() {},
        getContext() {
          return {
            fillStyle: '',
            font: '',
            textAlign: '',
            textBaseline: '',
            shadowColor: '',
            shadowBlur: 0,
            shadowOffsetY: 0,
            fillRect() {},
            fillText() {},
            save() {},
            restore() {},
            drawImage() {},
            measureText(t) { return { width: String(t || '').length * 8 }; },
            createLinearGradient() { return { addColorStop() {} }; },
          };
        },
      };
      els.set(id, el);
      return el;
    };
    for (const knownId of [
      'page-main', 'partner-header-bar', 'partner-greeting', 'coupon-lock-pill', 'coupon-verify-status',
      'coupon-blocked-panel', 'blocked-title', 'blocked-reason', 'workspace-ready', 'print-grid',
      'color-pills', 'kit-dest-product', 'kit-dest-color', 'kit-color-wrap', 'gen-format', 'gen-style',
      'gen-photo', 'reset-photo-sync-btn', 'gen-headline', 'reset-headline-btn', 'gen-include-qr',
      'download-kit-btn', 'download-card-btn', 'retry-render-btn', 'canvas-dim-label', 'card-canvas',
      'gen-error', 'kit-files-note', 'kit-files-status', 'kit-file-links', 'kit-url', 'copy-url-btn',
      'qr-only-canvas', 'download-qr-btn', 'copy-grid', 'filter-row', 'assets-grid', 'toast',
    ]) {
      mkEl(knownId);
    }

    const storageMap = new Map();
    if (partnerSession) storageMap.set('tiw_partner_session', JSON.stringify(partnerSession));

    const ctx = {
      TextEncoder,
      URLSearchParams,
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
      Blob: function Blob(parts, opts) { this.parts = parts; this.opts = opts; this.size = 5000; },
      Image: function Image() { setTimeout(() => { if (this.onerror) this.onerror(); }, 0); },
      window: { location: { search, origin: 'https://tiwshirts.space' } },
      document: {
        getElementById: mkEl,
        querySelectorAll: () => [],
        createElement: (tag) => mkEl('dyn_' + tag),
        body: { appendChild() {}, removeChild() {} },
        fonts: { load: async () => [], ready: Promise.resolve() },
      },
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
      },
      navigator: { clipboard: { writeText: async () => {} } },
      fetch: async (u) => {
        const s = String(u);
        if (s.includes('/api/partner-requests?scope=partner')) {
          return {
            ok: Boolean(partnerScopePayload && partnerScopePayload.success),
            json: async () => partnerScopePayload || { success: false },
          };
        }
        if (s.includes('/api/coupons?code=')) {
          const code = decodeURIComponent(s.split('code=')[1]).toUpperCase();
          const c = couponsMap[code];
          return {
            ok: true,
            json: async () => (c ? { success: true, valid: true, coupon: c } : { success: true, valid: false, message: 'Cupom não encontrado ou pausado.' }),
          };
        }
        if (s.includes('/assets/parceiros-kit/kit.json')) {
          return { ok: true, json: async () => JSON.parse(kitRaw) };
        }
        return { ok: false, json: async () => null };
      },
      setTimeout,
      clearTimeout,
      console,
    };
    ctx.window.document = ctx.document;
    ctx.window.localStorage = ctx.localStorage;
    ctx.window.fetch = ctx.fetch;
    vm.createContext(ctx);
    vm.runInContext(fullJs, ctx);
    await new Promise((r) => setTimeout(r, 40));
    return { els, ctx };
  };

  // Critério 1: ?cupom=RELAXANATASHA&origem=painel resolve RELAXANATASHA, nunca TIW10
  const okRun = await runMateriaisVm({
    search: '?cupom=RELAXANATASHA&origem=painel',
    couponsMap: { RELAXANATASHA: { code: 'RELAXANATASHA', partner_name: 'Natasha', discount_pct: 10, commission_pct: 10 } },
  });
  assert.equal(okRun.els.get('workspace-ready').style.display, 'block');
  assert.equal(okRun.els.get('coupon-blocked-panel').style.display, 'none');
  assert.equal(okRun.els.get('page-main').getAttribute('data-origem'), 'painel');
  assert.equal(okRun.els.get('coupon-lock-pill').textContent, 'CUPOM TRAVADO: RELAXANATASHA');
  assert.ok(okRun.els.get('partner-greeting').textContent.includes('Olá, Natasha. Seu cupom RELAXANATASHA'));
  assert.ok(okRun.els.get('coupon-verify-status').textContent.includes('Seu cupom RELAXANATASHA está ativo'));
  assert.equal(okRun.els.get('kit-url').textContent, 'https://tiwshirts.space/?cupom=RELAXANATASHA');

  // Critério 2: sem parâmetro e sem sessão -> bloqueado e sem cupom genérico
  const emptyRun = await runMateriaisVm({ search: '' });
  assert.equal(emptyRun.els.get('workspace-ready').style.display, 'none');
  assert.equal(emptyRun.els.get('coupon-blocked-panel').style.display, 'block');
  assert.equal(emptyRun.els.get('kit-url').textContent, '');

  // Critério 3: cupom inválido -> bloqueado e explica motivo
  const badRun = await runMateriaisVm({ search: '?cupom=INVALIDO999', couponsMap: {} });
  assert.equal(badRun.els.get('workspace-ready').style.display, 'none');
  assert.equal(badRun.els.get('coupon-blocked-panel').style.display, 'block');
  assert.ok(badRun.els.get('blocked-title').textContent.includes('INVALIDO999'));

  // Critério 4: sessão de parceiro logada prevalece como fonte (a)
  const sessRun = await runMateriaisVm({
    search: '?cupom=OUTRO10',
    partnerSession: { access_token: 'tok-natasha' },
    partnerScopePayload: { success: true, is_staff: false, coupons: [{ code: 'RELAXANATASHA', partner_name: 'Natasha', active: true }] },
    couponsMap: { RELAXANATASHA: { code: 'RELAXANATASHA', partner_name: 'Natasha', discount_pct: 10, commission_pct: 10 } },
  });
  assert.equal(sessRun.els.get('workspace-ready').style.display, 'block');
  assert.equal(sessRun.els.get('coupon-lock-pill').textContent, 'CUPOM TRAVADO: RELAXANATASHA');

  // Critério 5: admin logado sem ?cupom= usa o próprio cupom afiliado, nunca welcome_35
  const adminNoParamRun = await runMateriaisVm({
    search: '',
    partnerSession: { access_token: 'tok-edu' },
    partnerScopePayload: {
      success: true,
      is_staff: true,
      coupons: [
        { code: 'EXP35-ADMIN', partner_name: 'Eduardo · TiwDoo', active: true, coupon_kind: 'welcome_35', commission_pct: 0 },
        { code: 'ADMIN10', partner_name: 'Eduardo · TiwDoo', active: true, coupon_kind: 'affiliate', commission_pct: 10 },
      ],
    },
    couponsMap: { ADMIN10: { code: 'ADMIN10', partner_name: 'Eduardo · TiwDoo', discount_pct: 10, commission_pct: 10, coupon_kind: 'affiliate' } },
  });
  assert.equal(adminNoParamRun.els.get('workspace-ready').style.display, 'block');
  assert.equal(adminNoParamRun.els.get('coupon-lock-pill').textContent, 'CUPOM TRAVADO: ADMIN10');

  // Critério 6: admin logado com ?cupom=RELAXANATASHA na URL respeita o parâmetro explícito
  const adminOverrideRun = await runMateriaisVm({
    search: '?cupom=RELAXANATASHA&origem=painel',
    partnerSession: { access_token: 'tok-edu' },
    partnerScopePayload: {
      success: true,
      is_staff: true,
      coupons: [{ code: 'ADMIN10', partner_name: 'Eduardo · TiwDoo', active: true, coupon_kind: 'affiliate', commission_pct: 10 }],
    },
    couponsMap: { RELAXANATASHA: { code: 'RELAXANATASHA', partner_name: 'Natasha', discount_pct: 10, commission_pct: 10, coupon_kind: 'affiliate' } },
  });
  assert.equal(adminOverrideRun.els.get('workspace-ready').style.display, 'block');
  assert.equal(adminOverrideRun.els.get('coupon-lock-pill').textContent, 'CUPOM TRAVADO: RELAXANATASHA');

  // Critério 7: cupom welcome_35 é bloqueado na Central de Cards
  const welcomeBlockedRun = await runMateriaisVm({
    search: '?cupom=EXP35-PARCEIRO',
    couponsMap: { 'EXP35-PARCEIRO': { code: 'EXP35-PARCEIRO', partner_name: 'Eduardo · TiwDoo', discount_pct: 35, commission_pct: 0, coupon_kind: 'welcome_35' } },
  });
  assert.equal(welcomeBlockedRun.els.get('workspace-ready').style.display, 'none');
  assert.equal(welcomeBlockedRun.els.get('coupon-blocked-panel').style.display, 'block');
  assert.ok(welcomeBlockedRun.els.get('blocked-title').textContent.includes('uso pessoal'));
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

test('qualificacao de parceiros, template de boas-vindas 35% e estruturas de UI parceiros/admin', async () => {
  const { qualifyPartnerApplication } = require('../api/_partner_qualifier');
  const { formatWelcomeCommBlock } = require('../api/_welcome_coupon');
  const { DEFAULT_TEMPLATES, renderTemplate } = require('../api/_comms');

  const high = await qualifyPartnerApplication({
    partnerName: 'Verde Urbano',
    instagram: '@verdeurbano420',
    profileType: 'criador_canabico',
    audienceSize: '10k_50k',
    brandConnection: 'Falamos de redução de danos e cultura canábica no Instagram, já uso TiwShirts nos vídeos.',
  });
  assert.ok(high.score >= 75, `Esperado score >= 75, veio ${high.score}`);
  assert.equal(high.tier, 'A_ALTA_AFINIDADE');

  const low = await qualifyPartnerApplication({
    partnerName: 'Teste',
    instagram: '',
    profileType: 'outro',
    audienceSize: '',
    brandConnection: 'quero cupom',
  });
  assert.ok(low.score < 48, `Esperado score < 48, veio ${low.score}`);
  assert.equal(low.tier, 'C_REVISAR');

  const wBlock = formatWelcomeCommBlock({ code: 'EXP35-VERDE', share_url: 'https://tiwshirts.space/?cupom=EXP35-VERDE' });
  assert.ok(wBlock.includes('35% OFF'));
  assert.ok(wBlock.includes('1 checkout concluído'));
  const msg = renderTemplate(DEFAULT_TEMPLATES['affiliate.approved'], {
    name: 'Verde',
    code: 'VERDE10',
    discount_pct: 10,
    commission_pct: 10,
    share_url: 'https://tiwshirts.space/?cupom=VERDE10',
    action_url: 'https://tiwshirts.space/parceiros',
    welcome_block: wBlock,
  });
  assert.ok(msg.includes('VERDE10') && msg.includes('EXP35-VERDE'));

  const parceirosHtml = fs.readFileSync(path.join(ROOT, 'parceiros.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  for (const id of ['ap-profile-type', 'ap-audience-size', 'ap-connection', 'welcome-coupons-wrap', 'admin-welcome-panel']) {
    assert.ok(parceirosHtml.includes(id), `parceiros.html deve conter ${id}`);
  }
  assert.equal(/paciente/i.test(parceirosHtml), false, 'parceiros.html não deve conter termo paciente');
  for (const needle of ['partner-approval-feedback', 'coupons-action-feedback', 'qualification_tier', '35% Boas-vindas']) {
    assert.ok(adminHtml.includes(needle), `admin.html deve conter ${needle}`);
  }
});

test('POST /api/orders com cupom welcome_35 aplica 35% em múltiplas peças e grava sem_comissao', async () => {
  const ordersHandler = require('../api/orders');
  const prevFetch = global.fetch;
  const prevSecret = process.env.SUPABASE_SECRET_KEY;
  let insertedOrder = null;

  try {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_welcome35';
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      const method = String(opts.method || 'GET').toUpperCase();
      if (u.includes('/rest/v1/tiw_coupons?')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify([
            { id: 99, code: 'EXP35-PARCEIRO', partner_name: 'Parceiro', discount_pct: 35, commission_pct: 0, active: true, max_uses: 1, uses_count: 0, expires_at: null, coupon_kind: 'welcome_35' },
          ]),
        };
      }
      if (u.includes('/rest/v1/tiw_inventory')) {
        return { ok: true, status: 200, text: async () => JSON.stringify([]) };
      }
      if (u.includes('api.checkout.infinitepay.io')) {
        return { ok: true, status: 200, json: async () => ({ checkout_url: 'https://checkout.infinitepay.io/link/welcome35' }) };
      }
      if (u.includes('/rest/v1/tiw_orders') && method === 'POST') {
        insertedOrder = JSON.parse(opts.body);
        return { ok: true, status: 201, text: async () => '' };
      }
      return { ok: true, status: 200, text: async () => '[]' };
    };

    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(d) { this.body = d; return this; },
      end() { return this; },
    };

    await ordersHandler(
      {
        method: 'POST',
        headers: { origin: 'https://tiwshirts.space' },
        query: {},
        body: {
          lgpd_accepted: true,
          coupon_code: 'EXP35-PARCEIRO',
          shipping: { service_id: 1 },
          customer: {
            name: 'Parceiro Teste',
            email: 'parceiro@teste.com',
            phone: '15999999999',
            cep: '18040000',
            street: 'Rua Exemplo',
            number: '123',
            city: 'Sorocaba',
            state: 'SP',
          },
          items: [
            { sku: 'tricomas_casca_preto_g', qty: 2, name: 'Eu Amo Tricomas', size: 'G' },
          ],
        },
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.ok(insertedOrder, 'Pedido deve ser inserido');
    assert.equal(insertedOrder.coupon_code, 'EXP35-PARCEIRO');
    assert.equal(insertedOrder.commission_pct, 0);
    assert.equal(insertedOrder.commission_amount, 0);
    assert.equal(insertedOrder.commission_status, 'sem_comissao');
    assert.equal(insertedOrder.discount_amount, 125.3);
  } finally {
    global.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = prevSecret;
  }
});
