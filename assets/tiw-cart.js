// TiwShirts — Módulo Compartilhado de Carrinho Persistente, Cupom (7 dias) e Checkout Unificado InfinitePay
// Sincroniza / e /camiseta/<slug> via localStorage ('tiw_cart_v1' e 'tiw_active_coupon').
(function (global) {
  'use strict';

  var CART_KEY = 'tiw_cart_v1';
  var COUPON_KEY = 'tiw_active_coupon';
  var LAST_ORDER_KEY = 'tiw_last_order';
  var WHATSAPP_TIW = '5515981512083';
  var SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  var BACKEND_URL = (typeof global.TIW_BACKEND_URL === 'string' && global.TIW_BACKEND_URL) || '';

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtPrice(v) {
    return 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
  }

  function trackClarity(eventName) {
    try {
      if (typeof global.clarity === 'function') {
        global.clarity('event', eventName);
      }
    } catch (e) {}
  }

  function trackEvent(eventName, params) {
    trackClarity(eventName);
    try {
      if (typeof global.gtag === 'function') {
        var coupon = getCoupon();
        var payload = Object.assign({ currency: 'BRL' }, params || {});
        if (coupon && coupon.code && !payload.coupon) {
          payload.coupon = coupon.code;
        }
        global.gtag('event', eventName, payload);
      }
    } catch (e) {}
  }

  function emit(name, detail) {
    try {
      global.dispatchEvent(new CustomEvent(name, { detail: detail }));
    } catch (e) {}
  }

  function sanitizeCartItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var sku = String(raw.sku || '').trim();
    if (!sku) return null;
    var qty = parseInt(raw.qty, 10);
    if (!Number.isFinite(qty) || qty < 1) qty = 1;
    if (qty > 50) qty = 50;
    var price = Number(raw.price);
    if (!Number.isFinite(price) || price <= 0) price = 139;
    var finishedQty = null;
    if (raw.finished_qty !== undefined && raw.finished_qty !== null && raw.finished_qty !== '') {
      var fq = parseInt(raw.finished_qty, 10);
      if (Number.isFinite(fq) && fq >= 0) finishedQty = Math.min(50, fq);
    }
    var blankQty = null;
    if (raw.blank_qty !== undefined && raw.blank_qty !== null && raw.blank_qty !== '') {
      var bq = parseInt(raw.blank_qty, 10);
      if (Number.isFinite(bq) && bq >= 0) blankQty = Math.min(50, bq);
    }
    return {
      sku: sku,
      id: String(raw.id || sku.split('_')[0] || '').trim(),
      name: String(raw.name || 'Camiseta TiwShirts').slice(0, 80),
      fit: String(raw.fit || '').slice(0, 80),
      size: String(raw.size || 'M').slice(0, 12),
      price: price,
      qty: qty,
      status: String(raw.status || 'INDISPONIVEL'),
      lead: raw.lead ? String(raw.lead) : '',
      ...(finishedQty !== null ? { finished_qty: finishedQty } : {}),
      ...(blankQty !== null ? { blank_qty: blankQty } : {}),
      ...(typeof raw.made_to_order_enabled === 'boolean' ? { made_to_order_enabled: raw.made_to_order_enabled } : {}),
    };
  }

  function getCart() {
    try {
      var raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      var list = [];
      for (var i = 0; i < raw.length; i++) {
        var clean = sanitizeCartItem(raw[i]);
        if (clean) list.push(clean);
      }
      return list;
    } catch (e) {
      return [];
    }
  }

  function setCart(items) {
    var cleanList = [];
    if (Array.isArray(items)) {
      for (var i = 0; i < items.length && cleanList.length < 30; i++) {
        var c = sanitizeCartItem(items[i]);
        if (c) cleanList.push(c);
      }
    }
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cleanList));
    } catch (e) {}
    emit('tiw:cart-change', { cart: cleanList, count: countCart(cleanList) });
    return cleanList;
  }

  function countCart(items) {
    var list = Array.isArray(items) ? items : getCart();
    var total = 0;
    for (var i = 0; i < list.length; i++) total += Number(list[i].qty) || 0;
    return total;
  }

  function addItem(item) {
    var clean = sanitizeCartItem(item);
    if (!clean) return getCart();
    var cart = getCart();
    var found = false;
    for (var i = 0; i < cart.length; i++) {
      if (cart[i].sku === clean.sku) {
        cart[i].qty = Math.min(50, cart[i].qty + clean.qty);
        cart[i].status = clean.status || cart[i].status;
        cart[i].lead = clean.lead || cart[i].lead;
        if (typeof clean.finished_qty === 'number') cart[i].finished_qty = clean.finished_qty;
        if (typeof clean.blank_qty === 'number') cart[i].blank_qty = clean.blank_qty;
        if (typeof clean.made_to_order_enabled === 'boolean') cart[i].made_to_order_enabled = clean.made_to_order_enabled;
        found = true;
        break;
      }
    }
    if (!found) cart.push(clean);
    return setCart(cart);
  }

  function changeQty(idx, delta) {
    var cart = getCart();
    if (idx < 0 || idx >= cart.length) return cart;
    cart[idx].qty = Math.min(50, Math.max(1, (Number(cart[idx].qty) || 1) + Number(delta || 0)));
    return setCart(cart);
  }

  function removeItem(idx) {
    var cart = getCart();
    if (idx < 0 || idx >= cart.length) return cart;
    cart.splice(idx, 1);
    return setCart(cart);
  }

  function clearCart() {
    return setCart([]);
  }

  /* ===== CUPONS (7 DIAS) ===== */
  function getCoupon() {
    try {
      var raw = localStorage.getItem(COUPON_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.code) return null;
      var expiresAt = Number(parsed.expiresAt);
      if (!Number.isFinite(expiresAt) && Number.isFinite(Number(parsed.saved_at))) {
        expiresAt = Number(parsed.saved_at) + SEVEN_DAYS_MS;
      }
      if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        localStorage.removeItem(COUPON_KEY);
        return null;
      }
      var discountPct = Number(parsed.discount_pct) || 0;
      if (discountPct <= 0) {
        return null;
      }
      return {
        code: String(parsed.code).toUpperCase(),
        partner_name: String(parsed.partner_name || ''),
        discount_pct: discountPct,
        commission_pct: Number(parsed.commission_pct) || 0,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + SEVEN_DAYS_MS,
      };
    } catch (e) {
      return null;
    }
  }

  function saveCoupon(couponObj, opts) {
    if (!couponObj || !couponObj.code) return null;
    var discountPct = Number(couponObj.discount_pct) || 0;
    if (discountPct <= 0) return null;
    var o = opts || {};
    var keepExpiry = o.preserveExpiry && Number.isFinite(Number(o.existingExpiresAt)) && Number(o.existingExpiresAt) > Date.now();
    var record = {
      code: String(couponObj.code).trim().toUpperCase(),
      partner_name: String(couponObj.partner_name || ''),
      discount_pct: discountPct,
      commission_pct: Number(couponObj.commission_pct) || 0,
      expiresAt: keepExpiry ? Number(o.existingExpiresAt) : (Date.now() + SEVEN_DAYS_MS),
    };
    try {
      localStorage.setItem(COUPON_KEY, JSON.stringify(record));
    } catch (e) {}
    emit('tiw:coupon-change', { coupon: record });
    return record;
  }

  function removeCoupon() {
    try {
      localStorage.removeItem(COUPON_KEY);
    } catch (e) {}
    emit('tiw:coupon-change', { coupon: null });
  }

  async function applyCoupon(rawCode, silent, opts) {
    var o = opts || {};
    var clean = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) {
      return { ok: false, coupon: getCoupon(), error: silent ? '' : 'Digite um código de cupom.' };
    }
    try {
      var res = await fetch(BACKEND_URL + '/api/coupons?code=' + encodeURIComponent(clean));
      var data = await res.json().catch(function () { return null; });
      if (data && data.valid && data.coupon && Number(data.coupon.discount_pct || 0) > 0) {
        var saved = saveCoupon(data.coupon, {
          preserveExpiry: Boolean(o.preserveExpiry),
          existingExpiresAt: o.existingExpiresAt,
        });
        return { ok: Boolean(saved), coupon: saved, error: '' };
      }
      if (!silent) {
        return {
          ok: false,
          coupon: getCoupon(),
          error: (data && (data.message || data.error)) || 'Cupom inválido ou inativo.',
        };
      }
      if (o.clearOnInvalid !== false) {
        removeCoupon();
        return { ok: false, coupon: null, error: '' };
      }
      return { ok: false, coupon: getCoupon(), error: '' };
    } catch (e) {
      return {
        ok: false,
        coupon: getCoupon(),
        error: silent ? '' : 'Não foi possível validar o cupom agora.',
      };
    }
  }

  async function initCouponFromUrl() {
    var existing = getCoupon();
    try {
      var params = new URLSearchParams(global.location.search || '');
      var urlCode = params.get('cupom') || params.get('ref') || params.get('coupon');
      if (urlCode) {
        return await applyCoupon(urlCode, true, { clearOnInvalid: false });
      }
    } catch (e) {}
    if (existing && existing.code) {
      return await applyCoupon(existing.code, true, {
        preserveExpiry: true,
        existingExpiresAt: existing.expiresAt,
        clearOnInvalid: true,
      });
    }
    return { ok: Boolean(existing), coupon: existing, error: '' };
  }

  /* ===== TABELA DE MEDIDAS OFICIAL ===== */
  var SIZE_GUIDES = {
    pf: {
      id: 'pf',
      short: 'Clássica 30.1',
      title: 'Linha Clássica · Algodão 30.1',
      price: 'R$ 139',
      note: '100% algodão penteado 30.1 (~160 g/m²). Corte reto clássico.',
      rows: [
        { size: 'P', width: '50 cm', length: '65 cm', sleeve: '16 cm' },
        { size: 'M', width: '52 cm', length: '68 cm', sleeve: '18 cm' },
        { size: 'G', width: '56 cm', length: '70 cm', sleeve: '18 cm' },
        { size: 'GG', width: '58 cm', length: '72 cm', sleeve: '19 cm' },
      ],
    },
    casca: {
      id: 'casca',
      short: 'OverHeavy 220g',
      title: 'Linha OverHeavy · Suedine 220g',
      price: 'R$ 179',
      note: 'Malha Suedine 100% algodão 220g. Ombro deslocado e caimento oversized estruturado.',
      rows: [
        { size: 'P', width: '52 cm', length: '71 cm', sleeve: '24 cm' },
        { size: 'M', width: '55 cm', length: '73 cm', sleeve: '25 cm' },
        { size: 'G', width: '58 cm', length: '75 cm', sleeve: '26 cm' },
        { size: 'GG', width: '61 cm', length: '77 cm', sleeve: '27 cm' },
      ],
    },
    espacoso: {
      id: 'espacoso',
      short: 'OverLight G1-G3',
      title: 'Linha OverLight · Extra G (G1 ao G3)',
      price: 'R$ 179',
      note: '100% algodão 30.1 especial. Modelagem ampla desenhada do zero do G1 ao G3.',
      rows: [
        { size: 'G1', width: '59 cm', length: '75 cm', sleeve: '22 cm' },
        { size: 'G2', width: '62 cm', length: '77 cm', sleeve: '23 cm' },
        { size: 'G3', width: '65 cm', length: '79 cm', sleeve: '24 cm' },
      ],
    },
  };

  var SIZE_GUIDE_HOW_TO = 'Estenda uma camiseta sua que vista bem sobre uma superfície plana. Meça a largura da peça de costura a costura logo abaixo das axilas, o comprimento do ponto mais alto do ombro até a barra e a manga da costura do ombro até a ponta. Margem de costura: até 2 cm.';

  function renderSizeGuideHtml(activeLineId, selectedSizeName) {
    var order = ['pf', 'casca', 'espacoso'];
    var activeId = SIZE_GUIDES[activeLineId] ? activeLineId : 'pf';
    var guide = SIZE_GUIDES[activeId];
    var selSize = String(selectedSizeName || '').toUpperCase();

    var tabsHtml = order.map(function (lid) {
      var g = SIZE_GUIDES[lid];
      var isAct = lid === activeId;
      return '<button type="button" class="sg-tab' + (isAct ? ' active' : '') + '" data-sg-line="' + lid + '">' + escapeHtml(g.short) + '</button>';
    }).join('');

    var rowsHtml = guide.rows.map(function (r) {
      var isRowSel = selSize && r.size.toUpperCase() === selSize;
      return '<tr' + (isRowSel ? ' class="sg-row-active"' : '') + '>' +
        '<td>' + escapeHtml(r.size) + '</td>' +
        '<td>' + escapeHtml(r.width) + '</td>' +
        '<td>' + escapeHtml(r.length) + '</td>' +
        '<td>' + escapeHtml(r.sleeve) + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="sg-wrap">' +
      '<div class="sg-tabs" role="tablist" aria-label="Modelagens TiwShirts">' + tabsHtml + '</div>' +
      '<div class="sg-note">' + escapeHtml(guide.note) + '</div>' +
      '<div class="sg-table-wrap">' +
        '<table class="sg-table">' +
          '<thead><tr><th>TAM</th><th>LARGURA DA PEÇA</th><th>COMPRIMENTO</th><th>MANGA</th></tr></thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
      '</div>' +
      '<div class="sg-how">' +
        '<svg class="sg-svg" viewBox="0 0 120 96" width="84" height="68" aria-hidden="true">' +
          '<path d="M36 16 L48 16 Q60 24 72 16 L84 16 L108 30 L98 48 L86 41 L86 84 L34 84 L34 41 L22 48 L12 30 Z" fill="none" stroke="rgba(245,245,245,0.48)" stroke-width="2" stroke-linejoin="round"/>' +
          '<line x1="36" y1="44" x2="84" y2="44" stroke="#C5A880" stroke-width="1.6" stroke-dasharray="3 2"/>' +
          '<line x1="60" y1="19" x2="60" y2="82" stroke="#4ade80" stroke-width="1.6" stroke-dasharray="3 2"/>' +
          '<line x1="84" y1="18" x2="105" y2="31" stroke="#93c5fd" stroke-width="1.8"/>' +
        '</svg>' +
        '<div class="sg-how-text">' +
          '<strong>Como medir:</strong> ' + escapeHtml(SIZE_GUIDE_HOW_TO) +
          '<div class="sg-legend"><span style="color:#C5A880;">■ Largura da peça</span><span style="color:#4ade80;">■ Comprimento</span><span style="color:#93c5fd;">■ Manga</span></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  /* ===== TOTAIS EM CENTAVOS ===== */
  function getItemPostageLabel(status) {
    var st = String(status || 'INDISPONIVEL');
    if (st === 'PRONTA_ENTREGA') return 'Pronta entrega · Postagem em até 1 dia útil';
    if (st === 'ENVIO_3_DIAS' || st === 'SOB_ENCOMENDA') return 'Produção rápida · Postagem em até 3 dias úteis';
    if (st === 'PRE_COMPRA') return 'Sob encomenda · Postagem em 7 a 10 dias úteis';
    if (st === 'CARREGANDO') return 'Consultando disponibilidade...';
    return 'Indisponível no momento';
  }

  function getEffectiveItemStatus(item) {
    if (!item) return 'INDISPONIVEL';
    var st = String(item.status || 'INDISPONIVEL');
    var qty = Number(item.qty) || 1;
    if (st === 'PRONTA_ENTREGA' && typeof item.finished_qty === 'number' && qty > item.finished_qty) {
      if (typeof item.blank_qty === 'number' && item.blank_qty > 0 && qty <= item.finished_qty + item.blank_qty) {
        return 'ENVIO_3_DIAS';
      }
      return 'PRE_COMPRA';
    }
    return st;
  }

  function getItemCartLeadLabel(item) {
    if (!item) return getItemPostageLabel('INDISPONIVEL');
    var st = String(item.status || 'INDISPONIVEL');
    var qty = Number(item.qty) || 1;
    if (st === 'PRONTA_ENTREGA' && typeof item.finished_qty === 'number' && item.finished_qty > 0 && qty > item.finished_qty) {
      var extraQty = qty - item.finished_qty;
      var extraLead = (typeof item.blank_qty === 'number' && item.blank_qty > 0)
        ? 'produção rápida (3 dias úteis)'
        : 'sob encomenda (7 a 10 dias úteis)';
      return item.finished_qty + ' un. pronta entrega (até 1 dia útil) + ' + extraQty + ' un. ' + extraLead;
    }
    return getItemPostageLabel(getEffectiveItemStatus(item));
  }

  function getMaxProductionDays(items) {
    var list = Array.isArray(items) ? items : getCart();
    var maxDays = 0;
    for (var i = 0; i < list.length; i++) {
      var st = getEffectiveItemStatus(list[i]);
      if (st === 'PRE_COMPRA') return 10;
      if (st === 'ENVIO_3_DIAS' || st === 'SOB_ENCOMENDA') {
        if (maxDays < 3) maxDays = 3;
      } else if (st === 'PRONTA_ENTREGA' && maxDays < 1) {
        maxDays = 1;
      }
    }
    return maxDays;
  }

  function getTotals(shippingPrice, customItems) {
    var items = Array.isArray(customItems) ? customItems : getCart();
    var coupon = getCoupon();
    var discountPct = coupon ? Number(coupon.discount_pct) || 0 : 0;
    var subtotalCents = 0;
    var totalCents = 0;
    var count = 0;

    for (var i = 0; i < items.length; i++) {
      var qty = Number(items[i].qty) || 1;
      var unitCents = Math.round((Number(items[i].price) || 139) * 100);
      var discUnitCents = Math.round((unitCents * (100 - discountPct)) / 100);
      subtotalCents += unitCents * qty;
      totalCents += discUnitCents * qty;
      count += qty;
    }

    var ship = Number(shippingPrice) || 0;
    var subtotal = subtotalCents / 100;
    var productsTotal = totalCents / 100;
    var discount = Math.max(0, Number((subtotal - productsTotal).toFixed(2)));
    var total = Number((productsTotal + ship).toFixed(2));

    return {
      subtotal: subtotal,
      productsTotal: productsTotal,
      discount: discount,
      discountPct: discountPct,
      coupon: coupon,
      shipping: ship,
      total: total,
      count: count,
      maxProductionDays: getMaxProductionDays(items),
    };
  }

  function getLeadTimeLines(items, shippingOption) {
    var prodDays = getMaxProductionDays(items);
    var postagem = prodDays <= 1
      ? 'Postagem em até 1 dia útil'
      : prodDays <= 3
        ? 'Postagem em até 3 dias úteis'
        : 'Postagem em 7 a 10 dias úteis';
    var entrega = shippingOption && shippingOption.delivery_days
      ? ('Entrega estimada: até ' + Number(shippingOption.delivery_days) + ' dias úteis após a postagem')
      : 'Entrega estimada: calculada após escolher o frete';
    return { postagem: postagem, entrega: entrega };
  }

  function getLeadTimeSummary(items, shippingOption) {
    var lines = getLeadTimeLines(items, shippingOption);
    return lines.postagem + ' · ' + lines.entrega;
  }

  /* ===== FRETE MELHOR ENVIO + VIACEP ===== */
  async function quoteShipping(opts) {
    var o = opts || {};
    var cleanCep = String(o.cep || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) {
      return { ok: false, options: [], destination: null, error: 'Digite um CEP válido com 8 dígitos.' };
    }
    var cart = Array.isArray(o.items) && o.items.length ? o.items : getCart();
    var payloadItems = cart.length
      ? cart.map(function (c) { return { sku: c.sku, qty: c.qty, price: c.price }; })
      : [{ sku: 'simulacao_pf_preto_m', qty: Math.max(1, Number(o.qty) || 1), price: 139 }];

    try {
      var res = await fetch(BACKEND_URL + '/api/shipping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to_cep: cleanCep, items: payloadItems }),
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.success || !Array.isArray(data.options) || !data.options.length) {
        return {
          ok: false,
          options: [],
          destination: null,
          error: (data && data.error) || 'Não foi possível cotar o frete para este CEP.',
        };
      }
      return {
        ok: true,
        options: data.options.slice(0, 5),
        destination: data.destination || null,
        error: '',
      };
    } catch (e) {
      return { ok: false, options: [], destination: null, error: 'Erro ao consultar frete. Tente novamente.' };
    }
  }

  /* ===== ENDERECO ESTRUTURADO & VALIDACAO ===== */
  function formatAddress(cust) {
    var c = cust || {};
    var street = String(c.street || '').trim();
    var number = String(c.number || '').trim();
    var complement = String(c.complement || '').trim();
    var neighborhood = String(c.neighborhood || '').trim();
    var city = String(c.city || '').trim();
    var uf = String(c.uf || '').trim().toUpperCase().slice(0, 2);
    if (street) {
      var line1 = street + (number ? ', ' + number : '') + (complement ? ' (' + complement + ')' : '');
      var cityUf = city ? (uf ? city + '/' + uf : city) : '';
      return [line1, neighborhood, cityUf].filter(Boolean).join(' - ');
    }
    return String(c.address || '').trim();
  }

  function validateAddressPayload(cust) {
    var c = cust || {};
    var street = String(c.street || '').trim();
    var number = String(c.number || '').trim();
    var complement = String(c.complement || '').trim();
    var neighborhood = String(c.neighborhood || '').trim();
    var city = String(c.city || '').trim();
    var uf = String(c.uf || '').trim().toUpperCase().slice(0, 2);
    var rawAddress = String(c.address || '').trim();
    var hasStructured = Boolean(street || number || neighborhood || city || uf);

    if (hasStructured) {
      if (street.length < 2 || number.length < 1) {
        return {
          valid: false,
          error: 'Informe a rua/logradouro e o número do endereço de entrega (use S/N se não houver número).',
        };
      }
      if (neighborhood && neighborhood.length < 2) {
        return { valid: false, error: 'Informe o bairro do endereço de entrega.' };
      }
      if (city && (city.length < 2 || (uf && uf.length !== 2))) {
        return { valid: false, error: 'Informe cidade e UF válidos para o endereço de entrega.' };
      }
      var formatted = formatAddress({
        street: street,
        number: number,
        complement: complement,
        neighborhood: neighborhood,
        city: city,
        uf: uf,
      });
      return {
        valid: true,
        street: street,
        number: number,
        complement: complement,
        neighborhood: neighborhood,
        city: city,
        uf: uf,
        address: formatted,
      };
    }

    if (
      rawAddress.length < 5 ||
      /,\s*N[º°]?\s*(?:-|$)/i.test(rawAddress) ||
      !/\d|s\/n|\bsn\b/i.test(rawAddress)
    ) {
      return {
        valid: false,
        error: 'Informe a rua/logradouro e o número do endereço de entrega (use S/N se não houver número).',
      };
    }
    return {
      valid: true,
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      uf: '',
      address: rawAddress,
    };
  }

  /* ===== CHECKOUT UNIFICADO INFINITEPAY ===== */
  async function submitOrder(opts) {
    var o = opts || {};
    var items = Array.isArray(o.items) && o.items.length ? o.items : getCart();
    if (!items.length) {
      return { ok: false, error: 'Seu carrinho está vazio.' };
    }
    if (o.lgpdAccepted !== true) {
      return { ok: false, error: 'Confirme o aceite da Política de Privacidade (LGPD) e Trocas (CDC) para finalizar o pedido.' };
    }
    var cust = o.customer || {};
    var cleanCep = String(cust.cep || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) {
      return { ok: false, error: 'Informe um CEP válido com 8 dígitos para calcular o frete.' };
    }
    var addrCheck = validateAddressPayload(cust);
    if (!addrCheck.valid) {
      return { ok: false, error: addrCheck.error };
    }

    var coupon = getCoupon();
    trackClarity('begin_checkout');

    try {
      var res = await fetch(BACKEND_URL + '/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: {
            name: String(cust.name || '').trim(),
            cpf: String(cust.cpf || '').trim(),
            email: String(cust.email || '').trim(),
            phone: String(cust.phone || '').trim(),
            cep: cleanCep,
            street: addrCheck.street,
            number: addrCheck.number,
            complement: addrCheck.complement,
            neighborhood: addrCheck.neighborhood,
            city: addrCheck.city,
            uf: addrCheck.uf,
            address: addrCheck.address,
          },
          items: items.map(function (c) {
            return {
              sku: c.sku,
              qty: c.qty,
              price: c.price,
              name: c.name,
              fit: c.fit,
              size: c.size,
              lead: c.lead,
            };
          }),
          shipping: o.shipping || null,
          coupon_code: coupon ? coupon.code : null,
          payment_method: 'infinitepay',
          lgpd_accepted: true,
        }),
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.success) {
        return {
          ok: false,
          error: (data && data.error) || 'Não foi possível registrar seu pedido agora. Tente novamente.',
        };
      }

      var orderSummary = {
        type: 'success',
        orderId: data.order_id,
        status: data.status || 'aguardando_pagamento',
        statusToken: data.status_token || '',
        total: Number(data.total || 0),
        paymentMethod: 'infinitepay',
        checkoutUrl: data.checkout_url || data.init_point || '',
        thankYouUrl: data.thank_you_url || ('/obrigado?pedido=' + encodeURIComponent(data.order_id)),
        waUrl: data.wa_url || '',
        shipping: data.shipping || null,
        createdAt: data.created_at || new Date().toISOString(),
      };

      try {
        localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(orderSummary));
      } catch (e) {}

      trackEvent('order_created', {
        transaction_id: orderSummary.orderId,
        value: orderSummary.total,
        coupon: coupon ? coupon.code : undefined,
        items: items.map(function (c) {
          return { item_id: c.sku, item_name: c.name, item_variant: c.fit + ' · ' + c.size, price: c.price, quantity: c.qty };
        }),
      });
      clearCart();
      return { ok: true, order: orderSummary, raw: data };
    } catch (e) {
      return { ok: false, error: 'Falha de conexão ao registrar seu pedido. Tente novamente.' };
    }
  }

  function getLastOrder() {
    try {
      return JSON.parse(localStorage.getItem(LAST_ORDER_KEY) || 'null');
    } catch (e) {
      return null;
    }
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('storage', function (e) {
      if (!e) return;
      if (e.key === CART_KEY) {
        var c = getCart();
        emit('tiw:cart-change', { cart: c, count: countCart(c) });
      } else if (e.key === COUPON_KEY) {
        emit('tiw:coupon-change', { coupon: getCoupon() });
      }
    });
    global.addEventListener('pageshow', function () {
      var c = getCart();
      emit('tiw:cart-change', { cart: c, count: countCart(c) });
      emit('tiw:coupon-change', { coupon: getCoupon() });
    });
  }

  global.TiwCart = {
    CART_KEY: CART_KEY,
    COUPON_KEY: COUPON_KEY,
    LAST_ORDER_KEY: LAST_ORDER_KEY,
    WHATSAPP_TIW: WHATSAPP_TIW,
    escapeHtml: escapeHtml,
    fmtPrice: fmtPrice,
    trackClarity: trackClarity,
    trackEvent: trackEvent,
    getCart: getCart,
    setCart: setCart,
    getCount: countCart,
    addItem: addItem,
    changeQty: changeQty,
    removeItem: removeItem,
    clearCart: clearCart,
    getCoupon: getCoupon,
    saveCoupon: saveCoupon,
    removeCoupon: removeCoupon,
    applyCoupon: applyCoupon,
    initCouponFromUrl: initCouponFromUrl,
    getMaxProductionDays: getMaxProductionDays,
    getEffectiveItemStatus: getEffectiveItemStatus,
    getItemPostageLabel: getItemPostageLabel,
    getItemCartLeadLabel: getItemCartLeadLabel,
    getLeadTimeLines: getLeadTimeLines,
    getTotals: getTotals,
    getLeadTimeSummary: getLeadTimeSummary,
    SIZE_GUIDES: SIZE_GUIDES,
    SIZE_GUIDE_HOW_TO: SIZE_GUIDE_HOW_TO,
    renderSizeGuideHtml: renderSizeGuideHtml,
    quoteShipping: quoteShipping,
    formatAddress: formatAddress,
    submitOrder: submitOrder,
    getLastOrder: getLastOrder,
  };
})(window);
