// Vercel Serverless Function — GET /api/catalog
// Catálogo vivo oficial TiwShirts (7 estampas × 3 linhas × estoque real mesclado com overrides do Gestor da Loja no Supabase)

const { anonHeaders, sbFetch } = require('./_supabase');

const LINES = [
  { id: 'pf',       name: 'Linha Clássica 30.1',    sizes: ['P', 'M', 'G', 'GG'], price: 139.0, wholesale: 69.0 },
  { id: 'casca',    name: 'Linha OverHeavy 220g',   sizes: ['P', 'M', 'G', 'GG'], price: 179.0, wholesale: 89.0 },
  { id: 'espacoso', name: 'Linha OverLight Extra G', sizes: ['G1', 'G2', 'G3'],    price: 179.0, wholesale: 89.0 },
];

const COLORS = [
  { id: 'branco',        name: 'Branca' },
  { id: 'preto',         name: 'Preta' },
  { id: 'offwhite',      name: 'Off-White' },
  { id: 'verde-militar', name: 'Verde Militar' },
  { id: 'azul-marinho',  name: 'Azul Marinho' },
];

const PRODUCTS = [
  { id: 'maconheiro', name: 'Maconheiro' },
  { id: 'legaliza',   name: 'Legaliza Pra Pobre Também' },
  { id: 'justdoobit', name: 'Just Doob It' },
  { id: 'salvavidas', name: 'Maconha Salva Vidas' },
  { id: 'tricomas',   name: 'Eu Amo Tricomas' },
  { id: 'sugiro',     name: 'Sugiro Maconha (se informar sobre)' },
  { id: 'medicina',   name: 'Medicina Ancestral' },
];

const CATALOG = [
  {
    product: 'maconheiro',
    combos: [
      { line: 'pf', color: 'preto', made_to_order: true },
      { line: 'casca', color: 'preto', made_to_order: true },
      { line: 'espacoso', color: 'preto', made_to_order: true },
    ],
  },
  {
    product: 'legaliza',
    combos: [
      { line: 'pf', color: 'preto', made_to_order: true },
      { line: 'pf', color: 'verde-militar', made_to_order: true },
      { line: 'pf', color: 'offwhite', made_to_order: true },
      { line: 'casca', color: 'preto', made_to_order: true },
      { line: 'casca', color: 'verde-militar', made_to_order: true },
      { line: 'casca', color: 'offwhite', made_to_order: true },
      { line: 'espacoso', color: 'preto', made_to_order: true },
      { line: 'espacoso', color: 'verde-militar', made_to_order: true },
      { line: 'espacoso', color: 'offwhite', made_to_order: true },
    ],
  },
  {
    product: 'justdoobit',
    combos: [
      { line: 'pf', color: 'preto', made_to_order: true },
      { line: 'pf', color: 'branco', made_to_order: true },
      { line: 'casca', color: 'preto', made_to_order: true },
      { line: 'casca', color: 'offwhite', made_to_order: true },
      { line: 'espacoso', color: 'preto', made_to_order: true },
      { line: 'espacoso', color: 'branco', made_to_order: true },
      { line: 'espacoso', color: 'offwhite', made_to_order: true },
    ],
  },
  {
    product: 'salvavidas',
    combos: [
      { line: 'pf', color: 'preto', made_to_order: true },
      { line: 'pf', color: 'branco', made_to_order: true },
      { line: 'casca', color: 'preto', made_to_order: true },
      { line: 'casca', color: 'offwhite', made_to_order: true },
      { line: 'espacoso', color: 'preto', made_to_order: true },
      { line: 'espacoso', color: 'branco', made_to_order: true },
      { line: 'espacoso', color: 'offwhite', made_to_order: true },
    ],
  },
  {
    product: 'tricomas',
    combos: [
      { line: 'pf', color: 'preto', label: 'Purple Haze', made_to_order: true },
      { line: 'pf', color: 'azul-marinho', label: 'Sour Diesel', made_to_order: true },
      { line: 'pf', color: 'offwhite', label: 'OG Kush', made_to_order: true },
      { line: 'casca', color: 'preto', label: 'Purple Haze', made_to_order: true },
      { line: 'casca', color: 'offwhite', label: 'OG Kush', made_to_order: true },
      { line: 'espacoso', color: 'preto', label: 'Purple Haze', made_to_order: true },
      { line: 'espacoso', color: 'offwhite', label: 'OG Kush', made_to_order: true },
    ],
  },
  {
    product: 'sugiro',
    combos: [
      { line: 'pf', color: 'preto', made_to_order: true },
      { line: 'casca', color: 'preto', made_to_order: true },
      { line: 'espacoso', color: 'preto', made_to_order: true },
    ],
  },
  {
    product: 'medicina',
    combos: [
      { line: 'pf', color: 'branco', made_to_order: true },
      { line: 'casca', color: 'offwhite', made_to_order: true },
      { line: 'espacoso', color: 'branco', made_to_order: true },
      { line: 'espacoso', color: 'offwhite', made_to_order: true },
    ],
  },
];

