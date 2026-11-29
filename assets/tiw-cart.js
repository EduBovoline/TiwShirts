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
    return {
      sku: sku,
      id: String(raw.id || sku.split('_')[0] || '').trim(),
      name: String(raw.name || 'Camiseta TiwShirts').slice(0, 80),
      fit: String(raw.fit || '').slice(0, 80),
      size: String(raw.size || 'M').slice(0, 12),
      price: price,
      qty: qty,
      status: String(raw.status || 'PRE_COMPRA'),
      lead: String(raw.lead || '7 a 10 dias úteis'),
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
      return {
        code: String(parsed.code).toUpperCase(),
        partner_name: String(parsed.partner_name || ''),
        discount_pct: Number(parsed.discount_pct) || 0,
        commission_pct: Number(parsed.commission_pct) || 0,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + SEVEN_DAYS_MS,
      };
    } catch (e) {
      return null;
    }
  }

  function saveCoupon(couponObj) {
    if (!couponObj || !couponObj.code) return null;
    var record = {
      code: String(couponObj.code).trim().toUpperCase(),
      partner_name: String(couponObj.partner_name || ''),
      discount_pct: Number(couponObj.discount_pct) || 0,
      commission_pct: Number(couponObj.commission_pct) || 0,
      expiresAt: Date.now() + SEVEN_DAYS_MS,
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

  async function applyCoupon(rawCode, silent) {
    var clean = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) {
      return { ok: false, coupon: getCoupon(), error: silent ? '' : 'Digite um código de cupom.' };
    }
    try {
      var res = await fetch(BACKEND_URL + '/api/coupons?code=' + encodeURIComponent(clean));
      var data = await res.json().catch(function () { return null; });
      if (data && data.valid && data.coupon) {
        var saved = saveCoupon(data.coupon);
        return { ok: true, coupon: saved, error: '' };
      }
      if (!silent) {
        return {
          ok: false,
          coupon: getCoupon(),
          error: (data && (data.message || data.error)) || 'Cupom inválido ou inativo.',
        };
      }
      removeCoupon();
      return { ok: false, coupon: null, error: '' };
    } catch (e) {
      return {
        ok: false,
        coupon: getCoupon(),
        error: silent ? '' : 'Não foi possível validar o cupom agora.',
      };
    }
  }

  async function initCouponFromUrl() {
    try {
      var params = new URLSearchParams(global.location.search || '');
      var urlCode = params.get('cupom') || params.get('ref') || params.get('coupon');
      if (urlCode) {
        return await applyCoupon(urlCode, true);
      }
    } catch (e) {}
    var existing = getCoupon();
    if (existing && existing.code) {
      return await applyCoupon(existing.code, true);
    }
    return { ok: Boolean(existing), coupon: existing, error: '' };
  }

  /* ===== TOTAIS EM CENTAVOS ===== */
  function getMaxProductionDays(items) {
    var list = Array.isArray(items) ? items : getCart();
    var maxDays = 1;
    for (var i = 0; i < list.length; i++) {
      var st = String(list[i].status || 'PRE_COMPRA');
      if (st === 'PRE_COMPRA') return 10;
      if (st === 'ENVIO_3_DIAS' || st === 'SOB_ENCOMENDA') {
        if (maxDays < 3) maxDays = 3;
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

  function getLeadTimeSummary(items, shippingOption) {
    var prodDays = getMaxProductionDays(items);
    var prodLabel = prodDays <= 1
      ? 'Envio imediato (até 24h úteis)'
      : prodDays <= 3
        ? 'Estamparia em 3 dias úteis'
        : 'Produção em 7 a 10 dias úteis';
    if (!shippingOption || !shippingOption.delivery_days) {
      return 'Prazo: ' + prodLabel + ' + frete selecionado.';
    }
    var shipDays = Number(shippingOption.delivery_days) || 0;
    if (prodDays <= 1) {
      return 'Prazo estimado: envio em até 24h úteis + entrega em até ' + shipDays + ' dias úteis.';
    }
    return 'Prazo total: ' + prodLabel + ' + entrega em até ' + shipDays + ' dias úteis (total máx. ' + (prodDays + shipDays) + 'd úteis).';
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
            address: String(cust.address || '').trim(),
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

      trackClarity('order_created');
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
    getTotals: getTotals,
    getLeadTimeSummary: getLeadTimeSummary,
    quoteShipping: quoteShipping,
    submitOrder: submitOrder,
    getLastOrder: getLastOrder,
  };
})(window);
