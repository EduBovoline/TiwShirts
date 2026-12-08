const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function createClassList() {
  const set = new Set();
  return {
    add(...cls) { cls.forEach((c) => set.add(c)); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return force;
    },
    contains(c) { return set.has(c); },
  };
}

function createMockElement(id = '') {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    id,
    tagName: 'DIV',
    value: '',
    checked: false,
    disabled: false,
    src: '',
    alt: '',
    href: '',
    innerHTML: '',
    textContent: '',
    style: {},
    className: '',
    paused: true,
    pause() { el.paused = true; },
    play() { el.paused = false; return Promise.resolve(); },
    classList: createClassList(),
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
      for (const fn of list) fn.call(el, evt);
    },
    closest() { return null; },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertBefore(newNode) {
      newNode.parentNode = el;
      el.children.unshift(newNode);
      return newNode;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return el;
}

function makeFakeButtonFromHtml(html, attrName, attrValue) {
  const regex = new RegExp(`<button[^>]*${attrName}="${attrValue}"[^>]*>`, 'i');
  const match = html.match(regex);
  assert.ok(match, `Deveria existir botao com ${attrName}="${attrValue}"`);
  const tag = match[0];
  const isDisabled = /\sdisabled(\s|>|=)/i.test(tag);
  const attrs = new Map();
  for (const m of tag.matchAll(/(data-[a-z0-9-]+)="([^"]*)"/gi)) {
    attrs.set(m[1], m[2]);
  }
  const btn = {
    disabled: isDisabled,
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    closest(sel) {
      const m = sel.match(/^\[([a-z0-9-]+)\]$/i);
      if (m && attrs.has(m[1])) return btn;
      return null;
    },
  };
  return btn;
}