function findCatalogCombo(productId, lineId, colorId) {
  const entry = CATALOG.find((item) => item.product === productId);
  if (!entry) return null;
  return entry.combos.find((c) => c.line === lineId && c.color === colorId) || null;
}

function isValidCatalogSize(lineId, sizeUpper) {
  const line = LINES.find((l) => l.id === lineId);
  return Boolean(line && line.sizes.includes(sizeUpper));
}

function normalizeKeyPart(val) {
  return String(val || '').trim();
}

async function loadInventoryState(opts) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const fetcher = typeof options.fetcher === 'function' ? options.fetcher : sbFetch;
  const headers = options.headers || anonHeaders();
  const finishedMap = {};
  const blankMap = {};
  const mtoMap = {};

  try {
    const invRes = await fetcher('/rest/v1/tiw_inventory?select=key,kind,qty', { headers });
    if (!invRes || !invRes.ok || !Array.isArray(invRes.data)) {
      return {
        verified: false,
        error: 'Não foi possível consultar o estoque registrado agora.',
        finishedMap,
        blankMap,
        mtoMap,
      };
    }

    for (const row of invRes.data) {
      if (!row || !row.key) continue;
      const rawKey = normalizeKeyPart(row.key);
      const kind = String(row.kind || '').trim().toLowerCase();
      const qty = Math.max(0, Math.floor(Number(row.qty || 0)));

      if (kind === 'blank' || rawKey.startsWith('blank:')) {
        blankMap[rawKey.replace(/^blank:/, '')] = qty;
      } else if (kind === 'made_to_order' || rawKey.startsWith('mto:')) {
        mtoMap[rawKey.replace(/^mto:/, '')] = qty;
      } else {
        finishedMap[rawKey] = qty;
      }
    }

    return {
      verified: true,
      error: null,
      finishedMap,
      blankMap,
      mtoMap,
    };
  } catch (e) {
    return {
      verified: false,
      error: 'Falha ao consultar o estoque registrado.',
      finishedMap,
      blankMap,
      mtoMap,
    };
  }
}

