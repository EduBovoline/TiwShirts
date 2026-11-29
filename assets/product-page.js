// TiwShirts — Motor Interativo das Páginas Individuais de Produto (/camiseta/<slug>)
// Conecta galeria editorial, estoque vivo (/api/catalog), sacola persistente TiwCart,
// cupom de parceiro (/api/coupons), frete Melhor Envio (/api/shipping) e checkout unificado InfinitePay (/api/orders).

(function () {
  var Cart = window.TiwCart;

  var COLOR_META = {
    preto: { label: 'Preta', hex: '#141416', border: 'rgba(255,255,255,0.28)' },
    branco: { label: 'Branca', hex: '#F4F4F5', border: 'rgba(255,255,255,0.45)' },
    offwhite: { label: 'Off-White', hex: '#E8E2D5', border: 'rgba(197,168,128,0.55)' },
    'azul-marinho': { label: 'Azul Marinho', hex: '#1B2A4A', border: 'rgba(147,197,253,0.45)' },
  };

  var LINE_INFO = {
    pf: { short: 'Clássica 30.1', price: 139, sizes: ['P', 'M', 'G', 'GG'], desc: '100% Algodão Penteado 30.1 (~160 g/m²)' },
    casca: { short: 'OverHeavy 220g', price: 179, sizes: ['P', 'M', 'G', 'GG'], desc: 'Malha Suedine 100% Algodão 220g' },
    espacoso: { short: 'OverLight G1-G3', price: 179, sizes: ['G1', 'G2', 'G3'], desc: 'Modelagem ampla para tamanhos especiais' },
  };

  var product = window.TIW_PRODUCT;
  if (!product) return;

  var state = {
    imgIdx: 0,
    variantIdx: 0,
    sizeIdx: 0,
    catalogProduct: null,
    coupon: Cart ? Cart.getCoupon() : null,
    shippingOptions: [],
    selectedShippingIdx: 0,
    shippingDest: null,
    lastCep: '',
    isSubmitting: false,
    orderResult: null,
  };

  function esc(s) {
    return Cart ? Cart.escapeHtml(s) : String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtMoney(v) {
    return Cart ? Cart.fmtPrice(v) : ('R$ ' + Number(v || 0).toFixed(2).replace('.', ','));
  }
  function showToast(msg) {
    var el = document.getElementById('p-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function syncFloatCartCount() {
    var badge = document.getElementById('p-float-cart-count');
    if (badge && Cart) badge.textContent = String(Cart.getCount());
  }

  /* ================= GALLERY ================= */
  function renderGallery() {
    var imgs = product.images || [];
    if (!imgs.length) return;
    state.imgIdx = ((state.imgIdx % imgs.length) + imgs.length) % imgs.length;
    var mainImg = document.getElementById('p-main-img');
    var counter = document.getElementById('p-img-counter');
    if (mainImg) mainImg.src = '/' + imgs[state.imgIdx].replace(/^\//, '');
    if (counter) counter.textContent = (state.imgIdx + 1) + ' / ' + imgs.length;
    document.querySelectorAll('.p-thumb').forEach(function (t, i) {
      t.classList.toggle('active', i === state.imgIdx);
    });
  }

  window.tiwGalleryStep = function (delta) {
    state.imgIdx += delta;
    renderGallery();
  };
  window.tiwGallerySelect = function (idx) {
    state.imgIdx = idx;
    renderGallery();
  };

  /* ================= VARIANTS & LIVE STOCK ================= */
  function getSizesForVariant(vIdx) {
    var v = product.variants[vIdx] || product.variants[0];
    if (state.catalogProduct && Array.isArray(state.catalogProduct.options)) {
      var match = state.catalogProduct.options.find(function (o) {
        return o.line_id === v.lineId && o.color_id === v.colorId;
      });
      if (match && Array.isArray(match.sizes) && match.sizes.length) {
        return match.sizes;
      }
    }
    var line = LINE_INFO[v.lineId] || LINE_INFO.pf;
    return line.sizes.map(function (sz) {
      return {
        size: sz,
        sku: product.id + '_' + v.lineId + '_' + v.colorId + '_' + sz.toLowerCase(),
        status: 'PRE_COMPRA',
        label: '● Envio em 7 a 10 dias úteis',
        lead: '7 a 10 dias úteis',
      };
    });
  }

  function buildCurrentCartItem() {
    var v = product.variants[state.variantIdx] || product.variants[0];
    var sizes = getSizesForVariant(state.variantIdx);
    var sz = sizes[state.sizeIdx] || sizes[0];
    var lineInfo = LINE_INFO[v.lineId] || LINE_INFO.pf;
    return {
      sku: sz.sku,
      id: product.id,
      name: product.name,
      fit: v.fit,
      size: sz.size,
      price: lineInfo.price,
      qty: 1,
      status: sz.status,
      lead: sz.lead,
    };
  }

  function renderSelectors() {
    var v = product.variants[state.variantIdx] || product.variants[0];
    var lineInfo = LINE_INFO[v.lineId] || LINE_INFO.pf;
    state.coupon = Cart ? Cart.getCoupon() : state.coupon;

    var colorsSeen = [];
    product.variants.forEach(function (vr) {
      if (colorsSeen.indexOf(vr.colorId) < 0) colorsSeen.push(vr.colorId);
    });

    var colorWrap = document.getElementById('p-color-swatches');
    var colorNameEl = document.getElementById('p-color-name');
    if (colorNameEl) {
      var meta = COLOR_META[v.colorId] || { label: v.colorId };
      colorNameEl.textContent = v.colorwayLabel ? (v.colorwayLabel + ' (' + meta.label + ')') : meta.label;
    }
    if (colorWrap) {
      colorWrap.innerHTML = colorsSeen.map(function (cid) {
        var meta = COLOR_META[cid] || { label: cid, hex: '#222', border: '#555' };
        var isSel = cid === v.colorId;
        var checkCol = cid === 'branco' || cid === 'offwhite' ? '#111' : '#fff';
        return '<button type="button" class="swatch-btn ' + (isSel ? 'active' : '') + '" title="' + esc(meta.label) + '" aria-label="Cor ' + esc(meta.label) + '" onclick="tiwSelectColor(\'' + esc(cid) + '\')" style="background:' + meta.hex + ';border-color:' + (isSel ? '#C5A880' : meta.border) + ';">' + (isSel ? '<span style="color:' + checkCol + ';">✓</span>' : '') + '</button>';
      }).join('');
    }

    var linesWrap = document.getElementById('p-line-btns');
    if (linesWrap) {
      var lineOrder = ['pf', 'casca', 'espacoso'];
      linesWrap.innerHTML = lineOrder.map(function (lid) {
        var info = LINE_INFO[lid];
        var exists = product.variants.some(function (vr) { return vr.lineId === lid; });
        if (!exists) return '';
        var isSel = v.lineId === lid;
        return '<button type="button" class="line-btn ' + (isSel ? 'active' : '') + '" onclick="tiwSelectLine(\'' + lid + '\')"><span>' + esc(info.short) + '</span><span class="mono">R$ ' + info.price + '</span></button>';
      }).join('');
    }

    var sizes = getSizesForVariant(state.variantIdx);
    if (state.sizeIdx >= sizes.length) state.sizeIdx = 0;
    var activeSize = sizes[state.sizeIdx] || sizes[0];

    var sizesWrap = document.getElementById('p-size-btns');
    if (sizesWrap) {
      sizesWrap.innerHTML = sizes.map(function (sz, i) {
        var isSel = i === state.sizeIdx;
        var immDot = sz.status === 'PRONTA_ENTREGA' ? '<span class="dot-imm" title="Pronta-entrega 24h"></span>' : '';
        return '<button type="button" class="size-btn ' + (isSel ? 'active' : '') + '" onclick="tiwSelectSize(' + i + ')">' + esc(sz.size) + immDot + '</button>';
      }).join('');
    }

    var priceEl = document.getElementById('p-price-display');
    if (priceEl) {
      if (state.coupon && state.coupon.discount_pct > 0) {
        var discPrice = Number(((lineInfo.price * (100 - state.coupon.discount_pct)) / 100).toFixed(2));
        priceEl.innerHTML = '<span class="price-old">R$ ' + lineInfo.price + '</span> <span class="price-now">' + fmtMoney(discPrice) + '</span> <span class="coupon-tag">' + esc(state.coupon.code) + ' -' + state.coupon.discount_pct + '%</span>';
      } else {
        priceEl.innerHTML = '<span class="price-now">R$ ' + lineInfo.price + '</span>';
      }
    }

    var badgeEl = document.getElementById('p-stock-badge');
    if (badgeEl && activeSize) {
      var cls = activeSize.status === 'PRONTA_ENTREGA' ? 'stock-imm' : (activeSize.status === 'ENVIO_3_DIAS' ? 'stock-3d' : 'stock-pre');
      badgeEl.className = 'stock-badge ' + cls;
      badgeEl.textContent = activeSize.label;
    }

    var ctaEl = document.getElementById('p-buy-btn');
    if (ctaEl && activeSize) {
      ctaEl.textContent = activeSize.status === 'PRONTA_ENTREGA'
        ? 'COMPRAR · ENVIO IMEDIATO (24H) →'
        : 'COMPRAR · PIX OU ATÉ 12X →';
    }
  }

  window.tiwSelectColor = function (colorId) {
    var cur = product.variants[state.variantIdx] || product.variants[0];
    var idx = product.variants.findIndex(function (vr) { return vr.colorId === colorId && vr.lineId === cur.lineId; });
    if (idx < 0) idx = product.variants.findIndex(function (vr) { return vr.colorId === colorId; });
    if (idx >= 0) {
      state.variantIdx = idx;
      var chosen = product.variants[idx];
      if (typeof chosen.imgFrom === 'number') {
        state.imgIdx = chosen.imgFrom;
        renderGallery();
      }
      renderSelectors();
    }
  };

  window.tiwSelectLine = function (lineId) {
    var cur = product.variants[state.variantIdx] || product.variants[0];
    var idx = product.variants.findIndex(function (vr) { return vr.lineId === lineId && vr.colorId === cur.colorId; });
    if (idx < 0) idx = product.variants.findIndex(function (vr) { return vr.lineId === lineId; });
    if (idx >= 0) {
      state.variantIdx = idx;
      var sizes = getSizesForVariant(idx);
      var imm = sizes.findIndex(function (s) { return s.status === 'PRONTA_ENTREGA'; });
      state.sizeIdx = imm >= 0 ? imm : 0;
      var chosen = product.variants[idx];
      if (typeof chosen.imgFrom === 'number') {
        state.imgIdx = chosen.imgFrom;
        renderGallery();
      }
      renderSelectors();
    }
  };

  window.tiwSelectSize = function (idx) {
    state.sizeIdx = idx;
    renderSelectors();
  };

  /* ================= SHARE WITH COUPON PRESERVATION ================= */
  window.tiwShareProduct = function () {
    var base = 'https://tiwshirts.space/camiseta/' + product.slug;
    var coupon = Cart ? Cart.getCoupon() : state.coupon;
    var url = coupon && coupon.code ? (base + '?cupom=' + encodeURIComponent(coupon.code)) : base;
    if (navigator.share) {
      navigator.share({ title: 'Camiseta ' + product.name + ' · TiwShirts', text: product.desc, url: url }).catch(function () {});
      return;
    }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () { showToast('Link da peça copiado!'); }).catch(function () {});
    }
  };

  /* ================= COUPONS (SHARED TIWCART 7 DAYS) ================= */
  window.tiwApplyCheckoutCoupon = async function () {
    var inp = document.getElementById('ck-coupon-input');
    if (!inp || !Cart) return;
    var res = await Cart.applyCoupon(inp.value, false);
    state.coupon = res.coupon;
    renderSelectors();
    renderCheckoutSummary();
    if (res.ok && res.coupon) {
      showToast('Cupom ' + res.coupon.code + ' aplicado (-' + res.coupon.discount_pct + '%)!');
    } else if (res.error) {
      showToast(res.error);
    }
  };

  window.tiwRemoveCoupon = function () {
    if (Cart) Cart.removeCoupon();
    state.coupon = null;
    renderSelectors();
    renderCheckoutSummary();
  };

  /* ================= SHIPPING (MELHOR ENVIO) ================= */
  window.tiwQuoteShipping = async function (sourceId) {
    var inp = document.getElementById(sourceId || 'p-cep-input') || document.getElementById('ck-cep');
    var cleanCep = String((inp && inp.value) || state.lastCep || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) {
      showToast('Digite um CEP válido com 8 números.');
      return null;
    }
    state.lastCep = cleanCep;
    var other1 = document.getElementById('p-cep-input');
    var other2 = document.getElementById('ck-cep');
    if (other1) other1.value = cleanCep;
    if (other2) other2.value = cleanCep;

    var pBox = document.getElementById('p-ship-results');
    var ckBox = document.getElementById('ck-ship-results');
    if (pBox) { pBox.style.display = 'flex'; pBox.innerHTML = '<div class="muted mono">Cotando Melhor Envio...</div>'; }
    if (ckBox) { ckBox.style.display = 'flex'; ckBox.innerHTML = '<div class="muted mono">Cotando Melhor Envio...</div>'; }

    var cartItems = Cart ? Cart.getCart() : [];
    var quoteItems = cartItems.length ? cartItems : [buildCurrentCartItem()];
    var res = Cart
      ? await Cart.quoteShipping({ cep: cleanCep, items: quoteItems })
      : { ok: false, error: 'Serviço indisponível.' };

    if (!res.ok) {
      var errHtml = '<div class="err-inline">' + esc(res.error || 'Não foi possível cotar.') + '</div>';
      if (pBox) pBox.innerHTML = errHtml;
      if (ckBox) ckBox.innerHTML = errHtml;
      return null;
    }

    state.shippingOptions = res.options;
    state.selectedShippingIdx = 0;
    state.shippingDest = res.destination;

    if (res.destination && res.destination.city) {
      var addrEl = document.getElementById('ck-address');
      if (addrEl && !addrEl.value.trim()) {
        addrEl.value = [
          res.destination.street ? res.destination.street + ', Nº ' : '',
          res.destination.neighborhood || '',
          res.destination.city + '/' + (res.destination.uf || ''),
        ].filter(Boolean).join(' - ');
      }
    }
    renderShippingOptions();
    renderCheckoutSummary();
    return state.shippingOptions[0] || null;
  };

  function renderShippingOptions() {
    var destTxt = state.shippingDest && state.shippingDest.city
      ? (state.shippingDest.city + '/' + state.shippingDest.uf)
      : state.lastCep;
    var html = state.shippingOptions.length
      ? '<div class="ship-dest">Destino: ' + esc(destTxt) + ' · Melhor Envio</div>' +
        state.shippingOptions.map(function (opt, idx) {
          var isSel = idx === state.selectedShippingIdx;
          return '<button type="button" class="ship-opt ' + (isSel ? 'active' : '') + '" onclick="tiwSelectShipping(' + idx + ')">' +
            '<span>' + (isSel ? '● ' : '○ ') + esc(opt.company) + ' ' + esc(opt.name) + ' · até ' + opt.delivery_days + 'd úteis</span>' +
            '<strong>' + fmtMoney(opt.price) + '</strong>' +
            '</button>';
        }).join('')
      : '';
    ['p-ship-results', 'ck-ship-results'].forEach(function (id) {
      var box = document.getElementById(id);
      if (box) {
        box.style.display = html ? 'flex' : 'none';
        box.innerHTML = html;
      }
    });
  }

  window.tiwSelectShipping = function (idx) {
    state.selectedShippingIdx = idx;
    renderShippingOptions();
    renderCheckoutSummary();
  };

  /* ================= SHARED CART & CHECKOUT MODAL ================= */
  window.tiwAddToCart = function () {
    if (!Cart) return;
    Cart.addItem(buildCurrentCartItem());
    Cart.trackClarity('add_to_cart');
    syncFloatCartCount();
    showToast('✓ Adicionado à sacola · Clique em SACOLA para finalizar');
  };

  window.tiwOpenCheckout = function (addCurrent) {
    var overlay = document.getElementById('ck-overlay');
    if (!overlay || !Cart) return;

    if (addCurrent !== false) {
      Cart.addItem(buildCurrentCartItem());
      Cart.trackClarity('add_to_cart');
      syncFloatCartCount();
    }

    state.orderResult = null;
    document.getElementById('ck-form-view').style.display = 'block';
    document.getElementById('ck-result-view').style.display = 'none';
    renderCheckoutSummary();
    renderShippingOptions();
    overlay.classList.add('open');

    if (state.lastCep && state.lastCep.length === 8 && !state.shippingOptions.length) {
      window.tiwQuoteShipping('ck-cep');
    }
  };

  window.tiwCloseCheckout = function () {
    var overlay = document.getElementById('ck-overlay');
    if (overlay) overlay.classList.remove('open');
  };

  window.tiwCartStep = function (idx, delta) {
    if (!Cart) return;
    Cart.changeQty(idx, delta);
    syncFloatCartCount();
    renderCheckoutSummary();
    if (state.lastCep && state.lastCep.length === 8) {
      window.tiwQuoteShipping('ck-cep');
    }
  };

  window.tiwCartRemove = function (idx) {
    if (!Cart) return;
    Cart.removeItem(idx);
    syncFloatCartCount();
    renderCheckoutSummary();
    if (state.lastCep && state.lastCep.length === 8 && Cart.getCount() > 0) {
      window.tiwQuoteShipping('ck-cep');
    }
  };

  function renderCheckoutSummary() {
    var items = Cart ? Cart.getCart() : [buildCurrentCartItem()];
    var ship = state.shippingOptions[state.selectedShippingIdx] || null;
    var totals = Cart ? Cart.getTotals(ship ? ship.price : 0, items) : null;
    var coupon = Cart ? Cart.getCoupon() : state.coupon;
    state.coupon = coupon;

    var itemEl = document.getElementById('ck-item-summary');
    if (itemEl) {
      if (!items.length) {
        itemEl.innerHTML = '<div class="muted mono" style="padding:8px 0;">Sua sacola está vazia. Adicione uma peça para finalizar.</div>';
      } else {
        itemEl.innerHTML = items.map(function (it, idx) {
          return '<div class="ck-item">' +
            '<div style="flex:1;">' +
              '<div style="font-weight:700;font-size:14px;">' + esc(it.name) + '</div>' +
              '<div class="muted mono" style="margin-top:2px;">' + esc(it.fit) + ' · Tam ' + esc(it.size) + '</div>' +
              '<div class="sand mono" style="font-size:10.5px;margin-top:2px;">' + fmtMoney(it.price * it.qty) + '</div>' +
            '</div>' +
            '<div class="qty-box">' +
              '<button type="button" onclick="tiwCartStep(' + idx + ',-1)" aria-label="Diminuir quantidade">−</button>' +
              '<span class="mono">' + it.qty + '</span>' +
              '<button type="button" onclick="tiwCartStep(' + idx + ',1)" aria-label="Aumentar quantidade">+</button>' +
              '<button type="button" onclick="tiwCartRemove(' + idx + ')" aria-label="Remover peça" style="border-color:rgba(248,113,113,0.4);color:#f87171;">✕</button>' +
            '</div>' +
          '</div>';
        }).join('');
      }
    }

    var cpBox = document.getElementById('ck-coupon-box');
    if (cpBox) {
      cpBox.innerHTML = coupon && coupon.code
        ? '<div class="coupon-applied"><span>✓ ' + esc(coupon.code) + ' (-' + coupon.discount_pct + '% · ' + esc(coupon.partner_name) + ')</span><button type="button" onclick="tiwRemoveCoupon()">✕</button></div>'
        : '<div style="display:flex;gap:8px;"><input id="ck-coupon-input" type="text" placeholder="Cupom de parceiro (ex: TIW10)" style="flex:1;text-transform:uppercase;font-family:\'JetBrains Mono\',monospace;" /><button type="button" class="btn-light" onclick="tiwApplyCheckoutCoupon()">APLICAR</button></div>';
    }

    var totEl = document.getElementById('ck-totals');
    if (totEl && totals) {
      var leadSummary = Cart.getLeadTimeSummary(items, ship);
      totEl.innerHTML =
        '<div class="tot-row"><span>Subtotal peças</span><span class="mono">' + fmtMoney(totals.subtotal) + '</span></div>' +
        (totals.discount > 0 ? '<div class="tot-row green"><span>Desconto (' + esc(coupon.code) + ')</span><span class="mono">− ' + fmtMoney(totals.discount) + '</span></div>' : '') +
        (ship ? '<div class="tot-row sand"><span>Frete (' + esc(ship.company) + ' ' + esc(ship.name) + ')</span><span class="mono">+ ' + fmtMoney(totals.shipping) + '</span></div>' : '') +
        '<div class="tot-row grand"><span>TOTAL DO PEDIDO</span><span class="mono">' + fmtMoney(totals.total) + '</span></div>' +
        '<div class="mono sand" style="font-size:10.5px;margin-top:6px;">' + esc(leadSummary) + '</div>';
    }
  }

  window.tiwSubmitOrder = async function (e) {
    e.preventDefault();
    if (state.isSubmitting || !Cart) return;

    var btn = document.getElementById('ck-submit-btn');
    var errBox = document.getElementById('ck-error');
    if (errBox) errBox.style.display = 'none';

    var cep = document.getElementById('ck-cep').value.trim();
    var lgpdEl = document.getElementById('ck-lgpd');
    var lgpdAccepted = lgpdEl ? Boolean(lgpdEl.checked) : false;

    if (!lgpdAccepted) {
      if (errBox) {
        errBox.textContent = 'Confirme o aceite da Política de Privacidade (LGPD) e Trocas (CDC) para finalizar o pedido.';
        errBox.style.display = 'block';
      }
      return;
    }

    state.isSubmitting = true;
    btn.disabled = true;
    btn.textContent = 'REGISTRANDO PEDIDO...';

    try {
      var ship = state.shippingOptions[state.selectedShippingIdx] || null;
      if (cep.replace(/\D/g, '').length === 8 && !ship) {
        ship = await window.tiwQuoteShipping('ck-cep');
      }

      var items = Cart.getCart();
      if (!items.length) {
        Cart.addItem(buildCurrentCartItem());
        items = Cart.getCart();
      }

      var res = await Cart.submitOrder({
        customer: {
          name: document.getElementById('ck-name').value.trim(),
          cpf: document.getElementById('ck-cpf').value.trim(),
          email: document.getElementById('ck-email').value.trim(),
          phone: document.getElementById('ck-phone').value.trim(),
          cep: cep,
          address: document.getElementById('ck-address').value.trim(),
        },
        shipping: ship,
        items: items,
        lgpdAccepted: true,
      });

      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.error || 'Não foi possível criar o pedido.';
          errBox.style.display = 'block';
        }
        return;
      }

      state.orderResult = res.order;
      syncFloatCartCount();
      document.getElementById('ck-form-view').style.display = 'none';
      var resView = document.getElementById('ck-result-view');
      resView.style.display = 'block';
      resView.innerHTML =
        '<div class="res-head">' +
          '<span class="mono green">✓ PEDIDO ' + esc(res.order.orderId) + '</span>' +
          '<strong class="mono">' + fmtMoney(res.order.total) + '</strong>' +
        '</div>' +
        '<div class="pix-box" style="text-align:left;">' +
          '<div class="mono sand" style="font-size:11px;margin-bottom:8px;">CHECKOUT INFINITEPAY · PIX TAXA ZERO OU CARTÃO ATÉ 12X</div>' +
          '<p style="font-size:12.5px;color:#D1D1D6;line-height:1.55;margin-bottom:14px;">Pedido registrado! Abrindo ambiente seguro da InfinitePay para finalizar no Pix (taxa zero) ou cartão em até 12x.</p>' +
          (res.order.checkoutUrl
            ? '<a href="' + esc(res.order.checkoutUrl) + '" class="btn-green" style="display:block;width:100%;text-align:center;text-decoration:none;">ABRIR CHECKOUT INFINITEPAY →</a>'
            : '') +
          '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">' +
            '<a href="' + esc(res.order.thankYouUrl) + '" class="btn-outline" style="flex:1;text-align:center;text-decoration:none;">ACOMPANHAR PEDIDO →</a>' +
            (res.order.waUrl ? '<a href="' + esc(res.order.waUrl) + '" target="_blank" rel="noopener" class="btn-outline" style="flex:1;text-align:center;text-decoration:none;color:#4ade80;border-color:rgba(74,222,128,0.35);">SUPORTE WHATSAPP ↗</a>' : '') +
          '</div>' +
        '</div>';

      if (res.order.checkoutUrl) {
        setTimeout(function () {
          window.location.href = res.order.checkoutUrl;
        }, 450);
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = 'Erro de conexão: ' + err.message;
        errBox.style.display = 'block';
      }
    } finally {
      state.isSubmitting = false;
      btn.disabled = false;
      btn.textContent = 'PAGAR NA INFINITEPAY (PIX OU CARTÃO 12X) →';
    }
  };

  /* ================= INIT ================= */
  async function init() {
    renderGallery();
    syncFloatCartCount();
    renderSelectors();

    if (Cart) {
      Cart.initCouponFromUrl().then(function () {
        state.coupon = Cart.getCoupon();
        renderSelectors();
        renderCheckoutSummary();
      });
    }

    window.addEventListener('tiw:cart-change', function () {
      syncFloatCartCount();
      var ov = document.getElementById('ck-overlay');
      if (ov && ov.classList.contains('open')) renderCheckoutSummary();
    });
    window.addEventListener('tiw:coupon-change', function () {
      state.coupon = Cart ? Cart.getCoupon() : null;
      renderSelectors();
      renderCheckoutSummary();
    });

    ['p-cep-input', 'ck-cep'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', function () {
          var clean = el.value.replace(/\D/g, '');
          if (clean.length === 8 && clean !== state.lastCep) window.tiwQuoteShipping(id);
        });
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        window.tiwCloseCheckout();
        return;
      }
      if (document.activeElement && ['INPUT', 'TEXTAREA'].indexOf(document.activeElement.tagName) >= 0) return;
      if (e.key === 'ArrowLeft') window.tiwGalleryStep(-1);
      if (e.key === 'ArrowRight') window.tiwGalleryStep(1);
    });

    try {
      var resp = await fetch('/api/catalog');
      var data = await resp.json();
      if (data && Array.isArray(data.products)) {
        state.catalogProduct = data.products.find(function (p) { return p.id === product.id; }) || null;
        if (state.catalogProduct) {
          for (var vi = 0; vi < product.variants.length; vi++) {
            var sizes = getSizesForVariant(vi);
            var imm = sizes.findIndex(function (s) { return s.status === 'PRONTA_ENTREGA'; });
            if (imm >= 0) {
              state.variantIdx = vi;
              state.sizeIdx = imm;
              if (typeof product.variants[vi].imgFrom === 'number') {
                state.imgIdx = product.variants[vi].imgFrom;
                renderGallery();
              }
              break;
            }
          }
          renderSelectors();
        }
      }
    } catch (e) {}
  }

  init();
})();