function loadTiwCartSandbox(extraGlobals = {}) {
  const localStorage = createStorage();
  const elements = new Map();
  const listeners = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement(id));
    return elements.get(id);
  };

  const document = {
    activeElement: null,
    getElementById: getEl,
    querySelector(sel) {
      if (sel === '.btn-outline-add') return getEl('__btn_outline_add');
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      const el = createMockElement('');
      el.tagName = String(tag || 'div').toUpperCase();
      return el;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  const windowObj = {
    location: { origin: 'https://tiwshirts.space', search: '', hash: '' },
    localStorage,
    navigator: {},
    document,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent() {},
    CustomEvent: function CustomEvent(name, init) {
      this.type = name;
      this.detail = init && init.detail;
    },
    fetch: async () => ({ ok: false, json: async () => null }),
    setTimeout,
    clearTimeout,
    ...extraGlobals,
  };
  windowObj.window = windowObj;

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
  const cartSrc = fs.readFileSync(path.join(ROOT, 'assets', 'tiw-cart.js'), 'utf8');
  vm.runInContext(cartSrc, sandbox);
  windowObj.TiwCart = sandbox.window.TiwCart;
  return { sandbox, windowObj, document, getEl, elements };
}

test('TiwCart.getLeadTimeLines separa postagem e entrega para todos os status', () => {
  const { windowObj } = loadTiwCartSandbox();
  const { TiwCart } = windowObj;

  const plain = (o) => JSON.parse(JSON.stringify(o));

  assert.deepEqual(
    plain(TiwCart.getLeadTimeLines([{ status: 'PRONTA_ENTREGA', qty: 1 }], null)),
    {
      postagem: 'Postagem em até 1 dia útil',
      entrega: 'Entrega estimada: calculada após escolher o frete',
    }
  );
  assert.deepEqual(
    plain(TiwCart.getLeadTimeLines([{ status: 'ENVIO_3_DIAS', qty: 1 }], { delivery_days: 4 })),
    {
      postagem: 'Postagem em até 3 dias úteis',
      entrega: 'Entrega estimada: até 4 dias úteis após a postagem',
    }
  );
  assert.deepEqual(
    plain(TiwCart.getLeadTimeLines([{ status: 'PRE_COMPRA', qty: 1 }], { delivery_days: 6 })),
    {
      postagem: 'Postagem em 7 a 10 dias úteis',
      entrega: 'Entrega estimada: até 6 dias úteis após a postagem',
    }
  );
});

test('TiwCart.SIZE_GUIDES e renderSizeGuideHtml padronizam Largura da peça e instrucao de medicao', () => {
  const { windowObj } = loadTiwCartSandbox();
  const { TiwCart } = windowObj;

  assert.ok(TiwCart.SIZE_GUIDES.pf && TiwCart.SIZE_GUIDES.casca && TiwCart.SIZE_GUIDES.espacoso);
  const html = TiwCart.renderSizeGuideHtml('casca', 'M');
  assert.ok(html.includes('LARGURA DA PEÇA'));
  assert.ok(html.includes('COMPRIMENTO'));
  assert.ok(html.includes('MANGA'));
  assert.ok(html.includes('<tr class="sg-row-active"><td>M</td><td>55 cm</td><td>73 cm</td><td>25 cm</td></tr>'));
  assert.ok(html.includes('Como medir:'));
});

test('index.html e camiseta/*.html tem tabelas padronizadas, vitrine limpa e Ver medidas', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(indexHtml.includes('<th>TÓRAX</th>'), false, 'index.html nao deve mais usar TORAX');
  assert.equal(indexHtml.includes('<th>LARG.</th>'), false, 'index.html nao deve mais usar LARG.');
  assert.equal((indexHtml.match(/<th>LARGURA DA PEÇA<\/th>/g) || []).length, 3);
  assert.ok(indexHtml.includes('Camisetas da coleção Consciência, a partir de R$ 139.'));
  assert.equal(indexHtml.includes('CLÁSSICA 30.1 · OVERHEAVY 220G · OVERLIGHT G1-G3'), false);
  assert.equal((indexHtml.match(/Ver detalhes →/g) || []).length, 7);
  assert.ok(indexHtml.includes('id="pm-size-guide-btn"'));
  assert.ok(indexHtml.includes('home.js?v=20261206a'));
  assert.ok(indexHtml.includes('id="cart-street"'));
  assert.ok(indexHtml.includes('id="cart-number"'));
  assert.equal(indexHtml.includes('id="cart-address"'), false);
  assert.ok(indexHtml.includes('Programa de Afiliados'));
  assert.equal(indexHtml.includes('101%'), false, 'index.html nao deve citar 101%');

  const camisetaFiles = fs.readdirSync(path.join(ROOT, 'camiseta')).filter((f) => f.endsWith('.html'));
  assert.equal(camisetaFiles.length, 7);
  for (const file of camisetaFiles) {
    const html = fs.readFileSync(path.join(ROOT, 'camiseta', file), 'utf8');
    assert.ok(html.includes('id="p-size-guide-btn"'), `${file} deve ter botao Ver medidas`);
    assert.ok(html.includes('product-page.js?v=20261206a'), `${file} deve atualizar cache busting`);
    assert.ok(html.includes('id="ck-street"'), `${file} deve ter campo estruturado de rua`);
    assert.ok(html.includes('id="ck-number"'), `${file} deve ter campo estruturado de numero`);
    assert.equal(html.includes('id="ck-address"'), false, `${file} nao deve manter campo legado ck-address`);
    assert.ok(html.includes('30 dias'), `${file} deve citar 30 dias para troca`);
    assert.ok(html.includes('Comparativo de Caimento'), `${file} deve ter comparativo de caimento`);
    assert.ok(html.includes('/blog/'), `${file} deve ter links complementares do Blog`);
    assert.ok(html.includes('Programa de Afiliados'), `${file} deve exibir Programa de Afiliados no rodape`);
  }
});

