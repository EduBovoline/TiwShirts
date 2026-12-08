// Helper compartilhado para Supabase REST, controle de papéis (RBAC), validação e segurança

const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://msschydwkaektxjlbmjc.supabase.co';
const SUPABASE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'sb_publishable_oes4HCZimIPiK91wp3grLw_xT5gJJdz';
const WHATSAPP_TIW = '5515981512083';

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function randomCode(bytes = 3) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().trim();
  if (!h) return true;
  if (h === 'localhost' || h === '0.0.0.0' || h === '::1' || h === '[::1]') return true;
  if (h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^fc00:|^fd[0-9a-f]{2}:|^fe80:/i.test(h)) return true;
  return false;
}

function assertSafeHttpsUrl(raw, { allowedHosts } = {}) {
  const val = String(raw || '').trim();
  if (!val) throw new Error('URL vazia.');
  const u = new URL(val);
  if (u.protocol !== 'https:') {
    throw new Error('Somente URLs HTTPS são permitidas.');
  }
  if (isPrivateHost(u.hostname)) {
    throw new Error('Destino interno/privado não permitido.');
  }
  if (Array.isArray(allowedHosts) && allowedHosts.length > 0) {
    const host = u.hostname.toLowerCase();
    const ok = allowedHosts.some((allowed) => host === allowed || host.endsWith('.' + allowed));
    if (!ok) {
      throw new Error(`Host não autorizado: ${host}`);
    }
  }
  return u.toString();
}

function setCors(res, methods, req) {
  const origin = req && req.headers ? String(req.headers.origin || '').trim() : '';
  let allowedOrigin = 'https://tiwshirts.space';
  if (
    origin === 'https://tiwshirts.space' ||
    origin === 'https://www.tiwshirts.space' ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
  ) {
    allowedOrigin = origin;
  }
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function anonHeaders(extra = {}) {
  const headers = {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (!SUPABASE_KEY.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return headers;
}

function getBearerToken(req) {
  const auth = req && req.headers ? (req.headers.authorization || req.headers.Authorization || '') : '';
  const match = String(auth).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function adminHeaders(req, extra = {}) {
  const token = getBearerToken(req);
  if (!token) return null;
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function getServiceKey() {
  const raw = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return raw.replace(/^['"]|['"]$/g, '').trim();
}

function serviceOrAnonHeaders(extra = {}) {
  const svc = getServiceKey();
  if (svc) {
    const headers = {
      apikey: svc,
      'Content-Type': 'application/json',
      ...extra,
    };
    if (!svc.startsWith('sb_secret_') && !svc.startsWith('sb_publishable_')) {
      headers.Authorization = `Bearer ${svc}`;
    }
    return headers;
  }
  return anonHeaders(extra);
}

function parseBody(req) {
  if (!req || req.body == null) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      const err = new Error('JSON inválido no corpo da requisição.');
      err.statusCode = 400;
      throw err;
    }
  }
  return req.body;
}

async function sbFetch(path, { method = 'GET', headers, body } = {}) {
  const opts = {
    method,
    headers: headers || anonHeaders(),
    signal: AbortSignal.timeout(9000),
  };
  if (body !== undefined) {
    opts.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const resp = await fetch(`${SUPABASE_URL}${path}`, opts);
  const text = await resp.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { ok: resp.ok, status: resp.status, data, text };
}

function isMissingTableError(res) {
  const msg = typeof res.data === 'object' && res.data ? `${res.data.code || ''} ${res.data.message || ''}` : String(res.text || '');
  return res.status === 404 || /PGRST205|42P01|42703|does not exist|schema cache/i.test(msg);
}

async function getStaffContext(req) {
  const token = getBearerToken(req);
  if (!token) return null;
  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const user = await resp.json();
    if (!user || !user.id) return null;

    const email = String(user.email || '').toLowerCase().trim();
    const isSuperAdmin =
      Boolean(user.app_metadata && user.app_metadata.role === 'admin') ||
      email === 'edubovoline@gmail.com';

    let role = isSuperAdmin ? 'admin' : null;
    let memberName = (user.user_metadata && (user.user_metadata.name || user.user_metadata.partner_name)) || email;

    if (!role && email) {
      const tmRes = await sbFetch(
        `/rest/v1/tiw_team_members?email=eq.${encodeURIComponent(email)}&active=eq.true&select=role,name&limit=1`,
        { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
      );
      if (tmRes.ok && Array.isArray(tmRes.data) && tmRes.data[0]) {
        role = tmRes.data[0].role;
        memberName = tmRes.data[0].name || memberName;
      }
    }

    return {
      user,
      token,
      email,
      name: memberName,
      role, // 'admin' | 'gestor_marca' | 'gestor_loja' | 'gestor_parceiros' | null
      isStaff: Boolean(role),
      isAdmin: role === 'admin',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    };
  } catch {
    return null;
  }
}

function normalizeCouponCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

async function fetchValidCoupon(rawCode) {
  const code = normalizeCouponCode(rawCode);
  if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return { valid: false, message: 'Formato de cupom inválido.' };
  }

  const res = await sbFetch(
    `/rest/v1/tiw_coupons?code=eq.${encodeURIComponent(code)}&select=id,code,partner_name,discount_pct,commission_pct,active,max_uses,uses_count,expires_at,coupon_kind,parent_coupon_code&limit=1`
  );

  if (!res.ok) {
    if (isMissingTableError(res)) {
      return {
        valid: false,
        setupRequired: true,
        message: 'Tabela de cupons ainda não inicializada no Supabase.',
      };
    }
    return { valid: false, message: 'Não foi possível validar o cupom no momento.' };
  }

  const row = Array.isArray(res.data) ? res.data[0] : null;
  if (!row || !row.active) {
    return { valid: false, message: 'Cupom inválido ou inativo.' };
  }
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return { valid: false, message: 'Este cupom já expirou.' };
  }
  if (row.max_uses != null && Number(row.uses_count || 0) >= Number(row.max_uses)) {
    return { valid: false, message: 'Limite de usos deste cupom atingido.' };
  }

  return {
    valid: true,
    coupon: {
      id: row.id,
      code: row.code,
      partner_name: row.partner_name,
      discount_pct: Number(row.discount_pct || 0),
      commission_pct: Number(row.commission_pct || 0),
      coupon_kind: row.coupon_kind || 'affiliate',
      parent_coupon_code: row.parent_coupon_code || null,
      max_uses: row.max_uses != null ? Number(row.max_uses) : null,
      uses_count: Number(row.uses_count || 0),
    },
  };
}

module.exports = {
  SUPABASE_URL,
  SUPABASE_KEY,
  WHATSAPP_TIW,
  escapeHtml,
  randomCode,
  safeTimingEqual,
  assertSafeHttpsUrl,
  setCors,
  anonHeaders,
  adminHeaders,
  getServiceKey,
  serviceOrAnonHeaders,
  getBearerToken,
  getStaffContext,
  parseBody,
  sbFetch,
  isMissingTableError,
  normalizeCouponCode,
  fetchValidCoupon,
};
