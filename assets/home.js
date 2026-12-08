// TiwShirts — Motor Estático da Home (/): Zero support.js, Carrinho Persistente TiwCart e Checkout Unificado InfinitePay
(function (global) {
  'use strict';

  var Cart = global.TiwCart;
  if (!Cart) return;

  var LINE_INFO = {
    pf: { name: 'Clássica 30.1', price: 'R$ 139' },
    casca: { name: 'OverHeavy 220g', price: 'R$ 179' },
    espacoso: { name: 'OverLight G1-G3', price: 'R$ 179' },
  };

  var LOOKS_DATA = [
    {
      id: 'maconheiro',
      slug: 'maconheiro',
      name: 'Maconheiro',
      tagRight: 'ESTAMPA AUTORAL · REAPROPRIAÇÃO NO PEITO',
      thumb: 'assets/maconheiro-1.jpeg',
      desc: 'A palavra que usaram pra apontar o dedo agora vai estampada no peito, sem pedir licença e sem baixar o tom. Tipografia frontal limpa aplicada na barra da peça pra sustentar o peso do nome no dia a dia.',
      images: ['assets/maconheiro-1.jpeg', 'assets/maconheiro-2.jpeg', 'assets/maconheiro-8.jpeg', 'assets/maconheiro-9.jpeg'],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Preta (P ao GG)' },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Preta (P ao GG)' },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Preta (G1 ao G3)' },
      ],
    },
    {
      id: 'legaliza',
      slug: 'legaliza-pra-pobre-tambem',
      name: 'Legaliza Pra Pobre Também',
      tagRight: 'ESTAMPA AUTORAL · MANIFESTO SOCIAL',
      thumb: 'assets/legaliza-1.jpeg',
      thumb2: 'assets/legaliza-offwhite-verde.jpg',
      desc: 'Se a lei só funciona pra quem pode pagar receita cara e importação, o nome disso não é avanço. É privilégio. Uma frase direta de enfrentamento político estampada no centro do peito — agora em Preta e Verde Militar com estampa branca, ou Off-White com estampa verde.',
      images: [
        'assets/legaliza-1.jpeg',
        'assets/legaliza-2.jpeg',
        'assets/legaliza-7.jpeg',
        'assets/legaliza-8.jpeg',
        'assets/legaliza-9.jpeg',
        'assets/legaliza-10.jpeg',
        'assets/legaliza-verde-1.jpg',
        'assets/legaliza-verde-2.jpg',
        'assets/legaliza-offwhite-verde.jpg',
        'assets/legaliza-offwhite-2.jpg',
        'assets/legaliza-offwhite-real.jpg',
      ],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Preta (P ao GG)', imgFrom: 0 },
        { lineId: 'pf', colorId: 'verde-militar', price: 'R$ 139', fit: 'Linha Clássica 30.1 Verde Militar (P ao GG)', imgFrom: 6 },
        { lineId: 'pf', colorId: 'offwhite', price: 'R$ 139', fit: 'Linha Clássica 30.1 Off-White (P ao GG)', imgFrom: 8 },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Preta (P ao GG)', imgFrom: 0 },
        { lineId: 'casca', colorId: 'verde-militar', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Verde Militar (P ao GG)', imgFrom: 6 },
        { lineId: 'casca', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Off-White (P ao GG)', imgFrom: 8 },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Preta (G1 ao G3)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'verde-militar', price: 'R$ 179', fit: 'Linha OverLight Extra G Verde Militar (G1 ao G3)', imgFrom: 6 },
        { lineId: 'espacoso', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverLight Extra G Off-White (G1 ao G3)', imgFrom: 8 },
      ],
    },
    {
      id: 'justdoobit',
      slug: 'just-doob-it',
      name: 'Just Doob It',
      tagRight: 'ESTAMPA AUTORAL · SÁTIRA DE RUA',
      thumb: 'assets/justdoobit-black-1.jpeg',
      thumb2: 'assets/justdoobit-white-1.jpeg',
      wide: true,
      desc: 'Ícone da cultura de rua reinterpretado no traço autoral da TiwShirts. Sem discurso longo: quem conhece a referência do slogan e da fumaça pega a ironia no primeiro olhar.',
      images: ['assets/justdoobit-black-1.jpeg', 'assets/justdoobit-black-2.jpeg', 'assets/justdoobit-black-focus.jpeg', 'assets/justdoobit-black-8.jpeg', 'assets/justdoobit-black-9.jpeg', 'assets/justdoobit-white-1.jpeg', 'assets/justdoobit-white-2.jpeg', 'assets/justdoobit-white-7.jpeg', 'assets/justdoobit-white-8.jpeg'],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Preta (P ao GG)', imgFrom: 0 },
        { lineId: 'pf', colorId: 'branco', price: 'R$ 139', fit: 'Linha Clássica 30.1 Branca (P ao GG)', imgFrom: 5 },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Preta (P ao GG)', imgFrom: 0 },
        { lineId: 'casca', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Off-White (P ao GG)', imgFrom: 5 },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Preta (G1 ao G3)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'branco', price: 'R$ 179', fit: 'Linha OverLight Extra G Branca (G1 ao G3)', imgFrom: 5 },
        { lineId: 'espacoso', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverLight Extra G Off-White (G1 ao G3)', imgFrom: 5 },
      ],
    },
    {
      id: 'salvavidas',
      slug: 'maconha-salva-vidas',
      name: 'Maconha Salva Vidas',
      tagRight: 'ESTAMPA AUTORAL · SAÚDE E REALIDADE',
      thumb: 'assets/maconhasalvavidas-1.jpeg',
      desc: 'Fato clínico e rotina real de milhares de famílias que não cabem mais debaixo do tapete. Arte central com contraste verde-limão pra defender em voz alta o acesso à saúde que o preconceito tenta esconder.',
      images: ['assets/maconhasalvavidas-1.jpeg', 'assets/maconhasalvavidas-2.jpeg', 'assets/maconhasalvavidas-3.jpeg', 'assets/maconhasalvavidas-4.jpeg', 'assets/maconhasalvavidas-5.jpeg', 'assets/maconhasalvavidas-6.jpeg', 'assets/maconhasalvavidas-7.jpeg', 'assets/maconhasalvavidas-black-1.jpeg', 'assets/maconhasalvavidas-black-6.jpeg', 'assets/maconhasalvavidas-black-7.jpeg', 'assets/maconhasalvavidas-black-8.jpeg', 'assets/maconhasalvavidas-black-full.png'],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Preta (P ao GG)', imgFrom: 7 },
        { lineId: 'pf', colorId: 'branco', price: 'R$ 139', fit: 'Linha Clássica 30.1 Branca (P ao GG)', imgFrom: 0 },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Preta (P ao GG)', imgFrom: 7 },
        { lineId: 'casca', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Off-White (P ao GG)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Preta (G1 ao G3)', imgFrom: 7 },
        { lineId: 'espacoso', colorId: 'branco', price: 'R$ 179', fit: 'Linha OverLight Extra G Branca (G1 ao G3)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverLight Extra G Off-White (G1 ao G3)', imgFrom: 0 },
      ],
    },
    {
      id: 'tricomas',
      slug: 'eu-amo-tricomas',
      name: 'Eu Amo Tricomas',
      tagRight: 'ESTAMPA AUTORAL · BOTÂNICA NA LUPA',
      thumb: 'assets/tricomas-purple-1.jpeg',
      thumb2: 'assets/tricomas-sourdiesel-1.jpeg',
      wide: true,
      desc: 'Onde mora a química real da planta: terpenos, canabinoides e resina vistos na lupa. Uma celebração botânica em três paletas ligadas a genéticas clássicas (Purple Haze, Sour Diesel e OG Kush).',
      images: ['assets/tricomas-purple-1.jpeg', 'assets/tricomas-purple-2.jpeg', 'assets/tricomas-purple-5.jpeg', 'assets/tricomas-purple-6.jpeg', 'assets/tricomas-sourdiesel-1.jpeg', 'assets/tricomas-sourdiesel-2.jpeg', 'assets/tricomas-sourdiesel-5.jpeg', 'assets/tricomas-sourdiesel-6.jpeg', 'assets/tricomas-ogkush-1.jpeg', 'assets/tricomas-ogkush-2.jpeg', 'assets/tricomas-ogkush-5.jpeg', 'assets/tricomas-ogkush-6.jpeg'],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Purple Haze (Preta)', imgFrom: 0 },
        { lineId: 'pf', colorId: 'azul-marinho', price: 'R$ 139', fit: 'Linha Clássica 30.1 Sour Diesel (Azul Marinho)', imgFrom: 4 },
        { lineId: 'pf', colorId: 'offwhite', price: 'R$ 139', fit: 'Linha Clássica 30.1 OG Kush (Off-White)', imgFrom: 8 },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy 220g Purple Haze (Preta)', imgFrom: 0 },
        { lineId: 'casca', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverHeavy 220g OG Kush (Off-White)', imgFrom: 8 },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Purple Haze (Preta)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverLight Extra G OG Kush (Off-White)', imgFrom: 8 },
      ],
    },
    {
      id: 'sugiro',
      slug: 'sugiro-maconha',
      name: 'Sugiro Maconha (se informar sobre)',
      tagRight: 'ESTAMPA AUTORAL · DUPLA LEITURA',
      thumb: 'assets/sugiromaconha-1.jpeg',
      thumb2: 'assets/sugiromaconha-2.jpeg',
      desc: 'Menos pânico moral e mais leitura. A brincadeira tipográfica em dois tempos chama o olhar de longe e entrega o recado de perto pra quem ainda julga sem ter lido uma linha.',
      images: ['assets/sugiromaconha-1.jpeg', 'assets/sugiromaconha-2.jpeg', 'assets/sugiromaconha-6.jpeg', 'assets/sugiromaconha-7.jpeg'],
      variants: [
        { lineId: 'pf', colorId: 'preto', price: 'R$ 139', fit: 'Linha Clássica 30.1 Preta (P ao GG)' },
        { lineId: 'casca', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Preta (P ao GG)' },
        { lineId: 'espacoso', colorId: 'preto', price: 'R$ 179', fit: 'Linha OverLight Extra G Preta (G1 ao G3)' },
      ],
    },
    {
      id: 'medicina',
      slug: 'medicina-ancestral',
      name: 'Medicina Ancestral',
      tagRight: 'ESTAMPA AUTORAL · SABER TRADICIONAL',
      thumb: 'assets/medicinaancestral-1.jpeg',
      thumb2: 'assets/medicinaancestral-2.jpeg',
      desc: 'Séculos de conhecimento botânico e uso tradicional não apagam por decreto. Arte autoral em preto e vermelho que lembra de onde essa história vem antes da proibição moderna.',
      images: ['assets/medicinaancestral-1.jpeg', 'assets/medicinaancestral-2.jpeg', 'assets/medicinaancestral-7.jpeg', 'assets/medicinaancestral-8.jpeg', 'assets/medicinaancestral-9.jpeg', 'assets/medicinaancestral-10.jpeg'],
      variants: [
        { lineId: 'pf', colorId: 'branco', price: 'R$ 139', fit: 'Linha Clássica 30.1 Branca (P ao GG)', imgFrom: 0 },
        { lineId: 'casca', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverHeavy Suedine 220g Off-White (P ao GG)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'branco', price: 'R$ 179', fit: 'Linha OverLight Extra G Branca (G1 ao G3)', imgFrom: 0 },
        { lineId: 'espacoso', colorId: 'offwhite', price: 'R$ 179', fit: 'Linha OverLight Extra G Off-White (G1 ao G3)', imgFrom: 0 },
      ],
    },
  ];

  var state = {
    catalogById: {},
    catalogStatus: 'loading',
    modalOpen: false,
    activeLookId: 'maconheiro',
    activeImageIdx: 0,
    selectedColorId: 'preto',
    selectedLineId: 'pf',
    selectedSizeName: 'M',
    variantIdx: 0,
    selectedSizeIdx: 0,
    sizeGuideOpen: false,
    sizeGuideLineId: 'pf',
    userInteracted: false,
    shareCopied: false,
    cartOpen: false,
    b2bOpen: false,
    isSubmittingCheckout: false,
    isSubmittingB2B: false,
    shippingOptions: [],
    selectedShippingIdx: 0,
    shippingLoading: false,
    shippingError: '',
    shippingDestination: null,
    lastQuotedCep: '',
    couponError: '',
    couponLoading: false,
    checkoutError: '',
    checkoutOrder: null,
  };

  var esc = Cart.escapeHtml;
  var fmtPrice = Cart.fmtPrice;
  var heroInView = true;
  var heroPlayTimer = null;

  function el(id) { return document.getElementById(id); }

  function anyOverlayOpen() {
    return state.modalOpen || state.cartOpen || state.b2bOpen;
  }

  function syncHeroVideo() {
    var v = el('hero-video');
    if (!v) return;
    if (heroPlayTimer) {
      clearTimeout(heroPlayTimer);
      heroPlayTimer = null;
    }
    if (anyOverlayOpen() || !heroInView) {
      if (!v.paused) v.pause();
      return;
    }
    var reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var saveData = navigator.connection && navigator.connection.saveData;
    if (reduceMotion || saveData) return;

    heroPlayTimer = setTimeout(function () {
      if (heroInView && !anyOverlayOpen()) {
        var p = v.play();
        if (p && p.catch) p.catch(function () {});
      }
    }, 150);
  }

  function initHeroVideo() {
    var v = el('hero-video');
    if (!v) return;
    var reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var saveData = navigator.connection && navigator.connection.saveData;
    if (reduceMotion || saveData) return;
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.volume = 0;

    if (typeof global.requestIdleCallback === 'function') {
      global.requestIdleCallback(syncHeroVideo, { timeout: 600 });
    } else {
      setTimeout(syncHeroVideo, 350);
    }

    if (typeof IntersectionObserver === 'function') {
      var obs = new IntersectionObserver(function (entries) {
        heroInView = Boolean(entries[0] && entries[0].isIntersecting);
        syncHeroVideo();
      }, { threshold: 0.05 });
      obs.observe(v);
    }
  }

  function getColorInfoMap(active) {
    var isTricomas = active && active.id === 'tricomas';
    return {
      preto: { name: isTricomas ? 'Purple Haze (Preto)' : 'Preto', hex: isTricomas ? '#191424' : '#141414', border: 'rgba(255,255,255,0.28)', check: '#F5F5F5' },
      branco: { name: 'Branco', hex: '#F8F8F8', border: 'rgba(255,255,255,0.45)', check: '#141414' },
      offwhite: { name: isTricomas ? 'OG Kush (Off-White)' : 'Off-White', hex: '#E8E4DA', border: 'rgba(197,168,128,0.55)', check: '#141414' },
      'verde-militar': { name: 'Verde Militar', hex: '#264230', border: 'rgba(134,239,172,0.42)', check: '#F5F5F5' },
      'azul-marinho': { name: 'Sour Diesel (Azul Marinho)', hex: '#1A2536', border: 'rgba(147,197,253,0.45)', check: '#F5F5F5' },
    };
  }

  function getColorDisplayName(active, colorId) {
    var map = getColorInfoMap(active);
    return map[colorId] ? map[colorId].name : colorId;
  }

  function getSizesForCombo(lookId, lineId, colorId) {
    var lId = lineId || 'pf';
    var cId = colorId || 'preto';
    var bp = state.catalogStatus === 'ready' ? state.catalogById[lookId] : null;
    var bOpt = bp && Array.isArray(bp.options)
      ? bp.options.find(function (o) { return o.line_id === lId && o.color_id === cId; })
      : null;
    if (bOpt && Array.isArray(bOpt.sizes) && bOpt.sizes.length) {
      return bOpt.sizes.map(function (s) {
        var st = String(s.status || 'INDISPONIVEL');
        var available = typeof s.available === 'boolean'
          ? s.available
          : (st === 'PRONTA_ENTREGA' || st === 'ENVIO_3_DIAS' || st === 'PRE_COMPRA' || st === 'SOB_ENCOMENDA');
        return {
          sku: s.sku,
          size: s.size,
          status: st,
          available: available,
          finished_qty: typeof s.finished_qty === 'number' ? s.finished_qty : null,
          blank_qty: typeof s.blank_qty === 'number' ? s.blank_qty : 0,
          made_to_order_enabled: typeof s.made_to_order_enabled === 'boolean' ? s.made_to_order_enabled : undefined,
          label: '● ' + Cart.getItemPostageLabel(st),
          lead: available ? (s.lead || null) : null,
        };
      });
    }

    var sizeList = lId === 'espacoso' ? ['G1', 'G2', 'G3'] : ['P', 'M', 'G', 'GG'];
    var fallbackStatus = state.catalogStatus === 'loading' ? 'CARREGANDO' : 'INDISPONIVEL';
    return sizeList.map(function (sz) {
      var sku = lookId + '_' + lId + '_' + cId + '_' + sz.toLowerCase();
      return {
        sku: sku,
        size: sz,
        status: fallbackStatus,
        available: false,
        label: '● ' + Cart.getItemPostageLabel(fallbackStatus),
        lead: null,
      };
    });
  }

  function getActiveVariant(active) {
    if (!active || !Array.isArray(active.variants)) return null;
    return active.variants.find(function (v) {
      return (v.colorId || 'preto') === state.selectedColorId && (v.lineId || 'pf') === state.selectedLineId;
    }) || null;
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

  /* ===== MODAL PRODUTO ===== */
  function openLook(lookId, opts) {
    var look = LOOKS_DATA.find(function (l) { return l.id === lookId; }) || LOOKS_DATA[0];
    var bestVarIdx = 0;
    var bestSizeIdx = 0;
    var foundImm = false;
    var reqColor = opts && opts.colorId ? String(opts.colorId).toLowerCase() : '';
    var reqLine = opts && opts.lineId ? String(opts.lineId).toLowerCase() : '';
    var forcedMatch = null;

    if (reqColor || reqLine) {
      forcedMatch = (reqColor && reqLine
        ? look.variants.find(function (v) { return v.colorId === reqColor && v.lineId === reqLine; })
        : null) ||
        (reqColor ? look.variants.find(function (v) { return v.colorId === reqColor; }) : null) ||
        (reqLine ? look.variants.find(function (v) { return v.lineId === reqLine; }) : null);
    }

    if (forcedMatch) {
      bestVarIdx = look.variants.indexOf(forcedMatch);
      bestSizeIdx = findBestSizeIdx(getSizesForCombo(look.id, forcedMatch.lineId || 'pf', forcedMatch.colorId || 'preto'));
    } else {
      for (var vi = 0; vi < look.variants.length; vi++) {
        var vr = look.variants[vi];
        var szs = getSizesForCombo(look.id, vr.lineId || 'pf', vr.colorId || 'preto');
        var imm = szs.findIndex(function (s) { return s.status === 'PRONTA_ENTREGA'; });
        if (imm >= 0) {
          bestVarIdx = vi;
          bestSizeIdx = imm;
          foundImm = true;
          break;
        }
      }
      if (!foundImm) {
        var firstV = look.variants[0] || { lineId: 'pf', colorId: 'preto' };
        bestSizeIdx = findBestSizeIdx(getSizesForCombo(look.id, firstV.lineId || 'pf', firstV.colorId || 'preto'));
      }
    }

    var vObj = look.variants[bestVarIdx] || look.variants[0];
    var initSizes = getSizesForCombo(look.id, vObj.lineId || 'pf', vObj.colorId || 'preto');
    state.modalOpen = true;
    state.activeLookId = look.id;
    state.variantIdx = bestVarIdx;
    state.selectedColorId = vObj.colorId || 'preto';
    state.selectedLineId = vObj.lineId || 'pf';
    state.selectedSizeIdx = bestSizeIdx;
    state.selectedSizeName = (initSizes[bestSizeIdx] && initSizes[bestSizeIdx].size) || (initSizes[0] && initSizes[0].size) || 'M';
    state.activeImageIdx = vObj.imgFrom || 0;
    state.sizeGuideOpen = false;
    state.sizeGuideLineId = state.selectedLineId;
    state.userInteracted = Boolean(forcedMatch);
    state.shareCopied = false;

    if (typeof Cart.trackEvent === 'function') {
      Cart.trackEvent('view_item', {
        value: parseFloat(String(vObj.price || '139').replace(/[^0-9,]/g, '').replace(',', '.')) || 139,
        items: [{ item_id: look.id, item_name: look.name }],
      });
    } else {
      Cart.trackClarity('view_product');
    }
    renderProductModal();
    el('product-modal').classList.add('open');
    syncHeroVideo();
  }

  function closeProductModal() {
    state.modalOpen = false;
    state.shareCopied = false;
    state.sizeGuideOpen = false;
    el('product-modal').classList.remove('open');
    syncHeroVideo();
  }

  function renderSizeGuideInModal() {
    var btn = el('pm-size-guide-btn');
    var panel = el('pm-size-guide-panel');
    if (!panel) return;
    if (btn) btn.setAttribute('aria-expanded', state.sizeGuideOpen ? 'true' : 'false');
    if (!state.sizeGuideOpen) {
      panel.style.display = 'none';
      panel.innerHTML = '';
      return;
    }
    panel.style.display = 'block';
    panel.innerHTML = Cart.renderSizeGuideHtml(state.sizeGuideLineId || state.selectedLineId, state.selectedSizeName);
  }

  function renderProductModal() {
    var active = LOOKS_DATA.find(function (l) { return l.id === state.activeLookId; }) || LOOKS_DATA[0];
    var variant = getActiveVariant(active);
    var vIdx = variant ? active.variants.indexOf(variant) : -1;
    state.variantIdx = vIdx;
    var imgs = active.images || [];
    state.activeImageIdx = ((state.activeImageIdx % imgs.length) + imgs.length) % imgs.length;

    el('pm-main-img').src = imgs[state.activeImageIdx] || active.thumb;
    el('pm-main-img').alt = active.name;
    el('pm-counter').textContent = (state.activeImageIdx + 1) + ' / ' + imgs.length;
    el('pm-title').textContent = active.name;
    el('pm-desc').textContent = active.desc;
    el('pm-price').textContent = variant ? variant.price : 'Indisponível';
    el('pm-full-link').href = '/camiseta/' + active.slug;
    el('pm-share-btn').textContent = state.shareCopied ? '✓ LINK COPIADO' : '↗ COMPARTILHAR';

    el('pm-thumbs').innerHTML = imgs.map(function (src, ii) {
      var actCls = ii === state.activeImageIdx ? ' active' : '';
      return '<button type="button" class="pm-thumb-btn' + actCls + '" data-pm-img="' + ii + '" aria-label="Ver foto ' + (ii + 1) + ' de ' + esc(active.name) + '"><img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" /></button>';
    }).join('');

    var currColorId = state.selectedColorId;
    var currLineId = state.selectedLineId;
    var COLOR_INFO = getColorInfoMap(active);
    var currLineInfo = LINE_INFO[currLineId] || { name: currLineId };

    var uniqueColors = [];
    active.variants.forEach(function (v) {
      var c = v.colorId || 'preto';
      if (uniqueColors.indexOf(c) < 0) uniqueColors.push(c);
    });
    el('pm-color-name').textContent = getColorDisplayName(active, currColorId).toUpperCase();
    el('pm-swatches').innerHTML = uniqueColors.map(function (cId) {
      var info = COLOR_INFO[cId] || { name: cId, hex: '#333', border: 'rgba(255,255,255,0.2)', check: '#FFF' };
      var isSel = cId === currColorId;
      var isCompat = active.variants.some(function (v) { return (v.colorId || 'preto') === cId && (v.lineId || 'pf') === currLineId; });
      var style = 'background:' + info.hex + ';border:' + (isSel ? '2px solid #C5A880' : '1px solid ' + info.border) + ';color:' + info.check + ';box-shadow:' + (isSel ? '0 0 0 2px #080808,0 0 0 3px #C5A880' : 'none') + ';';
      var titleTxt = isCompat ? info.name : (info.name + ' (indisponível em ' + currLineInfo.name + ')');
      return '<button type="button" class="pm-swatch' + (isCompat ? '' : ' unavailable') + (isSel ? ' active' : '') + '" data-pm-color="' + esc(cId) + '" title="' + esc(titleTxt) + '" aria-label="Cor ' + esc(titleTxt) + '" style="' + style + '">' + (isSel ? '✓' : '') + '</button>';
    }).join('');

    var uniqueLines = [];
    active.variants.forEach(function (v) {
      var l = v.lineId || 'pf';
      if (uniqueLines.indexOf(l) < 0) uniqueLines.push(l);
    });
    el('pm-lines').innerHTML = uniqueLines.map(function (lId) {
      var info = LINE_INFO[lId] || { name: lId, price: 'R$ 139' };
      var isCompat = active.variants.some(function (v) { return (v.lineId || 'pf') === lId && (v.colorId || 'preto') === currColorId; });
      var txt = info.name + ' · ' + info.price + (isCompat ? '' : ' (indisp. nesta cor)');
      return '<button type="button" class="pm-line-btn' + (lId === currLineId ? ' active' : '') + (isCompat ? '' : ' unavailable') + '" data-pm-line="' + esc(lId) + '">' + esc(txt) + '</button>';
    }).join('');

    var alertEl = el('pm-combo-alert');
    var addBtn = el('pm-add-btn');
    var bagBtn = el('pm-bag-btn');

    if (!variant) {
      var compatLines = active.variants.filter(function (v) { return (v.colorId || 'preto') === currColorId; });
      var compatColors = active.variants.filter(function (v) { return (v.lineId || 'pf') === currLineId; });
      if (alertEl) {
        var fixButtons = compatLines.map(function (v) {
          var lInf = LINE_INFO[v.lineId] || { name: v.lineId };
          return '<button type="button" class="pm-fix-btn" data-pm-fix-line="' + esc(v.lineId) + '">Usar ' + esc(lInf.name) + ' · ' + esc(v.price) + '</button>';
        }).concat(compatColors.map(function (v) {
          return '<button type="button" class="pm-fix-btn" data-pm-fix-color="' + esc(v.colorId) + '">Mudar cor p/ ' + esc(getColorDisplayName(active, v.colorId)) + '</button>';
        })).join('');
        alertEl.style.display = 'block';
        alertEl.innerHTML =
          '<div class="pm-combo-alert-msg">' + esc(getColorDisplayName(active, currColorId)) + ' não existe na modelagem ' + esc(currLineInfo.name) + '. Escolha uma combinação disponível:</div>' +
          '<div class="pm-combo-actions">' + fixButtons + '</div>';
      }

      var fallbackSizeList = currLineId === 'espacoso' ? ['G1', 'G2', 'G3'] : ['P', 'M', 'G', 'GG'];
      el('pm-sizes').innerHTML = fallbackSizeList.map(function (sz) {
        var isSel = sz === state.selectedSizeName;
        return '<button type="button" class="pm-size-btn' + (isSel ? ' active' : '') + '" disabled>' + esc(sz) + '</button>';
      }).join('');

      el('pm-status-badge').className = 'pm-status-badge d3';
      el('pm-status-badge').textContent = '● Combinação indisponível nesta cor e modelagem';
      if (addBtn) {
        addBtn.disabled = true;
        addBtn.textContent = 'ESCOLHA UMA COMBINAÇÃO DISPONÍVEL';
      }
      if (bagBtn) {
        bagBtn.disabled = true;
        bagBtn.textContent = '+ ADICIONAR AO CARRINHO';
      }
      renderSizeGuideInModal();
      renderShippingSection('pm');
      return;
    }

    if (alertEl) {
      alertEl.style.display = 'none';
      alertEl.innerHTML = '';
    }
    if (addBtn) addBtn.disabled = false;
    if (bagBtn) bagBtn.disabled = false;

    var sizes = getSizesForCombo(active.id, variant.lineId, variant.colorId);
    var keptIdx = sizes.findIndex(function (s) { return s.size === state.selectedSizeName; });
    if (keptIdx >= 0) {
      state.selectedSizeIdx = keptIdx;
    } else {
      state.selectedSizeIdx = findBestSizeIdx(sizes);
      state.selectedSizeName = sizes[state.selectedSizeIdx] ? sizes[state.selectedSizeIdx].size : '';
    }
    var selectedSize = sizes[state.selectedSizeIdx] || sizes[0];

    el('pm-sizes').innerHTML = sizes.map(function (s, si) {
      var isImm = s.status === 'PRONTA_ENTREGA';
      var isUnavail = state.catalogStatus !== 'loading' && !s.available;
      var cls = 'pm-size-btn' + (isImm ? ' imm' : '') + (isUnavail ? ' unavail' : '') + (si === state.selectedSizeIdx ? ' active' : '');
      return '<button type="button" class="' + cls + '" data-pm-size="' + si + '" data-pm-size-name="' + esc(s.size) + '">' + esc(s.size) + '</button>';
    }).join('');

    if (selectedSize) {
      var postageLabel = Cart.getItemPostageLabel(selectedSize.status);
      if (!selectedSize.available) {
        el('pm-status-badge').className = 'pm-status-badge ' + (selectedSize.status === 'CARREGANDO' ? 'pre' : 'unavail');
        el('pm-status-badge').textContent = '● ' + postageLabel;
        if (addBtn) {
          addBtn.disabled = true;
          addBtn.textContent = selectedSize.status === 'CARREGANDO' ? 'CONSULTANDO ESTOQUE...' : 'INDISPONÍVEL NO MOMENTO';
        }
        if (bagBtn) {
          bagBtn.disabled = true;
          bagBtn.textContent = '+ ADICIONAR AO CARRINHO';
        }
      } else {
        var stCls = selectedSize.status === 'PRONTA_ENTREGA' ? 'imm' : (selectedSize.status === 'ENVIO_3_DIAS' || selectedSize.status === 'SOB_ENCOMENDA' ? 'd3' : 'pre');
        el('pm-status-badge').className = 'pm-status-badge ' + stCls;
        el('pm-status-badge').textContent = '● ' + postageLabel;
        if (addBtn) {
          addBtn.disabled = false;
          addBtn.textContent = 'COMPRAR AGORA · ' + postageLabel.toUpperCase() + ' →';
        }
        if (bagBtn) {
          bagBtn.disabled = false;
          bagBtn.textContent = '+ ADICIONAR AO CARRINHO';
        }
      }
    }

    renderSizeGuideInModal();
    renderShippingSection('pm');
  }

  function renderShippingSection(prefix) {
    var listEl = el(prefix + '-ship-results');
    var errEl = el(prefix + '-ship-error');
    var btnEl = el(prefix + '-ship-btn');
    var destEl = el(prefix + '-ship-dest');
    if (btnEl) btnEl.textContent = state.shippingLoading ? 'COTANDO...' : (prefix === 'pm' ? 'CALCULAR' : 'CALCULAR FRETE');
    if (destEl) {
      destEl.textContent = state.shippingDestination && state.shippingDestination.city
        ? (state.shippingDestination.city + '/' + (state.shippingDestination.uf || ''))
        : 'MELHOR ENVIO';
    }
    if (errEl) {
      errEl.style.display = state.shippingError ? 'block' : 'none';
      errEl.textContent = state.shippingError || '';
    }
    if (listEl) {
      if (!state.shippingOptions.length) {
        listEl.innerHTML = '';
      } else {
        listEl.innerHTML = state.shippingOptions.map(function (opt, idx) {
          var isSel = idx === state.selectedShippingIdx;
          return '<button type="button" class="ship-opt-btn' + (isSel ? ' active' : '') + '" data-ship-idx="' + idx + '">' +
            '<span>' + (isSel ? '● ' : '○ ') + esc(opt.company + ' ' + opt.name + ' · até ' + opt.delivery_days + 'd úteis') + '</span>' +
            '<strong>' + esc(fmtPrice(opt.price)) + '</strong>' +
            '</button>';
        }).join('');
      }
    }
  }

  async function runShippingQuote(rawCep) {
    var cleanCep = String(rawCep || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) {
      state.shippingError = 'Digite um CEP válido com 8 números.';
      state.shippingOptions = [];
      renderShippingSection('pm');
      renderCartDrawer();
      return null;
    }
    var pmCep = el('modal-cep-input');
    var cartCep = el('cart-cep');
    if (pmCep && !pmCep.value) pmCep.value = cleanCep;
    if (cartCep && !cartCep.value) cartCep.value = cleanCep;

    state.lastQuotedCep = cleanCep;
    state.shippingLoading = true;
    state.shippingError = '';
    renderShippingSection('pm');
    renderCartDrawer();

    var res = await Cart.quoteShipping({ cep: cleanCep });
    state.shippingLoading = false;

    if (!res.ok) {
      state.shippingError = res.error;
      state.shippingOptions = [];
      renderShippingSection('pm');
      renderCartDrawer();
      return null;
    }

    state.shippingOptions = res.options;
    state.selectedShippingIdx = 0;
    state.shippingDestination = res.destination;

    if (res.destination && res.destination.city) {
      var fillAddrField = function (id, val) {
        var field = el(id);
        if (!field) return;
        var clean = String(val || '').trim();
        var wasAutofilled = field.getAttribute('data-autofilled') === '1';
        if (!field.value.trim() || wasAutofilled) {
          field.value = clean;
          if (clean) {
            field.setAttribute('data-autofilled', '1');
          } else {
            field.setAttribute('data-autofilled', '0');
          }
        }
        if (!field._tiwManualTrack) {
          field._tiwManualTrack = true;
          field.addEventListener('input', function () {
            field.setAttribute('data-autofilled', '0');
          });
        }
      };
      fillAddrField('cart-street', res.destination.street || '');
      fillAddrField('cart-neighborhood', res.destination.neighborhood || '');
      fillAddrField('cart-city', res.destination.city || '');
      fillAddrField('cart-uf', (res.destination.uf || '').toUpperCase());
    }

    renderShippingSection('pm');
    renderCartDrawer();
    return state.shippingOptions[0] || null;
  }

  /* ===== CARRINHO & CHECKOUT UNIFICADO INFINITEPAY ===== */
  function syncFloatingIndicators() {
    var count = Cart.getCount();
    var countEl = el('float-cart-count');
    if (countEl) countEl.textContent = String(count);

    var coupon = Cart.getCoupon();
    var pill = el('float-coupon-pill');
    if (pill) {
      if (coupon && coupon.code && Number(coupon.discount_pct || 0) > 0) {
        pill.textContent = '✓ ' + coupon.code + ' · ' + coupon.discount_pct + '% OFF';
        pill.classList.add('visible');
      } else {
        pill.classList.remove('visible');
      }
    }
  }

  function openCartDrawer(showSavedOrder) {
    state.cartOpen = true;
    state.checkoutError = '';
    if (Cart.getCount() > 0) {
      state.checkoutOrder = null;
      if (typeof Cart.trackEvent === 'function') {
        Cart.trackEvent('begin_checkout', { value: Cart.getTotals(0).productsTotal });
      } else {
        Cart.trackClarity('begin_checkout');
      }
    } else if (showSavedOrder && !state.checkoutOrder) {
      state.checkoutOrder = Cart.getLastOrder();
    }
    renderCartDrawer();
    el('cart-modal').classList.add('open');
    syncHeroVideo();
  }

  function closeCartDrawer() {
    state.cartOpen = false;
    el('cart-modal').classList.remove('open');
    syncHeroVideo();
  }

  function renderCartDrawer() {
    syncFloatingIndicators();
    var cart = Cart.getCart();
    var order = state.checkoutOrder;
    var emptyEl = el('cart-empty-view');
    var formView = el('cart-active-view');
    var resView = el('cart-result-view');
    if (!emptyEl || !formView || !resView) return;

    if (order && order.type === 'success') {
      emptyEl.style.display = 'none';
      formView.style.display = 'none';
      resView.style.display = 'block';
      resView.innerHTML =
        '<div style="margin-top:4px;background:#0d0d0d;border:1px solid rgba(74,222,128,0.35);border-radius:6px;padding:20px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">' +
            '<div style="font-family:var(--mono);font-size:12px;color:#4ade80;font-weight:700;">✓ PEDIDO ' + esc(order.orderId) + ' REGISTRADO</div>' +
            '<div style="font-family:var(--display);font-size:18px;color:#F5F5F5;">' + esc(fmtPrice(order.total)) + '</div>' +
          '</div>' +
          '<div style="background:#141414;border:1px solid rgba(255,255,255,0.1);border-radius:6px;padding:16px;">' +
            '<div style="font-family:var(--mono);font-size:11px;color:#C5A880;letter-spacing:0.06em;margin-bottom:8px;">CHECKOUT INFINITEPAY · PIX TAXA ZERO OU CARTÃO EM ATÉ 12X</div>' +
            '<p style="font-size:12.5px;color:#D1D1D6;line-height:1.55;margin:0 0 14px;">Clique abaixo para concluir seu pagamento no ambiente seguro da InfinitePay (Pix instantâneo sem taxa ou cartão em até 12x). Assim que aprovar, você volta para a confirmação.</p>' +
            (order.checkoutUrl
              ? '<a href="' + esc(order.checkoutUrl) + '" class="btn-green-lg" style="width:100%;justify-content:center;text-decoration:none;border-radius:4px;">PAGAR NA INFINITEPAY (PIX / CARTÃO 12X) →</a>'
              : '') +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">' +
              '<a href="' + esc(order.thankYouUrl || ('/obrigado?pedido=' + encodeURIComponent(order.orderId))) + '" class="pm-action-link" style="flex:1;text-align:center;padding:10px;">ACOMPANHAR PEDIDO →</a>' +
              (order.waUrl ? '<a href="' + esc(order.waUrl) + '" target="_blank" rel="noopener" class="pm-action-link" style="flex:1;text-align:center;padding:10px;color:#4ade80;border-color:rgba(74,222,128,0.35);">SUPORTE WHATSAPP ↗</a>' : '') +
            '</div>' +
          '</div>' +
          '<div style="margin-top:16px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);font-family:var(--mono);font-size:11px;display:flex;flex-direction:column;gap:6px;">' +
            '<div style="color:#4ade80;">✓ 1. Pedido registrado no sistema</div>' +
            '<div style="color:#f59e0b;">● 2. Aguardando pagamento na InfinitePay</div>' +
            '<div style="color:#9A9AA3;">○ 3. Separação e vedação no Pote Hermético Oficial</div>' +
            '<div style="color:#9A9AA3;">○ 4. Despacho e envio automático do código de rastreio</div>' +
          '</div>' +
        '</div>';
      return;
    }

    resView.style.display = 'none';
    if (!cart.length) {
      emptyEl.style.display = 'block';
      formView.style.display = 'none';
      return;
    }

    emptyEl.style.display = 'none';
    formView.style.display = 'block';

    el('cart-items-list').innerHTML = cart.map(function (c, i) {
      var stLabel = typeof Cart.getItemCartLeadLabel === 'function'
        ? Cart.getItemCartLeadLabel(c)
        : Cart.getItemPostageLabel(c.status);
      return '<div class="cart-item-card">' +
        '<div style="flex:1;">' +
          '<div style="font-family:var(--display);font-size:14px;">' + esc(c.name) + '</div>' +
          '<div style="font-family:var(--mono);font-size:11px;color:#9A9AA3;margin-top:4px;">' + esc(c.fit) + ' · Tam ' + esc(c.size) + '</div>' +
          '<div style="font-family:var(--mono);font-size:10px;color:#C5A880;margin-top:4px;">' + esc(stLabel) + '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:6px;">' +
          '<button type="button" class="qty-ctrl" data-cart-dec="' + i + '" aria-label="Diminuir quantidade">−</button>' +
          '<span style="font-family:var(--mono);font-size:13px;min-width:18px;text-align:center;">' + c.qty + '</span>' +
          '<button type="button" class="qty-ctrl" data-cart-inc="' + i + '" aria-label="Aumentar quantidade">+</button>' +
          '<button type="button" data-cart-del="' + i + '" aria-label="Remover item" style="margin-left:6px;background:none;border:none;color:#f87171;cursor:pointer;font-size:13px;">✕</button>' +
        '</div>' +
        '<div style="font-family:var(--mono);font-size:13px;font-weight:700;min-width:78px;text-align:right;">' + esc(fmtPrice(c.price * c.qty)) + '</div>' +
      '</div>';
    }).join('');

    var coupon = Cart.getCoupon();
    var cpWrap = el('cart-coupon-area');
    if (coupon && coupon.code && Number(coupon.discount_pct || 0) > 0) {
      cpWrap.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(74,222,128,0.1);border:1px solid rgba(74,222,128,0.35);padding:8px 12px;border-radius:4px;">' +
          '<div>' +
            '<div style="font-family:var(--mono);font-size:11.5px;color:#4ade80;font-weight:700;">✓ ' + esc(coupon.code) + ' (' + coupon.discount_pct + '% OFF)</div>' +
            '<div style="font-family:var(--mono);font-size:10px;color:#9A9AA3;margin-top:2px;">Parceiro: ' + esc(coupon.partner_name) + '</div>' +
          '</div>' +
          '<button type="button" id="cart-remove-coupon-btn" style="background:none;border:none;color:#f87171;font-family:var(--mono);font-size:11px;cursor:pointer;">✕ Remover</button>' +
        '</div>';
    } else {
      cpWrap.innerHTML =
        '<div style="display:flex;gap:8px;">' +
          '<input id="cart-coupon-input" class="tiw-input tiw-input-mono" type="text" placeholder="Digite o código (ex: TIW10)" aria-label="Código do cupom" style="flex:1;text-transform:uppercase;" />' +
          '<button type="button" id="cart-apply-coupon-btn" style="padding:9px 14px;background:#F5F5F5;color:#080808;border:none;font-family:var(--mono);font-size:11px;font-weight:700;cursor:pointer;letter-spacing:0.06em;">' + (state.couponLoading ? '...' : 'APLICAR') + '</button>' +
        '</div>';
    }
    var cpErr = el('cart-coupon-error');
    cpErr.style.display = state.couponError ? 'block' : 'none';
    cpErr.textContent = state.couponError || '';

    renderShippingSection('cart');

    var shipOpt = state.shippingOptions[state.selectedShippingIdx] || null;
    var totals = Cart.getTotals(shipOpt ? shipOpt.price : 0, cart);
    var leadLines = Cart.getLeadTimeLines(cart, shipOpt);

    var totHtml =
      '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:11.5px;color:#9A9AA3;"><span>SUBTOTAL DAS PEÇAS</span><span>' + esc(fmtPrice(totals.subtotal)) + '</span></div>' +
      (totals.discount > 0 ? '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:11.5px;color:#4ade80;"><span>DESCONTO (' + esc(totals.coupon.code) + ' · ' + totals.discountPct + '%)</span><span>− ' + esc(fmtPrice(totals.discount)) + '</span></div>' : '');

    if (shipOpt) {
      totHtml +=
        '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:11.5px;color:#C5A880;"><span>FRETE (' + esc(shipOpt.company + ' ' + shipOpt.name) + ')</span><span>+ ' + esc(fmtPrice(totals.shipping)) + '</span></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px;"><span style="font-family:var(--mono);font-size:12px;color:#D1D1D6;">TOTAL DO PEDIDO</span><strong style="font-family:var(--display);font-size:24px;">' + esc(fmtPrice(totals.total)) + '</strong></div>';
    } else {
      totHtml +=
        '<div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:11px;color:#9A9AA3;"><span>FRETE</span><span>Informe o CEP para calcular</span></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px;"><span style="font-family:var(--mono);font-size:12px;color:#D1D1D6;">' + (totals.discount > 0 ? 'SUBTOTAL COM DESCONTO' : 'SUBTOTAL DAS PEÇAS') + '</span><strong style="font-family:var(--display);font-size:22px;">' + esc(fmtPrice(totals.productsTotal)) + '</strong></div>';
    }

    totHtml +=
      '<div class="lead-lines">' +
        '<div>' + esc(leadLines.postagem) + '</div>' +
        '<div class="lead-line-sub">' + esc(leadLines.entrega) + '</div>' +
      '</div>';

    el('cart-totals-area').innerHTML = totHtml;

    var errBox = el('cart-checkout-error');
    if (state.checkoutError) {
      errBox.style.display = 'block';
      errBox.textContent = state.checkoutError;
    } else {
      errBox.style.display = 'none';
    }
  }

  /* ===== MODAL B2B ===== */
  function openB2bModal() {
    state.b2bOpen = true;
    Cart.trackClarity('b2b_modal_open');
    el('b2b-success-box').style.display = 'none';
    el('b2b-modal').classList.add('open');
    syncHeroVideo();
  }

  function closeB2bModal() {
    state.b2bOpen = false;
    el('b2b-modal').classList.remove('open');
    syncHeroVideo();
  }

  /* ===== BINDING & INIT ===== */
  function bindEvents() {
    // Cards do Lookbook
    document.querySelectorAll('[data-look-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openLook(btn.getAttribute('data-look-open'));
      });
    });

    // Modal Produto
    el('product-modal').addEventListener('click', function (e) {
      if (e.target === this) closeProductModal();
    });
    el('pm-close-btn').addEventListener('click', closeProductModal);
    el('pm-prev-btn').addEventListener('click', function () {
      state.activeImageIdx -= 1;
      renderProductModal();
    });
    el('pm-next-btn').addEventListener('click', function () {
      state.activeImageIdx += 1;
      renderProductModal();
    });
    el('pm-thumbs').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pm-img]');
      if (!btn) return;
      state.activeImageIdx = parseInt(btn.getAttribute('data-pm-img'), 10) || 0;
      renderProductModal();
    });
    el('pm-swatches').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pm-color]');
      if (!btn) return;
      var cId = btn.getAttribute('data-pm-color');
      var active = LOOKS_DATA.find(function (l) { return l.id === state.activeLookId; }) || LOOKS_DATA[0];
      state.userInteracted = true;
      state.selectedColorId = cId;
      var exact = active.variants.find(function (v) { return (v.colorId || 'preto') === cId && (v.lineId || 'pf') === state.selectedLineId; });
      var imgMatch = exact || active.variants.find(function (v) { return (v.colorId || 'preto') === cId && typeof v.imgFrom === 'number'; });
      if (imgMatch && typeof imgMatch.imgFrom === 'number') {
        state.activeImageIdx = imgMatch.imgFrom;
      }
      renderProductModal();
    });
    el('pm-lines').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pm-line]');
      if (!btn) return;
      var lId = btn.getAttribute('data-pm-line');
      state.userInteracted = true;
      state.selectedLineId = lId;
      state.sizeGuideLineId = lId;
      renderProductModal();
    });
    if (el('pm-combo-alert')) {
      el('pm-combo-alert').addEventListener('click', function (e) {
        var fixLine = e.target.closest('[data-pm-fix-line]');
        if (fixLine) {
          state.userInteracted = true;
          state.selectedLineId = fixLine.getAttribute('data-pm-fix-line');
          state.sizeGuideLineId = state.selectedLineId;
          renderProductModal();
          return;
        }
        var fixColor = e.target.closest('[data-pm-fix-color]');
        if (fixColor) {
          var cId = fixColor.getAttribute('data-pm-fix-color');
          var active = LOOKS_DATA.find(function (l) { return l.id === state.activeLookId; }) || LOOKS_DATA[0];
          state.userInteracted = true;
          state.selectedColorId = cId;
          var imgMatch = active.variants.find(function (v) { return (v.colorId || 'preto') === cId && (v.lineId || 'pf') === state.selectedLineId; }) ||
            active.variants.find(function (v) { return (v.colorId || 'preto') === cId && typeof v.imgFrom === 'number'; });
          if (imgMatch && typeof imgMatch.imgFrom === 'number') {
            state.activeImageIdx = imgMatch.imgFrom;
          }
          renderProductModal();
        }
      });
    }
    el('pm-sizes').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pm-size]');
      if (!btn || btn.disabled) return;
      state.userInteracted = true;
      state.selectedSizeIdx = parseInt(btn.getAttribute('data-pm-size'), 10) || 0;
      state.selectedSizeName = btn.getAttribute('data-pm-size-name') || state.selectedSizeName;
      renderProductModal();
    });
    if (el('pm-size-guide-btn')) {
      el('pm-size-guide-btn').addEventListener('click', function () {
        state.sizeGuideOpen = !state.sizeGuideOpen;
        if (state.sizeGuideOpen) state.sizeGuideLineId = state.selectedLineId || 'pf';
        renderSizeGuideInModal();
      });
    }
    if (el('pm-size-guide-panel')) {
      el('pm-size-guide-panel').addEventListener('click', function (e) {
        var tab = e.target.closest('[data-sg-line]');
        if (!tab) return;
        state.sizeGuideLineId = tab.getAttribute('data-sg-line');
        renderSizeGuideInModal();
      });
    }
    el('pm-share-btn').addEventListener('click', function () {
      var active = LOOKS_DATA.find(function (l) { return l.id === state.activeLookId; }) || LOOKS_DATA[0];
      var coupon = Cart.getCoupon();
      var q = coupon && coupon.code ? '&cupom=' + encodeURIComponent(coupon.code) : '';
      var shareUrl = (global.location.origin || 'https://tiwshirts.space') + '/?peca=' + encodeURIComponent(active.id) + q;
      if (navigator.share) {
        navigator.share({ title: 'TiwShirts · ' + active.name, text: active.desc, url: shareUrl }).catch(function () {});
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).catch(function () {});
      }
      state.shareCopied = true;
      renderProductModal();
      setTimeout(function () {
        state.shareCopied = false;
        if (state.modalOpen) renderProductModal();
      }, 2600);
    });
    function showHomeToast(msg) {
      var t = el('home-toast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(t._timer);
      t._timer = setTimeout(function () { t.classList.remove('show'); }, 2600);
    }

    function addCurrentLookToCart() {
      var active = LOOKS_DATA.find(function (l) { return l.id === state.activeLookId; }) || LOOKS_DATA[0];
      var variant = getActiveVariant(active);
      if (!variant) {
        showHomeToast('Escolha uma combinação disponível de cor e modelagem.');
        return false;
      }
      var sizes = getSizesForCombo(active.id, variant.lineId, variant.colorId);
      var size = sizes[state.selectedSizeIdx] || sizes[0];
      if (!size || !size.available) {
        showHomeToast(size && size.status === 'CARREGANDO'
          ? 'Aguarde a verificação do estoque.'
          : 'Este tamanho está indisponível no momento.');
        return false;
      }
      var price = parseFloat(String(variant.price || '0').replace(/[^0-9,]/g, '').replace(',', '.')) || 139;
      var sku = size.sku || (active.id + '_' + (variant.lineId || 'pf') + '_' + (variant.colorId || 'preto') + '_' + size.size.toLowerCase());
      Cart.addItem({
        sku: sku,
        id: active.id,
        name: active.name,
        fit: variant.fit,
        size: size.size,
        price: price,
        qty: 1,
        status: size.status,
        lead: size.lead,
        finished_qty: size.finished_qty,
        blank_qty: size.blank_qty,
        made_to_order_enabled: size.made_to_order_enabled,
      });
      if (typeof Cart.trackEvent === 'function') {
        Cart.trackEvent('add_to_cart', {
          value: price,
          items: [{ item_id: sku, item_name: active.name, item_variant: variant.fit + ' · ' + size.size, price: price, quantity: 1 }],
        });
      } else {
        Cart.trackClarity('add_to_cart');
      }
      return true;
    }

    el('pm-add-btn').addEventListener('click', function () {
      if (!addCurrentLookToCart()) return;
      closeProductModal();
      openCartDrawer(false);
      if (state.lastQuotedCep) runShippingQuote(state.lastQuotedCep);
    });

    if (el('pm-bag-btn')) {
      el('pm-bag-btn').addEventListener('click', function () {
        if (!addCurrentLookToCart()) return;
        var bagBtn = el('pm-bag-btn');
        bagBtn.textContent = '✓ ADICIONADO AO CARRINHO';
        clearTimeout(bagBtn._timer);
        bagBtn._timer = setTimeout(function () {
          if (state.modalOpen && el('pm-bag-btn')) el('pm-bag-btn').textContent = '+ ADICIONAR AO CARRINHO';
        }, 1800);
        showHomeToast('✓ Peça adicionada ao carrinho · Continue navegando ou finalize na sacola');
      });
    }
    el('modal-cep-input').addEventListener('input', function () {
      var clean = this.value.replace(/\D/g, '');
      if (clean.length === 8 && clean !== state.lastQuotedCep) runShippingQuote(clean);
    });
    el('pm-ship-btn').addEventListener('click', function () {
      runShippingQuote(el('modal-cep-input').value);
    });
    el('pm-ship-results').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ship-idx]');
      if (!btn) return;
      state.selectedShippingIdx = parseInt(btn.getAttribute('data-ship-idx'), 10) || 0;
      renderShippingSection('pm');
      renderCartDrawer();
    });

    // Carrinho flutuante + Gaveta
    el('float-cart-btn').addEventListener('click', function () { openCartDrawer(true); });
    el('float-coupon-pill').addEventListener('click', function () { openCartDrawer(true); });
    el('footer-track-btn').addEventListener('click', function () { openCartDrawer(true); });
    el('cart-close-btn').addEventListener('click', closeCartDrawer);
    el('cart-modal').addEventListener('click', function (e) {
      if (e.target === this) closeCartDrawer();
    });
    el('cart-items-list').addEventListener('click', function (e) {
      var inc = e.target.closest('[data-cart-inc]');
      if (inc) {
        Cart.changeQty(parseInt(inc.getAttribute('data-cart-inc'), 10), 1);
        if (state.lastQuotedCep) runShippingQuote(state.lastQuotedCep);
        return;
      }
      var dec = e.target.closest('[data-cart-dec]');
      if (dec) {
        Cart.changeQty(parseInt(dec.getAttribute('data-cart-dec'), 10), -1);
        if (state.lastQuotedCep) runShippingQuote(state.lastQuotedCep);
        return;
      }
      var del = e.target.closest('[data-cart-del]');
      if (del) {
        Cart.removeItem(parseInt(del.getAttribute('data-cart-del'), 10));
        if (state.lastQuotedCep && Cart.getCount() > 0) runShippingQuote(state.lastQuotedCep);
      }
    });
    el('cart-coupon-area').addEventListener('click', async function (e) {
      if (e.target && e.target.id === 'cart-remove-coupon-btn') {
        Cart.removeCoupon();
        state.couponError = '';
        renderCartDrawer();
        return;
      }
      if (e.target && e.target.id === 'cart-apply-coupon-btn') {
        var inp = el('cart-coupon-input');
        state.couponLoading = true;
        state.couponError = '';
        renderCartDrawer();
        var res = await Cart.applyCoupon(inp ? inp.value : '', false);
        state.couponLoading = false;
        state.couponError = res.error || '';
        renderCartDrawer();
      }
    });
    el('cart-cep').addEventListener('input', function () {
      var clean = this.value.replace(/\D/g, '');
      if (clean.length === 8 && clean !== state.lastQuotedCep) runShippingQuote(clean);
    });
    el('cart-ship-btn').addEventListener('click', function () {
      runShippingQuote(el('cart-cep').value);
    });
    el('cart-ship-results').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-ship-idx]');
      if (!btn) return;
      state.selectedShippingIdx = parseInt(btn.getAttribute('data-ship-idx'), 10) || 0;
      renderCartDrawer();
    });
    el('cart-checkout-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.isSubmittingCheckout) return;

      var cep = el('cart-cep').value.trim();
      var street = el('cart-street').value.trim();
      var number = el('cart-number').value.trim();
      var complement = el('cart-complement').value.trim();
      var neighborhood = el('cart-neighborhood').value.trim();
      var city = el('cart-city').value.trim();
      var uf = el('cart-uf').value.trim().toUpperCase().slice(0, 2);
      var lgpdAccepted = Boolean(el('cart-lgpd').checked);
      if (street.length < 2 || number.length < 1 || neighborhood.length < 2 || city.length < 2 || uf.length !== 2) {
        state.checkoutError = 'Preencha o endereço completo de entrega: rua/logradouro, número (use S/N se não houver), bairro, cidade e UF.';
        renderCartDrawer();
        return;
      }
      if (!lgpdAccepted) {
        state.checkoutError = 'Confirme o aceite da Política de Privacidade (LGPD) e Trocas (CDC) para finalizar o pedido.';
        renderCartDrawer();
        return;
      }

      state.isSubmittingCheckout = true;
      state.checkoutError = '';
      var submitBtn = el('cart-submit-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'REGISTRANDO PEDIDO...';

      try {
        var shipOpt = state.shippingOptions[state.selectedShippingIdx] || null;
        if (!shipOpt && cep.replace(/\D/g, '').length === 8) {
          shipOpt = await runShippingQuote(cep);
        }
        var res = await Cart.submitOrder({
          customer: {
            name: el('cart-nome').value,
            cpf: el('cart-cpf').value,
            email: el('cart-email').value,
            phone: el('cart-phone').value,
            cep: cep,
            street: street,
            number: number,
            complement: complement,
            neighborhood: neighborhood,
            city: city,
            uf: uf,
          },
          shipping: shipOpt,
          lgpdAccepted: true,
        });
        if (!res.ok) {
          state.checkoutError = res.error;
          renderCartDrawer();
          return;
        }
        state.checkoutOrder = res.order;
        renderCartDrawer();
        if (res.order.checkoutUrl) {
          setTimeout(function () {
            global.location.href = res.order.checkoutUrl;
          }, 450);
        }
      } finally {
        state.isSubmittingCheckout = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'PAGAR NA INFINITEPAY (PIX OU CARTÃO 12X) →';
      }
    });

    // B2B Modal
    el('open-b2b-btn').addEventListener('click', openB2bModal);
    el('b2b-close-btn').addEventListener('click', closeB2bModal);
    el('b2b-modal').addEventListener('click', function (e) {
      if (e.target === this) closeB2bModal();
    });
    el('b2b-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.isSubmittingB2B) return;
      state.isSubmittingB2B = true;
      var btn = el('b2b-submit-btn');
      btn.disabled = true;
      try {
        var nome = el('b2b-nome').value;
        var loja = el('b2b-loja').value;
        var email = el('b2b-email').value;
        var cidade = el('b2b-cidade').value;
        var zap = el('b2b-zap').value;
        var protocol = 'B2B-' + Math.floor(10000 + Math.random() * 90000);
        var waUrl = 'https://wa.me/' + Cart.WHATSAPP_TIW + '?text=' + encodeURIComponent(
          'Olá TiwShirts! Sou ' + nome + ', da loja ' + loja + ' em ' + cidade + '.\n' +
          'Acabei de baixar a Lâmina B2B (Protocolo ' + protocol + ').\n' +
          'WhatsApp: ' + zap + ' | E-mail: ' + email + '\n' +
          'Gostaria de consultar a grade e pedido de atacado (múltiplos de 12 peças).'
        );
        try {
          var r = await fetch('/api/b2b', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nome: nome, loja: loja, email: email, cidade: cidade, zap: zap }),
          });
          var d = await r.json().catch(function () { return null; });
          if (d && d.protocol) protocol = d.protocol;
          if (d && d.wa_url) waUrl = d.wa_url;
        } catch (err) {}

        var link = document.createElement('a');
        link.href = '/assets/Lamina_Comercial_Atacado_TiwShirts.pdf';
        link.download = 'Lamina_Comercial_Atacado_TiwShirts.pdf';
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        try { global.open(waUrl, '_blank'); } catch (errOpen) {}

        Cart.trackClarity('b2b_lead_submitted');
        el('b2b-protocol').textContent = protocol;
        el('b2b-wa-link').href = waUrl;
        var b2bThanks = el('b2b-thanks-link');
        if (b2bThanks) b2bThanks.href = '/atacado-obrigado?protocolo=' + encodeURIComponent(protocol) + '&loja=' + encodeURIComponent(loja);
        el('b2b-success-box').style.display = 'block';
      } finally {
        state.isSubmittingB2B = false;
        btn.disabled = false;
      }
    });

    // Teclado (Escape fecha modais; setas navegam galeria)
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (state.cartOpen) closeCartDrawer();
        else if (state.b2bOpen) closeB2bModal();
        else if (state.modalOpen) closeProductModal();
        return;
      }
      if (state.modalOpen && !(document.activeElement && ['INPUT', 'TEXTAREA'].indexOf(document.activeElement.tagName) >= 0)) {
        if (e.key === 'ArrowLeft') { state.activeImageIdx -= 1; renderProductModal(); }
        if (e.key === 'ArrowRight') { state.activeImageIdx += 1; renderProductModal(); }
      }
    });

    global.addEventListener('tiw:cart-change', function () {
      syncFloatingIndicators();
      if (state.cartOpen) renderCartDrawer();
    });
    global.addEventListener('tiw:coupon-change', function () {
      syncFloatingIndicators();
      if (state.cartOpen) renderCartDrawer();
    });
  }

  async function init() {
    if (global.location && global.location.hash && (global.location.hash.indexOf('access_token=') >= 0 || global.location.hash.indexOf('error_description=') >= 0)) {
      global.location.replace('/parceiros' + global.location.hash);
      return;
    }
    initHeroVideo();
    bindEvents();
    syncFloatingIndicators();

    var hasUrlCoupon = false;
    try {
      var params = new URLSearchParams(global.location.search || '');
      hasUrlCoupon = Boolean(params.get('cupom') || params.get('ref') || params.get('coupon'));
      var pecaParam = params.get('peca');
      if (pecaParam && LOOKS_DATA.some(function (l) { return l.id === pecaParam; })) {
        openLook(pecaParam, {
          colorId: params.get('cor') || params.get('color') || '',
          lineId: params.get('linha') || params.get('line') || '',
        });
      }
      var paidOrder = params.get('pedido') || params.get('order_nsu');
      var statusParam = params.get('status');
      if (paidOrder && (statusParam === 'pago' || params.get('receipt_url') || params.get('transaction_nsu'))) {
        global.location.replace('/obrigado?pedido=' + encodeURIComponent(paidOrder));
        return;
      }
    } catch (e) {}

    Cart.initCouponFromUrl().then(function (res) {
      syncFloatingIndicators();
      if (hasUrlCoupon && res && res.ok && res.coupon && Number(res.coupon.discount_pct || 0) > 0) {
        var t = el('home-toast');
        if (t) {
          t.textContent = '✓ Cupom ' + res.coupon.code + ' aplicado (-' + res.coupon.discount_pct + '% nas peças)!';
          t.classList.add('show');
          clearTimeout(t._timer);
          t._timer = setTimeout(function () { t.classList.remove('show'); }, 3200);
        }
      }
    });

    try {
      var resp = await fetch('/api/catalog');
      var data = await resp.json().catch(function () { return null; });
      if (resp.ok && data && data.success && data.inventory_verified === true && Array.isArray(data.products)) {
        var map = {};
        data.products.forEach(function (p) { map[p.id] = p; });
        state.catalogById = map;
        state.catalogStatus = 'ready';
        if (state.modalOpen && !state.userInteracted) {
          openLook(state.activeLookId);
          return;
        }
      } else {
        state.catalogStatus = 'error';
      }
    } catch (e) {
      state.catalogStatus = 'error';
    }
    if (state.modalOpen) renderProductModal();
  }

  init();
})(window);
