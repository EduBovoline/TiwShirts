// TiwShirts — Motor Interativo das Páginas Individuais de Produto (/camiseta/<slug>)
// Conecta galeria editorial, estoque vivo (/api/catalog), sacola persistente TiwCart,
// cupom de parceiro (/api/coupons), frete Melhor Envio (/api/shipping) e checkout unificado InfinitePay (/api/orders).

(function () {
  var Cart = window.TiwCart;

  var COLOR_META = {
    preto: { label: 'Preta', hex: '#141416', border: 'rgba(255,255,255,0.28)' },
    branco: { label: 'Branca', hex: '#F4F4F5', border: 'rgba(255,255,255,0.45)' },
    offwhite: { label: 'Off-White', hex: '#E8E2D5', border: 'rgba(197,168,128,0.55)' },
    'verde-militar': { label: 'Verde Militar', hex: '#264230', border: 'rgba(134,239,172,0.42)' },
    'azul-marinho': { label: 'Azul Marinho', hex: '#1B2A4A', border: 'rgba(147,197,253,0.45)' },
  };

  var LINE_INFO = {
    pf: { short: 'Clássica 30.1', price: 139, sizes: ['P', 'M', 'G', 'GG'], desc: '100% Algodão Penteado 30.1 (~160 g/m²)' },
    casca: { short: 'OverHeavy 220g', price: 179, sizes: ['P', 'M', 'G', 'GG'], desc: 'Malha Suedine 100% Algodão 220g' },
    espacoso: { short: 'OverLight G1-G3', price: 179, sizes: ['G1', 'G2', 'G3'], desc: 'Modelagem ampla para tamanhos especiais' },
  };

  var product = window.TIW_PRODUCT;
  if (!product) return;

  var firstVariant = (product.variants && product.variants[0]) || { colorId: 'preto', lineId: 'pf' };
  var state = {
    imgIdx: typeof firstVariant.imgFrom === 'number' ? firstVariant.imgFrom : 0,
    variantIdx: 0,
    selectedColorId: firstVariant.colorId || 'preto',
    selectedLineId: firstVariant.lineId || 'pf',
    selectedSizeName: (LINE_INFO[firstVariant.lineId] && LINE_INFO[firstVariant.lineId].sizes[0]) || 'M',
    sizeIdx: 0,
    userInteracted: false,
    sizeGuideOpen: false,
    sizeGuideLineId: firstVariant.lineId || 'pf',
    catalogStatus: 'loading',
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
  function getPostageLabel(status) {
    if (Cart && typeof Cart.getItemPostageLabel === 'function') {
      return Cart.getItemPostageLabel(status);
    }
    if (status === 'PRONTA_ENTREGA') return 'Pronta entrega · Postagem em até 1 dia útil';
    if (status === 'ENVIO_3_DIAS' || status === 'SOB_ENCOMENDA') return 'Produção rápida · Postagem em até 3 dias úteis';
    if (status === 'PRE_COMPRA') return 'Sob encomenda · Postagem em 7 a 10 dias úteis';
    if (status === 'CARREGANDO') return 'Consultando disponibilidade...';
    return 'Indisponível no momento';
  }

  function getActiveVariant() {
    if (!product || !Array.isArray(product.variants)) return null;
    return product.variants.find(function (vr) {
      return vr.colorId === state.selectedColorId && vr.lineId === state.selectedLineId;
    }) || null;
  }

  function getColorDisplayName(colorId) {
    var meta = COLOR_META[colorId] || { label: colorId };
    var vr = (product.variants || []).find(function (v) { return v.colorId === colorId && v.colorwayLabel; });
    return vr && vr.colorwayLabel ? (vr.colorwayLabel + ' (' + meta.label + ')') : meta.label;
  }

  function getSizesForCombo(lineId, colorId) {
    var lId = lineId || 'pf';
    var cId = colorId || 'preto';
    if (state.catalogStatus === 'ready' && state.catalogProduct && Array.isArray(state.catalogProduct.options)) {
      var match = state.catalogProduct.options.find(function (o) {
        return o.line_id === lId && o.color_id === cId;
      });
      if (match && Array.isArray(match.sizes) && match.sizes.length) {
        return match.sizes.map(function (s) {
          var st = String(s.status || 'INDISPONIVEL');
          var available = typeof s.available === 'boolean'
            ? s.available
            : (st === 'PRONTA_ENTREGA' || st === 'ENVIO_3_DIAS' || st === 'PRE_COMPRA' || st === 'SOB_ENCOMENDA');
          return {
            size: s.size,
            sku: s.sku,
            status: st,
            available: available,
            finished_qty: typeof s.finished_qty === 'number' ? s.finished_qty : null,
            blank_qty: typeof s.blank_qty === 'number' ? s.blank_qty : 0,
            made_to_order_enabled: typeof s.made_to_order_enabled === 'boolean' ? s.made_to_order_enabled : undefined,
            label: '● ' + getPostageLabel(st),
            lead: available ? (s.lead || null) : null,
          };
        });
      }
    }
    var line = LINE_INFO[lId] || LINE_INFO.pf;
    var fallbackStatus = state.catalogStatus === 'loading' ? 'CARREGANDO' : 'INDISPONIVEL';
    return line.sizes.map(function (sz) {
      return {
        size: sz,
        sku: product.id + '_' + lId + '_' + cId + '_' + sz.toLowerCase(),
        status: fallbackStatus,
        available: false,
        label: '● ' + getPostageLabel(fallbackStatus),
        lead: null,
      };
    });
  }

  function findBestSizeIdx(sizes) {
    if (!sizes || !sizes.length) return 0;
    var i1 = sizes.findIndex(function (s) { return s.status === 'PRONTA_ENTREGA'; });
    if (i1 >= 0) return i1;
    var i2 = sizes.findIndex(function (s) { return s.status === 'ENVIO_3_DIAS'; });
    if (i2 >= 0) return i2;
    var i3 = sizes.findIndex(function (s) { return Boolean(s.available); });
    return i3 >= 0 ? i3 : 0;
  }

  function ensureHelperDom() {
    var priceRow = document.querySelector('.p-price-row');
    if (priceRow && !document.getElementById('p-coupon-banner')) {
      var cpBanner = document.createElement('div');
      cpBanner.id = 'p-coupon-banner';
      cpBanner.className = 'p-coupon-banner';
      cpBanner.style.display = 'none';
      priceRow.parentNode.insertBefore(cpBanner, priceRow);
    }
    var sizesWrap = document.getElementById('p-size-btns');
    var sizeGroup = sizesWrap ? sizesWrap.closest('.sel-group') : null;
    if (sizeGroup && !document.getElementById('p-combo-alert')) {
      var alertEl = document.createElement('div');
      alertEl.id = 'p-combo-alert';
      alertEl.className = 'p-combo-alert';
      alertEl.setAttribute('role', 'alert');
      alertEl.style.display = 'none';
      sizeGroup.parentNode.insertBefore(alertEl, sizeGroup);
    }
    if (sizeGroup && !document.getElementById('p-size-guide-panel')) {
      var guideEl = document.createElement('div');
      guideEl.id = 'p-size-guide-panel';
      guideEl.className = 'size-guide-panel';
      guideEl.style.display = 'none';
      guideEl.addEventListener('click', function (e) {
        var tab = e.target.closest('[data-sg-line]');
        if (!tab) return;
        state.sizeGuideLineId = tab.getAttribute('data-sg-line');
        renderSizeGuide();
      });
      sizeGroup.appendChild(guideEl);
    }
  }

  function renderSizeGuide() {
    ensureHelperDom();
    var btn = document.getElementById('p-size-guide-btn');
    var panel = document.getElementById('p-size-guide-panel');
    if (!panel) return;
    if (btn) btn.setAttribute('aria-expanded', state.sizeGuideOpen ? 'true' : 'false');
    if (!state.sizeGuideOpen) {
      panel.style.display = 'none';
      panel.innerHTML = '';
      return;
    }
    panel.style.display = 'block';
    if (Cart && typeof Cart.renderSizeGuideHtml === 'function') {
      panel.innerHTML = Cart.renderSizeGuideHtml(state.sizeGuideLineId || state.selectedLineId, state.selectedSizeName);
    }
  }

  window.tiwToggleSizeGuide = function () {
    state.sizeGuideOpen = !state.sizeGuideOpen;
    if (state.sizeGuideOpen) state.sizeGuideLineId = state.selectedLineId || 'pf';
    renderSizeGuide();
  };

  window.tiwSelectSizeGuideLine = function (lineId) {
    state.sizeGuideLineId = lineId;
    state.sizeGuideOpen = true;
    renderSizeGuide();
  };

  function buildCurrentCartItem() {
    var v = getActiveVariant();
    if (!v) return null;
    var sizes = getSizesForCombo(v.lineId, v.colorId);
    var sz = sizes[state.sizeIdx] || sizes[0];
    if (!sz || !sz.available) return null;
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
      finished_qty: sz.finished_qty,
      blank_qty: sz.blank_qty,
      made_to_order_enabled: sz.made_to_order_enabled,
    };
  }

  function renderSelectors() {
    ensureHelperDom();
    var v = getActiveVariant();
    state.variantIdx = v ? product.variants.indexOf(v) : -1;
    var currColorId = state.selectedColorId;
    var currLineId = state.selectedLineId;
    var currLineInfo = LINE_INFO[currLineId] || LINE_INFO.pf;
    state.coupon = Cart ? Cart.getCoupon() : state.coupon;

    var cpBanner = document.getElementById('p-coupon-banner');
    if (cpBanner) {
      if (state.coupon && state.coupon.code && Number(state.coupon.discount_pct || 0) > 0) {
        cpBanner.style.display = 'flex';
        cpBanner.innerHTML = '<span>✓ Cupom <strong>' + esc(state.coupon.code) + '</strong> aplicado · ' + Number(state.coupon.discount_pct || 0) + '% OFF nas peças</span>';
      } else {
        cpBanner.style.display = 'none';
        cpBanner.innerHTML = '';
      }
    }

    var colorsSeen = [];
    product.variants.forEach(function (vr) {
      if (colorsSeen.indexOf(vr.colorId) < 0) colorsSeen.push(vr.colorId);
    });

    var colorWrap = document.getElementById('p-color-swatches');
    var colorNameEl = document.getElementById('p-color-name');
    if (colorNameEl) {
      colorNameEl.textContent = getColorDisplayName(currColorId);
    }
    if (colorWrap) {
      colorWrap.innerHTML = colorsSeen.map(function (cid) {
        var meta = COLOR_META[cid] || { label: cid, hex: '#222', border: '#555' };
        var isSel = cid === currColorId;
        var isCompat = product.variants.some(function (vr) { return vr.colorId === cid && vr.lineId === currLineId; });
        var checkCol = cid === 'branco' || cid === 'offwhite' ? '#111' : '#fff';
        var titleTxt = isCompat ? getColorDisplayName(cid) : (getColorDisplayName(cid) + ' (indisponível em ' + currLineInfo.short + ')');
        return '<button type="button" class="swatch-btn ' + (isSel ? 'active ' : '') + (isCompat ? '' : 'unavailable') + '" title="' + esc(titleTxt) + '" aria-label="Cor ' + esc(titleTxt) + '" onclick="tiwSelectColor(\'' + esc(cid) + '\')" style="background:' + meta.hex + ';border-color:' + (isSel ? '#C5A880' : meta.border) + ';">' + (isSel ? '<span style="color:' + checkCol + ';">✓</span>' : '') + '</button>';
      }).join('');
    }

    var linesWrap = document.getElementById('p-line-btns');
    if (linesWrap) {
      var lineOrder = ['pf', 'casca', 'espacoso'];
      linesWrap.innerHTML = lineOrder.map(function (lid) {
        var info = LINE_INFO[lid];
        var exists = product.variants.some(function (vr) { return vr.lineId === lid; });
        if (!exists) return '';
        var isSel = currLineId === lid;
        var isCompat = product.variants.some(function (vr) { return vr.lineId === lid && vr.colorId === currColorId; });
        var label = info.short + (isCompat ? '' : ' · indisp. nesta cor');
        return '<button type="button" class="line-btn ' + (isSel ? 'active ' : '') + (isCompat ? '' : 'unavailable') + '" onclick="tiwSelectLine(\'' + lid + '\')"><span>' + esc(label) + '</span><span class="mono">R$ ' + info.price + '</span></button>';
      }).join('');
    }

    var alertEl = document.getElementById('p-combo-alert');
    var priceEl = document.getElementById('p-price-display');
    var badgeEl = document.getElementById('p-stock-badge');
    var ctaEl = document.getElementById('p-buy-btn');
    var addEl = document.querySelector('.btn-outline-add');
    var sizesWrap = document.getElementById('p-size-btns');

    if (!v) {
      var compatLines = product.variants.filter(function (vr) { return vr.colorId === currColorId; });
      var compatColors = product.variants.filter(function (vr) { return vr.lineId === currLineId; });
      if (alertEl) {
        var fixButtons = compatLines.map(function (vr) {
          var lInf = LINE_INFO[vr.lineId] || LINE_INFO.pf;
          return '<button type="button" class="p-fix-btn" onclick="tiwFixLine(\'' + esc(vr.lineId) + '\')">Usar ' + esc(lInf.short) + ' · R$ ' + lInf.price + '</button>';
        }).concat(compatColors.map(function (vr) {
          return '<button type="button" class="p-fix-btn" onclick="tiwFixColor(\'' + esc(vr.colorId) + '\')">Mudar cor p/ ' + esc(getColorDisplayName(vr.colorId)) + '</button>';
        })).join('');
        alertEl.style.display = 'block';
        alertEl.innerHTML =
          '<div class="p-combo-alert-msg">' + esc(getColorDisplayName(currColorId)) + ' não existe na modelagem ' + esc(currLineInfo.short) + '. Escolha uma combinação disponível:</div>' +
          '<div class="p-combo-actions">' + fixButtons + '</div>';
      }
      if (sizesWrap) {
        sizesWrap.innerHTML = currLineInfo.sizes.map(function (sz) {
          var isSel = sz === state.selectedSizeName;
          return '<button type="button" class="size-btn ' + (isSel ? 'active' : '') + '" disabled>' + esc(sz) + '</button>';
        }).join('');
      }
      if (priceEl) priceEl.innerHTML = '<span class="price-unavail">Combinação indisponível</span>';
      if (badgeEl) {
        badgeEl.className = 'stock-badge stock-3d';
        badgeEl.textContent = '● Combinação indisponível nesta cor e modelagem';
      }
      if (ctaEl) {
        ctaEl.disabled = true;
        ctaEl.textContent = 'ESCOLHA UMA COMBINAÇÃO DISPONÍVEL';
      }
      if (addEl) addEl.disabled = true;
      renderSizeGuide();
      return;
    }

    if (alertEl) {
      alertEl.style.display = 'none';
      alertEl.innerHTML = '';
    }
    if (ctaEl) ctaEl.disabled = false;
    if (addEl) addEl.disabled = false;

    var lineInfo = LINE_INFO[v.lineId] || LINE_INFO.pf;
    var sizes = getSizesForCombo(v.lineId, v.colorId);
    var keptIdx = sizes.findIndex(function (s) { return s.size === state.selectedSizeName; });
    if (keptIdx >= 0) {
      state.sizeIdx = keptIdx;
    } else {
      state.sizeIdx = findBestSizeIdx(sizes);
      state.selectedSizeName = sizes[state.sizeIdx] ? sizes[state.sizeIdx].size : '';
    }
    var activeSize = sizes[state.sizeIdx] || sizes[0];

    if (sizesWrap) {
      sizesWrap.innerHTML = sizes.map(function (sz, i) {
        var isSel = i === state.sizeIdx;
        var isUnavail = state.catalogStatus !== 'loading' && !sz.available;
        var immDot = sz.status === 'PRONTA_ENTREGA' ? '<span class="dot-imm" title="Pronta entrega · Postagem em até 1 dia útil"></span>' : '';
        var sizeCls = 'size-btn' + (isSel ? ' active' : '') + (isUnavail ? ' size-unavail' : '');
        return '<button type="button" class="' + sizeCls + '" onclick="tiwSelectSize(' + i + ')">' + esc(sz.size) + immDot + '</button>';
      }).join('');
    }

    if (priceEl) {
      if (state.coupon && state.coupon.discount_pct > 0) {
        var discPrice = Number(((lineInfo.price * (100 - state.coupon.discount_pct)) / 100).toFixed(2));
        priceEl.innerHTML = '<span class="price-old">R$ ' + lineInfo.price + '</span> <span class="price-now">' + fmtMoney(discPrice) + '</span> <span class="coupon-tag">' + esc(state.coupon.code) + ' -' + state.coupon.discount_pct + '%</span>';
      } else {
        priceEl.innerHTML = '<span class="price-now">R$ ' + lineInfo.price + '</span>';
      }
    }

    if (activeSize && !activeSize.available) {
      var loadOrUnavailLabel = getPostageLabel(activeSize.status);
      if (badgeEl) {
        badgeEl.className = 'stock-badge ' + (activeSize.status === 'CARREGANDO' ? 'stock-pre' : 'stock-unavail');
        badgeEl.textContent = '● ' + loadOrUnavailLabel;
      }
      if (ctaEl) {
        ctaEl.disabled = true;
        ctaEl.textContent = activeSize.status === 'CARREGANDO' ? 'CONSULTANDO ESTOQUE...' : 'INDISPONÍVEL NO MOMENTO';
      }
      if (addEl) addEl.disabled = true;
    } else if (activeSize) {
      var cls = activeSize.status === 'PRONTA_ENTREGA' ? 'stock-imm' : (activeSize.status === 'ENVIO_3_DIAS' || activeSize.status === 'SOB_ENCOMENDA' ? 'stock-3d' : 'stock-pre');
      var postageLabel = getPostageLabel(activeSize.status);
      if (badgeEl) {
        badgeEl.className = 'stock-badge ' + cls;
        badgeEl.textContent = '● ' + postageLabel;
      }
      if (ctaEl) {
        ctaEl.disabled = false;
        ctaEl.textContent = 'COMPRAR · ' + postageLabel.toUpperCase() + ' →';
      }
      if (addEl) addEl.disabled = false;
    }
    renderSizeGuide();
  }

  window.tiwSelectColor = function (colorId) {
    state.userInteracted = true;
    state.selectedColorId = colorId;
    var exact = product.variants.find(function (vr) { return vr.colorId === colorId && vr.lineId === state.selectedLineId; });
    var chosen = exact || product.variants.find(function (vr) { return vr.colorId === colorId && typeof vr.imgFrom === 'number'; });
    if (chosen && typeof chosen.imgFrom === 'number') {
      state.imgIdx = chosen.imgFrom;
      renderGallery();
    }
    renderSelectors();
  };

  window.tiwSelectLine = function (lineId) {
    state.userInteracted = true;
    state.selectedLineId = lineId;
    state.sizeGuideLineId = lineId;
    renderSelectors();
  };

  window.tiwFixLine = function (lineId) {
    window.tiwSelectLine(lineId);
  };

  window.tiwFixColor = function (colorId) {
    window.tiwSelectColor(colorId);
  };

  window.tiwSelectSize = function (idx) {
    var v = getActiveVariant();
    if (!v) return;
    var sizes = getSizesForCombo(v.lineId, v.colorId);
    state.userInteracted = true;
    state.sizeIdx = idx;
    if (sizes[idx]) state.selectedSizeName = sizes[idx].size;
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
    var curItem = buildCurrentCartItem();
    var quoteItems = cartItems.length ? cartItems : (curItem ? [curItem] : [{ sku: 'simulacao_pf_preto_m', qty: 1, price: 139 }]);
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
      var fillCkField = function (id, val) {
        var field = document.getElementById(id);
        if (!field) return;
        var clean = String(val || '').trim();
        var wasAutofilled = field.getAttribute('data-autofilled') === '1';
        if (!field.value.trim() || wasAutofilled) {
          field.value = clean;
          field.setAttribute('data-autofilled', clean ? '1' : '0');
        }
        if (!field._tiwManualTrack) {
          field._tiwManualTrack = true;
          field.addEventListener('input', function () {
            field.setAttribute('data-autofilled', '0');
          });
        }
      };
      fillCkField('ck-street', res.destination.street || '');
      fillCkField('ck-neighborhood', res.destination.neighborhood || '');
      fillCkField('ck-city', res.destination.city || '');
      fillCkField('ck-uf', (res.destination.uf || '').toUpperCase());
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
    if (!getActiveVariant()) {
      showToast('Escolha uma combinação disponível de cor e modelagem.');
      return;
    }
    var item = buildCurrentCartItem();
    if (!item) {
      showToast('Este tamanho está indisponível no momento.');
      return;
    }
    Cart.addItem(item);
    if (typeof Cart.trackEvent === 'function') {
      Cart.trackEvent('add_to_cart', {
        value: item.price,
        items: [{ item_id: item.sku, item_name: item.name, item_variant: item.fit + ' · ' + item.size, price: item.price, quantity: 1 }],
      });
    } else {
      Cart.trackClarity('add_to_cart');
    }
    syncFloatCartCount();
    showToast('✓ Adicionado à sacola · Clique em SACOLA para finalizar');
  };

  window.tiwOpenCheckout = function (addCurrent) {
    var overlay = document.getElementById('ck-overlay');
    if (!overlay || !Cart) return;

    if (addCurrent !== false) {
      if (!getActiveVariant()) {
        showToast('Escolha uma combinação disponível de cor e modelagem.');
        return;
      }
      var item = buildCurrentCartItem();
      if (!item) {
        showToast('Este tamanho está indisponível no momento.');
        return;
      }
      Cart.addItem(item);
      if (typeof Cart.trackEvent === 'function') {
        Cart.trackEvent('add_to_cart', {
          value: item.price,
          items: [{ item_id: item.sku, item_name: item.name, item_variant: item.fit + ' · ' + item.size, price: item.price, quantity: 1 }],
        });
      } else {
        Cart.trackClarity('add_to_cart');
      }
      syncFloatCartCount();
    }
    if (typeof Cart.trackEvent === 'function') {
      var cartTot = Cart.getTotals(0);
      Cart.trackEvent('begin_checkout', { value: cartTot.productsTotal });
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
    var curItem = buildCurrentCartItem();
    var items = Cart ? Cart.getCart() : (curItem ? [curItem] : []);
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
          var itemLeadTxt = (Cart && typeof Cart.getItemCartLeadLabel === 'function')
            ? Cart.getItemCartLeadLabel(it)
            : getPostageLabel(it.status);
          return '<div class="ck-item">' +
            '<div style="flex:1;">' +
              '<div style="font-weight:700;font-size:14px;">' + esc(it.name) + '</div>' +
              '<div class="muted mono" style="margin-top:2px;">' + esc(it.fit) + ' · Tam ' + esc(it.size) + '</div>' +
              '<div class="sand mono" style="font-size:10px;margin-top:2px;">' + esc(itemLeadTxt) + '</div>' +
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
      cpBox.innerHTML = coupon && coupon.code && Number(coupon.discount_pct || 0) > 0
        ? '<div class="coupon-applied"><span>✓ ' + esc(coupon.code) + ' (-' + coupon.discount_pct + '% · ' + esc(coupon.partner_name) + ')</span><button type="button" onclick="tiwRemoveCoupon()">✕</button></div>'
        : '<div style="display:flex;gap:8px;"><input id="ck-coupon-input" type="text" placeholder="Cupom de parceiro (ex: TIW10)" style="flex:1;text-transform:uppercase;font-family:\'JetBrains Mono\',monospace;" /><button type="button" class="btn-light" onclick="tiwApplyCheckoutCoupon()">APLICAR</button></div>';
    }

    var totEl = document.getElementById('ck-totals');
    if (totEl && totals) {
      var leadLines = Cart && typeof Cart.getLeadTimeLines === 'function'
        ? Cart.getLeadTimeLines(items, ship)
        : { postagem: 'Postagem conforme disponibilidade', entrega: 'Entrega calculada após escolher o frete' };
      var totHtml =
        '<div class="tot-row"><span>Subtotal das peças</span><span class="mono">' + fmtMoney(totals.subtotal) + '</span></div>' +
        (totals.discount > 0 ? '<div class="tot-row green"><span>Desconto (' + esc(coupon.code) + ')</span><span class="mono">− ' + fmtMoney(totals.discount) + '</span></div>' : '');

      if (ship) {
        totHtml +=
          '<div class="tot-row sand"><span>Frete (' + esc(ship.company) + ' ' + esc(ship.name) + ')</span><span class="mono">+ ' + fmtMoney(totals.shipping) + '</span></div>' +
          '<div class="tot-row grand"><span>TOTAL DO PEDIDO</span><span class="mono">' + fmtMoney(totals.total) + '</span></div>';
      } else {
        totHtml +=
          '<div class="tot-row"><span>Frete</span><span class="mono">Informe o CEP para calcular</span></div>' +
          '<div class="tot-row grand"><span>' + (totals.discount > 0 ? 'SUBTOTAL COM DESCONTO' : 'SUBTOTAL DAS PEÇAS') + '</span><span class="mono">' + fmtMoney(totals.productsTotal) + '</span></div>';
      }

      totHtml +=
        '<div class="lead-lines">' +
          '<div>' + esc(leadLines.postagem) + '</div>' +
          '<div class="lead-line-sub">' + esc(leadLines.entrega) + '</div>' +
        '</div>';

      totEl.innerHTML = totHtml;
    }
  }

  window.tiwSubmitOrder = async function (e) {
    e.preventDefault();
    if (state.isSubmitting || !Cart) return;

    var btn = document.getElementById('ck-submit-btn');
    var errBox = document.getElementById('ck-error');
    if (errBox) errBox.style.display = 'none';

    var cep = document.getElementById('ck-cep').value.trim();
    var street = document.getElementById('ck-street').value.trim();
    var number = document.getElementById('ck-number').value.trim();
    var complement = document.getElementById('ck-complement').value.trim();
    var neighborhood = document.getElementById('ck-neighborhood').value.trim();
    var city = document.getElementById('ck-city').value.trim();
    var uf = document.getElementById('ck-uf').value.trim().toUpperCase().slice(0, 2);
    var lgpdEl = document.getElementById('ck-lgpd');
    var lgpdAccepted = lgpdEl ? Boolean(lgpdEl.checked) : false;

    if (street.length < 2 || number.length < 1 || neighborhood.length < 2 || city.length < 2 || uf.length !== 2) {
      if (errBox) {
        errBox.textContent = 'Preencha o endereço completo de entrega: rua/logradouro, número (use S/N se não houver), bairro, cidade e UF.';
        errBox.style.display = 'block';
      }
      return;
    }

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
        var cur = buildCurrentCartItem();
        if (cur) {
          Cart.addItem(cur);
          items = Cart.getCart();
        }
      }

      var res = await Cart.submitOrder({
        customer: {
          name: document.getElementById('ck-name').value.trim(),
          cpf: document.getElementById('ck-cpf').value.trim(),
          email: document.getElementById('ck-email').value.trim(),
          phone: document.getElementById('ck-phone').value.trim(),
          cep: cep,
          street: street,
          number: number,
          complement: complement,
          neighborhood: neighborhood,
          city: city,
          uf: uf,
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

  function applyUrlSelectionParams() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var urlCor = String(params.get('cor') || params.get('color') || '').trim().toLowerCase();
      var urlLinha = String(params.get('linha') || params.get('line') || '').trim().toLowerCase();
      if (urlCor && product.variants.some(function (vr) { return vr.colorId === urlCor; })) {
        state.userInteracted = true;
        state.selectedColorId = urlCor;
        var exact = urlLinha
          ? product.variants.find(function (vr) { return vr.colorId === urlCor && vr.lineId === urlLinha; })
          : null;
        var chosen = exact || product.variants.find(function (vr) { return vr.colorId === urlCor; });
        if (chosen) {
          state.selectedLineId = chosen.lineId;
          state.sizeGuideLineId = chosen.lineId;
          if (typeof chosen.imgFrom === 'number') state.imgIdx = chosen.imgFrom;
        }
      } else if (urlLinha && product.variants.some(function (vr) { return vr.lineId === urlLinha; })) {
        state.userInteracted = true;
        state.selectedLineId = urlLinha;
        state.sizeGuideLineId = urlLinha;
        var chosenL = product.variants.find(function (vr) { return vr.lineId === urlLinha; });
        if (chosenL) {
          state.selectedColorId = chosenL.colorId;
          if (typeof chosenL.imgFrom === 'number') state.imgIdx = chosenL.imgFrom;
        }
      }
      return Boolean(params.get('cupom') || params.get('ref') || params.get('coupon'));
    } catch (e) {
      return false;
    }
  }

  /* ================= INIT ================= */
  async function init() {
    var hasUrlCoupon = applyUrlSelectionParams();
    renderGallery();
    syncFloatCartCount();
    renderSelectors();

    if (Cart) {
      if (typeof Cart.trackEvent === 'function') {
        var initV = getActiveVariant() || firstVariant;
        var initInfo = LINE_INFO[initV.lineId] || LINE_INFO.pf;
        Cart.trackEvent('view_item', {
          value: initInfo.price,
          items: [{ item_id: product.id, item_name: product.name, price: initInfo.price }],
        });
      }
      Cart.initCouponFromUrl().then(function (res) {
        state.coupon = Cart.getCoupon();
        renderSelectors();
        renderCheckoutSummary();
        if (hasUrlCoupon && res && res.ok && res.coupon && Number(res.coupon.discount_pct || 0) > 0) {
          showToast('✓ Cupom ' + res.coupon.code + ' aplicado (-' + res.coupon.discount_pct + '% nas peças)!');
        }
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
      var data = await resp.json().catch(function () { return null; });
      if (resp.ok && data && data.success && data.inventory_verified === true && Array.isArray(data.products)) {
        state.catalogStatus = 'ready';
        state.catalogProduct = data.products.find(function (p) { return p.id === product.id; }) || null;
        if (state.catalogProduct && !state.userInteracted) {
          var pickVariant = function (predicate) {
            for (var vi = 0; vi < product.variants.length; vi++) {
              var vr = product.variants[vi];
              var sizes = getSizesForCombo(vr.lineId, vr.colorId);
              var idx = sizes.findIndex(predicate);
              if (idx >= 0) {
                state.variantIdx = vi;
                state.selectedColorId = vr.colorId;
                state.selectedLineId = vr.lineId;
                state.sizeGuideLineId = vr.lineId;
                state.sizeIdx = idx;
                state.selectedSizeName = sizes[idx].size;
                if (typeof vr.imgFrom === 'number') {
                  state.imgIdx = vr.imgFrom;
                  renderGallery();
                }
                return true;
              }
            }
            return false;
          };
          if (!pickVariant(function (s) { return s.status === 'PRONTA_ENTREGA'; })) {
            pickVariant(function (s) { return Boolean(s.available); });
          }
        }
      } else {
        state.catalogStatus = 'error';
        state.catalogProduct = null;
      }
    } catch (e) {
      state.catalogStatus = 'error';
      state.catalogProduct = null;
    }
    renderSelectors();
  }

  init();
})();