function resolveSkuAvailability(sku, lineId, colorId, size, invState) {
  if (!invState || invState.verified !== true) {
    return {
      finished_qty: 0,
      blank_qty: 0,
      made_to_order: false,
      made_to_order_enabled: false,
      available: false,
      status: 'INDISPONIVEL',
      label: '● Indisponível no momento',
      lead: null,
    };
  }

  const finishedMap = invState.finishedMap || {};
  const blankMap = invState.blankMap || {};
  const mtoMap = invState.mtoMap || {};
  const productId = String(sku || '').split('_')[0];
  const sizeUpper = String(size || '').toUpperCase();
  const combo = findCatalogCombo(productId, lineId, colorId);

  if (!combo || !isValidCatalogSize(lineId, sizeUpper)) {
    return {
      finished_qty: 0,
      blank_qty: 0,
      made_to_order: false,
      made_to_order_enabled: false,
      available: false,
      status: 'INDISPONIVEL',
      label: '● Indisponível no momento',
      lead: null,
    };
  }

  let mtoEnabled = Boolean(combo.made_to_order === true);
  if (Object.prototype.hasOwnProperty.call(mtoMap, sku)) {
    mtoEnabled = Number(mtoMap[sku]) > 0;
  } else if (Object.prototype.hasOwnProperty.call(mtoMap, `${lineId}:${colorId}:${sizeUpper}`)) {
    mtoEnabled = Number(mtoMap[`${lineId}:${colorId}:${sizeUpper}`]) > 0;
  } else if (Object.prototype.hasOwnProperty.call(mtoMap, `${productId}:${lineId}:${colorId}`)) {
    mtoEnabled = Number(mtoMap[`${productId}:${lineId}:${colorId}`]) > 0;
  }

  const finishedQty = Math.max(0, Number(finishedMap[sku] || 0));
  const blankQty = Math.max(0, Number(blankMap[`${lineId}:${colorId}:${sizeUpper}`] || 0));

  if (finishedQty > 0) {
    return {
      finished_qty: finishedQty,
      blank_qty: blankQty,
      made_to_order: false,
      made_to_order_enabled: mtoEnabled,
      available: true,
      status: 'PRONTA_ENTREGA',
      label: '● Pronta entrega · Postagem em até 1 dia útil',
      lead: 'até 1 dia útil',
    };
  }
  if (blankQty > 0) {
    return {
      finished_qty: 0,
      blank_qty: blankQty,
      made_to_order: true,
      made_to_order_enabled: mtoEnabled,
      available: true,
      status: 'ENVIO_3_DIAS',
      label: '● Produção rápida · Postagem em até 3 dias úteis',
      lead: '3 dias úteis',
    };
  }
  if (mtoEnabled) {
    return {
      finished_qty: 0,
      blank_qty: 0,
      made_to_order: true,
      made_to_order_enabled: true,
      available: true,
      status: 'PRE_COMPRA',
      label: '● Sob encomenda · Postagem em 7 a 10 dias úteis',
      lead: '7 a 10 dias úteis',
    };
  }

  return {
    finished_qty: 0,
    blank_qty: 0,
    made_to_order: false,
    made_to_order_enabled: false,
    available: false,
    status: 'INDISPONIVEL',
    label: '● Indisponível no momento',
    lead: null,
  };
}

function buildCatalogPayload(invState) {
  const verified = Boolean(invState && invState.verified === true);
  const combosById = {};
  for (const entry of CATALOG) combosById[entry.product] = entry.combos;

  const products = PRODUCTS.map((prod) => {
    const combos = combosById[prod.id] || [];
    const options = combos.map((combo) => {
      const line = LINES.find((l) => l.id === combo.line);
      const color = COLORS.find((c) => c.id === combo.color);
      const sizes = (line ? line.sizes : []).map((size) => {
        const sku = `${prod.id}_${combo.line}_${combo.color}_${size.toLowerCase()}`;
        return { size, sku, ...resolveSkuAvailability(sku, combo.line, combo.color, size, invState) };
      });
      return {
        key: `${combo.line}:${combo.color}`,
        line_id: combo.line,
        line_name: line ? line.name : combo.line,
        color_id: combo.color,
        color_name: color ? color.name : combo.color,
        label: combo.label || null,
        price: line ? line.price : 0,
        price_label: line ? `R$ ${line.price.toFixed(0)}` : '',
        sizes,
      };
    });
    return { id: prod.id, name: prod.name, options };
  });

  return {
    success: verified,
    inventory_verified: verified,
    ...(verified ? {} : { error: (invState && invState.error) || 'Não foi possível verificar o estoque agora.' }),
    lead_immediate: 'até 1 dia útil',
    lead_blank: '3 dias úteis',
    lead_reprint: '7 a 10 dias úteis',
    checkout_provider: 'infinitepay',
    infinitepay_handle: (process.env.INFINITEPAY_HANDLE || 'edu_bovoline').replace(/^\$/, ''),
    blank_inventory: verified && invState.blankMap ? invState.blankMap : {},
    made_to_order_inventory: verified && invState.mtoMap ? invState.mtoMap : {},
    count: products.length,
    products,
  };
}

async function catalogHandler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const invState = await loadInventoryState();
  const payload = buildCatalogPayload(invState);
  return res.status(invState.verified ? 200 : 503).json(payload);
}

catalogHandler.loadInventoryState = loadInventoryState;
catalogHandler.resolveSkuAvailability = resolveSkuAvailability;
catalogHandler.buildCatalogPayload = buildCatalogPayload;
catalogHandler.CATALOG = CATALOG;
catalogHandler.LINES = LINES;
catalogHandler.COLORS = COLORS;
catalogHandler.PRODUCTS = PRODUCTS;

module.exports = catalogHandler;