test('home.js: combinacao incompativel em Eu Amo Tricomas nao troca silenciosamente e preserva tamanho M', async () => {
  const catalogMockPayload = {
    success: true,
    inventory_verified: true,
    products: [{
      id: 'tricomas',
      options: [
        {
          line_id: 'pf',
          color_id: 'preto',
          sizes: [
            { size: 'P', sku: 'tricomas_pf_preto_p', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
            { size: 'M', sku: 'tricomas_pf_preto_m', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
            { size: 'G', sku: 'tricomas_pf_preto_g', status: 'PRONTA_ENTREGA', available: true, lead: '24h' },
            { size: 'GG', sku: 'tricomas_pf_preto_gg', status: 'INDISPONIVEL', available: false, lead: null },
          ],
        },
        {
          line_id: 'pf',
          color_id: 'azul-marinho',
          sizes: [
            { size: 'M', sku: 'tricomas_pf_azul-marinho_m', status: 'PRONTA_ENTREGA', available: true, lead: '24h' },
          ],
        },
        {
          line_id: 'casca',
          color_id: 'preto',
          sizes: [
            { size: 'P', sku: 'tricomas_casca_preto_p', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
            { size: 'M', sku: 'tricomas_casca_preto_m', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
            { size: 'G', sku: 'tricomas_casca_preto_g', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
            { size: 'GG', sku: 'tricomas_casca_preto_gg', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
          ],
        },
      ],
    }],
  };

  const homeSrc = fs.readFileSync(path.join(ROOT, 'assets', 'home.js'), 'utf8');
  const ctx2 = loadTiwCartSandbox({
    fetch: async (url) => {
      if (String(url).includes('/api/catalog')) {
        return { ok: true, json: async () => catalogMockPayload };
      }
      return { ok: false, json: async () => null };
    },
  });
  const tricomasBtn = createMockElement('look-tricomas');
  tricomasBtn.setAttribute('data-look-open', 'tricomas');
  ctx2.document.querySelectorAll = (sel) => (sel === '[data-look-open]' ? [tricomasBtn] : []);
  vm.runInContext(homeSrc, ctx2.sandbox);
  await new Promise((r) => setTimeout(r, 20));

  tricomasBtn.dispatchEvent({ type: 'click' });

  const swatchesEl = ctx2.getEl('pm-swatches');
  const linesEl = ctx2.getEl('pm-lines');
  const sizesEl = ctx2.getEl('pm-sizes');
  const alertEl = ctx2.getEl('pm-combo-alert');
  const addBtn = ctx2.getEl('pm-add-btn');
  const bagBtn = ctx2.getEl('pm-bag-btn');

  // Cenario 1: Sour Diesel (azul-marinho) + OverHeavy (casca) -> nao cai em Purple Haze Preta
  swatchesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(swatchesEl.innerHTML, 'data-pm-color', 'azul-marinho') });
  linesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(linesEl.innerHTML, 'data-pm-line', 'casca') });

  assert.equal(ctx2.getEl('pm-color-name').textContent, 'SOUR DIESEL (AZUL MARINHO)');
  assert.equal(ctx2.getEl('pm-price').textContent, 'Indisponível');
  assert.equal(alertEl.style.display, 'block');
  assert.ok(alertEl.innerHTML.includes('Sour Diesel (Azul Marinho) não existe na modelagem OverHeavy 220g'));
  assert.equal(addBtn.disabled, true);
  assert.equal(bagBtn.disabled, true);

  // Tentar adicionar ao carrinho nao deve adicionar nada
  bagBtn.dispatchEvent({ type: 'click' });
  assert.equal(ctx2.windowObj.TiwCart.getCount(), 0);

  // Cenario 2: Selecionar Purple Haze (preto) + Clássica (pf) + M -> trocar para OverHeavy (casca) preserva M e preto
  swatchesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(swatchesEl.innerHTML, 'data-pm-color', 'preto') });
  linesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(linesEl.innerHTML, 'data-pm-line', 'pf') });
  sizesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(sizesEl.innerHTML, 'data-pm-size-name', 'M') });
  linesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(linesEl.innerHTML, 'data-pm-line', 'casca') });

  assert.equal(ctx2.getEl('pm-color-name').textContent, 'PURPLE HAZE (PRETO)');
  assert.equal(ctx2.getEl('pm-price').textContent, 'R$ 179');
  assert.equal(alertEl.style.display, 'none');
  assert.equal(addBtn.disabled, false);
  assert.ok(sizesEl.innerHTML.includes('pm-size-btn active" data-pm-size="1" data-pm-size-name="M"'));

  // Cenario 3: Estando em OverHeavy (casca) + M + preto, clicar azul-marinho -> mantem OverHeavy e avisa indisponibilidade
  swatchesEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(swatchesEl.innerHTML, 'data-pm-color', 'azul-marinho') });
  assert.equal(ctx2.getEl('pm-color-name').textContent, 'SOUR DIESEL (AZUL MARINHO)');
  assert.equal(addBtn.disabled, true);
  assert.ok(linesEl.innerHTML.includes('pm-line-btn active unavailable" data-pm-line="casca"'));

  // Resolver via botao explicito para Clássica (pf) e adicionar ao carrinho -> subtotal antes do frete e 2 linhas de prazo
  alertEl.dispatchEvent({ type: 'click', target: makeFakeButtonFromHtml(alertEl.innerHTML, 'data-pm-fix-line', 'pf') });
  assert.equal(addBtn.disabled, false);
  assert.equal(ctx2.getEl('pm-price').textContent, 'R$ 139');
  addBtn.dispatchEvent({ type: 'click' });

  assert.equal(ctx2.windowObj.TiwCart.getCount(), 1);
  const cartTotalsHtml = ctx2.getEl('cart-totals-area').innerHTML;
  assert.equal(cartTotalsHtml.includes('TOTAL DO PEDIDO'), false, 'Antes do frete nao deve exibir TOTAL DO PEDIDO');
  assert.ok(cartTotalsHtml.includes('SUBTOTAL DAS PEÇAS'));
  assert.ok(cartTotalsHtml.includes('Postagem em até 1 dia útil'));
  assert.ok(cartTotalsHtml.includes('Entrega estimada: calculada após escolher o frete'));
});

