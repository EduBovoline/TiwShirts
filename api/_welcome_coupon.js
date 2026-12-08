// Provisão automática e idempotente do cupom pessoal de boas-vindas (35% OFF · 1 checkout concluído)
const { sbFetch, randomCode, normalizeCouponCode, serviceOrAnonHeaders } = require('./_supabase');

function buildShareUrl(code) {
  return `https://tiwshirts.space/?cupom=${encodeURIComponent(code)}`;
}

function buildWelcomeCandidateCode(affiliateCode) {
  const clean = normalizeCouponCode(affiliateCode).replace(/^EXP35-/, '') || 'PARCEIRO';
  return `EXP35-${clean}`.slice(0, 32);
}

/**
 * Garante a criação idempotente do cupom pessoal 35% OFF (uso único em checkout concluído,
 * sem comissão e sem limite de peças) vinculado a um cupom afiliado ou parceiro avulso.
 */
async function provisionWelcomeCoupon({
  headers,
  affiliateCode,
  partnerName,
  userId = null,
  partnerEmail = null,
  partnerPhone = null,
  customCode = null,
  expiresAt = null,
} = {}) {
  const writeHeaders = headers || serviceOrAnonHeaders();
  const parentCode = affiliateCode ? normalizeCouponCode(affiliateCode) : '';
  const cleanName = String(partnerName || parentCode || 'Parceiro TiwShirts').trim().slice(0, 80);
  const cleanEmail = String(partnerEmail || '').toLowerCase().trim() || null;
  const cleanPhone = String(partnerPhone || '').trim() || null;

  if (parentCode) {
    const existingRes = await sbFetch(
      `/rest/v1/tiw_coupons?coupon_kind=eq.welcome_35&parent_coupon_code=eq.${encodeURIComponent(parentCode)}&select=id,code,partner_name,discount_pct,commission_pct,active,max_uses,uses_count,expires_at,coupon_kind,parent_coupon_code&limit=1`,
      { headers: writeHeaders }
    );
    const existing = existingRes.ok && Array.isArray(existingRes.data) ? existingRes.data[0] : null;
    if (existing) {
      return {
        created: false,
        coupon: {
          ...existing,
          discount_pct: Number(existing.discount_pct || 35),
          commission_pct: Number(existing.commission_pct || 0),
          share_url: buildShareUrl(existing.code),
        },
      };
    }
  }

  let candidate = customCode
    ? normalizeCouponCode(customCode)
    : parentCode
      ? buildWelcomeCandidateCode(parentCode)
      : `EXP35-${randomCode(4)}`;

  if (!/^[A-Z0-9_-]{3,32}$/.test(candidate)) {
    candidate = `EXP35-${randomCode(4)}`;
  }

  let createdCoupon = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const codeToTry =
      attempt === 0
        ? candidate
        : `${candidate.slice(0, 27)}-${randomCode(3)}`.slice(0, 32);

    const insRes = await sbFetch('/rest/v1/tiw_coupons', {
      method: 'POST',
      headers: { ...writeHeaders, Prefer: 'return=representation' },
      body: {
        code: codeToTry,
        partner_name: cleanName,
        discount_pct: 35,
        commission_pct: 0,
        active: true,
        max_uses: 1,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        coupon_kind: 'welcome_35',
        parent_coupon_code: parentCode || null,
      },
    });

    if (insRes.ok) {
      createdCoupon = Array.isArray(insRes.data) ? insRes.data[0] : insRes.data;
      break;
    }
    if (insRes.status !== 409) {
      return { created: false, coupon: null, error: 'Não foi possível gerar o cupom de experiência 35%.' };
    }
  }

  if (!createdCoupon || !createdCoupon.id) {
    return { created: false, coupon: null, error: 'Conflito ao gerar código único de boas-vindas.' };
  }

  if (userId || cleanEmail || cleanPhone) {
    const partnerBody = {
      coupon_id: createdCoupon.id,
      user_id: userId || null,
      partner_email: cleanEmail,
      partner_phone: cleanPhone,
      notes: 'Cupom pessoal de boas-vindas 35% OFF (1 checkout concluído)',
      updated_at: new Date().toISOString(),
    };
    const pRes = await sbFetch('/rest/v1/tiw_coupon_partners', {
      method: 'POST',
      headers: { ...writeHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: partnerBody,
    });
    if (!pRes.ok && partnerBody.partner_email !== undefined) {
      delete partnerBody.partner_email;
      await sbFetch('/rest/v1/tiw_coupon_partners', {
        method: 'POST',
        headers: { ...writeHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: partnerBody,
      });
    }
  }

  return {
    created: true,
    coupon: {
      ...createdCoupon,
      discount_pct: Number(createdCoupon.discount_pct || 35),
      commission_pct: Number(createdCoupon.commission_pct || 0),
      share_url: buildShareUrl(createdCoupon.code),
    },
  };
}

/**
 * Monta o texto adicional do cupom pessoal de boas-vindas para e-mail e WhatsApp de aprovação.
 */
function formatWelcomeCommBlock(welcomeCoupon) {
  if (!welcomeCoupon || !welcomeCoupon.code) return '';
  const url = welcomeCoupon.share_url || buildShareUrl(welcomeCoupon.code);
  return `\n\nCupom pessoal de boas-vindas (35% OFF para conhecer a peça e o pote hermético): *${welcomeCoupon.code}*\n• Vale em 1 checkout concluído (sem limite de peças)\n• Usar agora na loja: ${url}`;
}

module.exports = {
  buildShareUrl,
  buildWelcomeCandidateCode,
  provisionWelcomeCoupon,
  formatWelcomeCommBlock,
};