test('product-page.js: preserva tamanho e nao troca cor/modelagem silenciosamente em /camiseta/eu-amo-tricomas', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'camiseta', 'eu-amo-tricomas.html'), 'utf8');
  const m = html.match(/window\.TIW_PRODUCT\s*=\s*(\{[\s\S]*?\});<\/script>/);
  assert.ok(m, 'TIW_PRODUCT deve existir em eu-amo-tricomas.html');
  const productData = JSON.parse(m[1]);

  const ctx = loadTiwCartSandbox({
    TIW_PRODUCT: productData,
    fetch: async (url) => {
      if (String(url).includes('/api/catalog')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            inventory_verified: true,
            products: [{
              id: 'tricomas',
              options: [
                {
                  line_id: 'pf',
                  color_id: 'preto',
                  sizes: [
                    { size: 'P', sku: 'tricomas_pf_preto_p', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
                    { size: 'M', sku: 'tricomas_pf_preto_m', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
                    { size: 'G', sku: 'tricomas_pf_preto_g', status: 'PRONTA_ENTREGA', available: true, lead: '24h' },
                  ],
                },
                {
                  line_id: 'pf',
                  color_id: 'azul-marinho',
                  sizes: [{ size: 'M', sku: 'tricomas_pf_azul-marinho_m', status: 'PRONTA_ENTREGA', available: true, lead: '24h' }],
                },
                {
                  line_id: 'casca',
                  color_id: 'preto',
                  sizes: [
                    { size: 'P', sku: 'tricomas_casca_preto_p', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
                    { size: 'M', sku: 'tricomas_casca_preto_m', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
                    { size: 'G', sku: 'tricomas_casca_preto_g', status: 'PRE_COMPRA', available: true, lead: '7 a 10 dias úteis' },
                  ],
                },
              ],
            }],
          }),
        };
      }
      return { ok: false, json: async () => null };
    },
  });
  const sizeGroup = createMockElement('p-size-group');
  const sizesWrap = ctx.getEl('p-size-btns');
  sizesWrap.closest = () => sizeGroup;
  sizeGroup.appendChild(sizesWrap);
  const panelContainer = createMockElement('p-panel');
  panelContainer.appendChild(sizeGroup);

  const prodSrc = fs.readFileSync(path.join(ROOT, 'assets', 'product-page.js'), 'utf8');
  vm.runInContext(prodSrc, ctx.sandbox);
  await new Promise((r) => setTimeout(r, 20));

  // Seleciona azul-marinho e depois casca -> bloqueia compra com aviso
  ctx.windowObj.tiwSelectColor('azul-marinho');
  ctx.windowObj.tiwSelectLine('casca');

  assert.equal(ctx.getEl('p-color-name').textContent, 'Sour Diesel (Azul Marinho)');
  assert.equal(ctx.getEl('p-buy-btn').disabled, true);
  assert.equal(ctx.getEl('p-combo-alert').style.display, 'block');
  ctx.windowObj.tiwAddToCart();
  assert.equal(ctx.windowObj.TiwCart.getCount(), 0);

  // Muda para preto, seleciona pf, tamanho M, e muda para casca -> mantem M e preto
  ctx.windowObj.tiwSelectColor('preto');
  ctx.windowObj.tiwSelectLine('pf');
  ctx.windowObj.tiwSelectSize(1); // M
  ctx.windowObj.tiwSelectLine('casca');

  assert.equal(ctx.getEl('p-color-name').textContent, 'Purple Haze (Preta)');
  assert.equal(ctx.getEl('p-buy-btn').disabled, false);
  assert.ok(ctx.getEl('p-price-display').innerHTML.includes('R$ 179'));
  assert.ok(ctx.getEl('p-size-btns').innerHTML.includes('size-btn active" onclick="tiwSelectSize(1)">M'));

  // Abre guia de medidas
  ctx.windowObj.tiwToggleSizeGuide();
  assert.equal(ctx.getEl('p-size-guide-panel').style.display, 'block');
  assert.ok(ctx.getEl('p-size-guide-panel').innerHTML.includes('LARGURA DA PEÇA'));
});

test('B2B, Afiliados, Rastreio e Indica: regras claras e sem 101% margem bruta', () => {
  const atacadoHtml = fs.readFileSync(path.join(ROOT, 'atacado.html'), 'utf8');
  const minhaContaHtml = fs.readFileSync(path.join(ROOT, 'minha-conta.html'), 'utf8');
  const parceirosHtml = fs.readFileSync(path.join(ROOT, 'parceiros.html'), 'utf8');
  const materiaisHtml = fs.readFileSync(path.join(ROOT, 'materiais-parceiros.html'), 'utf8');
  const indicaHtml = fs.readFileSync(path.join(ROOT, 'indica.html'), 'utf8');
  const partnerApiSrc = fs.readFileSync(path.join(ROOT, 'api', 'partner-requests.js'), 'utf8');

  // B2B sem 101% e com valores em reais + condicoes comerciais
  assert.equal(atacadoHtml.includes('101%'), false, 'atacado.html nao deve mais usar 101%');
  assert.equal(minhaContaHtml.includes('101%'), false, 'minha-conta.html nao deve mais usar 101%');
  for (const needle of ['R$ 70', 'R$ 90', 'R$ 948', 'R$ 960', '7 a 12 dias úteis', 'Pix à vista ou cartão', 'NF-e', 'Proteção de preço', 'b2b-print-grid']) {
    assert.ok(atacadoHtml.includes(needle), `atacado.html deve conter ${needle}`);
  }

  // Afiliados: regras de ganho, saque e Pix opcional no cadastro
  for (const needle of ['10% OFF', '10% de comissão', 'R$ 12,51', 'R$ 16,11', '7 dias após a entrega', 'R$ 50,00', '2 dias úteis', 'Como a venda conta pra você']) {
    assert.ok(parceirosHtml.includes(needle), `parceiros.html deve conter ${needle}`);
  }
  assert.equal(/<input id="ap-pix"[^>]*required/i.test(parceirosHtml), false, 'ap-pix deve ser opcional no cadastro');
  assert.ok(materiaisHtml.includes('id="kit-dest-product"') && materiaisHtml.includes('id="kit-dest-color"'));
  assert.ok(partnerApiSrc.includes('serverAmount < 50'), 'api/partner-requests.js deve validar saque minimo de R$ 50');

  // Rastreio e Indica
  assert.ok(minhaContaHtml.includes('E-mail ou últimos 4 dígitos do WhatsApp/CPF'));
  assert.equal(indicaHtml.includes('Carregando curadoria...'), false, 'indica.html nao deve travar em Carregando curadoria');
  assert.ok(indicaHtml.includes('novembro/2026'));
});

test('product-page.js: deep-link ?cor=azul-marinho&cupom=CHICO10 seleciona cor certa, mostra banner e dispara GA4', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'camiseta', 'eu-amo-tricomas.html'), 'utf8');
  const m = html.match(/window\.TIW_PRODUCT\s*=\s*(\{[\s\S]*?\});<\/script>/);
  const productData = JSON.parse(m[1]);

  const gaEvents = [];
  const ctx = loadTiwCartSandbox({
    TIW_PRODUCT: productData,
    gtag: (cmd, name, params) => gaEvents.push({ cmd, name, params }),
  });
  ctx.windowObj.location.search = '?cor=azul-marinho&cupom=CHICO10';
  ctx.sandbox.gtag = ctx.windowObj.gtag;

  // Mock fetch para /api/coupons e /api/catalog
  ctx.sandbox.fetch = async (url) => {
    if (String(url).includes('/api/coupons')) {
      return {
        ok: true,
        json: async () => ({
          valid: true,
          coupon: { code: 'CHICO10', partner_name: 'Chico Skate', discount_pct: 10, commission_pct: 10 },
        }),
      };
    }
    if (String(url).includes('/api/catalog')) {
      return {
        ok: true,
        json: async () => ({
          success: true,
          inventory_verified: true,
          products: [{
            id: 'tricomas',
            options: [
              { line_id: 'pf', color_id: 'preto', sizes: [{ size: 'G', sku: 'tricomas_pf_preto_g', status: 'PRONTA_ENTREGA', available: true, lead: '24h' }] },
              { line_id: 'pf', color_id: 'azul-marinho', sizes: [{ size: 'M', sku: 'tricomas_pf_azul-marinho_m', status: 'PRONTA_ENTREGA', available: true, lead: '24h' }] },
            ],
          }],
        }),
      };
    }
    return { ok: false, json: async () => null };
  };
  ctx.windowObj.fetch = ctx.sandbox.fetch;

  // Monta estrutura minima de .p-panel com .p-price-row e #p-size-btns
  const panel = createMockElement('p-panel');
  const priceRow = createMockElement('p-price-row');
  priceRow.appendChild(ctx.getEl('p-price-display'));
  const sizeGroup = createMockElement('p-size-group');
  const sizesWrap = ctx.getEl('p-size-btns');
  sizesWrap.closest = () => sizeGroup;
  sizeGroup.appendChild(sizesWrap);
  panel.appendChild(priceRow);
  panel.appendChild(sizeGroup);
  ctx.document.querySelector = (sel) => {
    if (sel === '.p-price-row') return priceRow;
    if (sel === '.btn-outline-add') return ctx.getEl('__btn_outline_add');
    return null;
  };

  const prodSrc = fs.readFileSync(path.join(ROOT, 'assets', 'product-page.js'), 'utf8');
  vm.runInContext(prodSrc, ctx.sandbox);

  // Aguarda promises de /api/coupons e /api/catalog resolverem
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(ctx.getEl('p-color-name').textContent, 'Sour Diesel (Azul Marinho)');
  assert.equal(ctx.getEl('p-coupon-banner').style.display, 'flex');
  assert.ok(ctx.getEl('p-coupon-banner').innerHTML.includes('CHICO10'));
  assert.ok(ctx.getEl('p-price-display').innerHTML.includes('125,10'));

  ctx.windowObj.tiwAddToCart();
  assert.ok(gaEvents.some((e) => e.name === 'view_item'));
  assert.ok(gaEvents.some((e) => e.name === 'add_to_cart'));
});

test('TiwCart.submitOrder valida rua/numero e envia campos estruturados completos', async () => {
  let postedBody = null;
  const ctx = loadTiwCartSandbox({
    fetch: async (url, opts) => {
      if (String(url).includes('/api/orders')) {
        postedBody = JSON.parse(opts.body);
        return {
          ok: true,
          json: async () => ({
            success: true,
            order_id: 'TIW-TEST-99',
            total: 163.31,
            checkout_url: 'https://checkout.infinitepay.io/teste',
          }),
        };
      }
      return { ok: false, json: async () => null };
    },
  });
  const { TiwCart } = ctx.windowObj;
  TiwCart.addItem({ sku: 'maconheiro_pf_preto_g', name: 'Maconheiro', fit: 'Linha Clássica 30.1', size: 'G', qty: 1, price: 139 });

  const noStreet = await TiwCart.submitOrder({
    lgpdAccepted: true,
    customer: { name: 'Roberto', cep: '37653000', address: 'Monte Verde - Camanducaia/MG' },
  });
  assert.equal(noStreet.ok, false);
  assert.ok(noStreet.error.includes('rua'));
  assert.equal(postedBody, null);

  const noNumber = await TiwCart.submitOrder({
    lgpdAccepted: true,
    customer: { name: 'Roberto', cep: '37653000', street: 'Av. Monte Verde', number: '', neighborhood: 'Monte Verde', city: 'Camanducaia', uf: 'MG' },
  });
  assert.equal(noNumber.ok, false);

  const ok = await TiwCart.submitOrder({
    lgpdAccepted: true,
    customer: {
      name: 'Roberto Trindade',
      cpf: '12345678900',
      email: 'roberto@exemplo.com',
      phone: '11999999999',
      cep: '37653-000',
      street: 'Av. Monte Verde',
      number: '450',
      complement: 'Casa 2',
      neighborhood: 'Monte Verde',
      city: 'Camanducaia',
      uf: 'mg',
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(postedBody.customer.street, 'Av. Monte Verde');
  assert.equal(postedBody.customer.number, '450');
  assert.equal(postedBody.customer.complement, 'Casa 2');
  assert.equal(postedBody.customer.uf, 'MG');
  assert.equal(postedBody.customer.address, 'Av. Monte Verde, 450 (Casa 2) - Monte Verde - Camanducaia/MG');
});
