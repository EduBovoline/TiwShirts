// Qualificação objetiva de perfil e aderência cultural à TiwShirts (alinhada ao ecossistema Jev / determinística)

const PROFILE_LABELS = {
  criador_canabico: 'Criador de conteúdo canábico',
  reducao_danos: 'Educador / Redução de danos',
  skateshop_streetwear: 'Skateshop / Loja streetwear',
  headshop_growshop: 'Headshop / Growshop / Tabacaria conceitual',
  saude_associacao: 'Coletivo / Associação / Canal medicinal',
  arte_musica_cultura: 'Música / Arte / Contracultura urbana',
  cliente_fa: 'Cliente e divulgador orgânico',
  outro: 'Outro perfil',
};

const PROFILE_POINTS = {
  criador_canabico: 38,
  skateshop_streetwear: 38,
  headshop_growshop: 36,
  reducao_danos: 35,
  saude_associacao: 32,
  arte_musica_cultura: 30,
  cliente_fa: 20,
  outro: 16,
};

const AUDIENCE_POINTS = {
  '50k+': 18,
  '10k_50k': 15,
  '2k_10k': 12,
  ate_2k: 8,
  loja_fisica: 16,
};

const BRAND_SIGNALS = [
  { rx: /\b(cannabis|canabic[ao]|maconha|ganja|thc|cbd|tricom|kush|strain|beck|420|cultivo|grow|redu[cç][aã]o de danos|medicinal|associa[cç][aã]o)\b/i, pts: 18, tag: 'cultura canábica' },
  { rx: /\b(skate|streetwear|underground|contracultura|rap|hip[\s-]?hop|grafite|arte|tattoo|indie|cena)\b/i, pts: 14, tag: 'cena streetwear/urbana' },
  { rx: /\b(loja|balc[aã]o|headshop|tabacaria|skateshop|boutique|multimarca|vitrine|cliente|comunidade|seguidores|reels|story|stories|youtube|tiktok|podcast)\b/i, pts: 12, tag: 'canal ativo de divulgação' },
  { rx: /\b(tiwshirts|tiwdoo|pote herm[eé]tico|suedine|overheavy|estampa|pe[cç]a|j[aá] comprei|uso a marca|conhe[cç]o)\b/i, pts: 12, tag: 'afinidade direta com a TiwShirts' },
];

function classifyTier(score) {
  if (score >= 75) return { tier: 'A_ALTA_AFINIDADE', label: 'Alta afinidade' };
  if (score >= 48) return { tier: 'B_BOA_AFINIDADE', label: 'Boa afinidade' };
  return { tier: 'C_REVISAR', label: 'Revisar perfil' };
}

/**
 * Pontua a ligação do candidato com a TiwShirts (0-100) usando regras determinísticas
 * transparentes e, opcionalmente, refinamento rápido via TypeSafe Jev quando configurado.
 */
async function qualifyPartnerApplication({
  partnerName = '',
  instagram = '',
  profileType = '',
  audienceSize = '',
  brandConnection = '',
  notes = '',
} = {}) {
  const cleanType = PROFILE_POINTS[profileType] ? profileType : 'outro';
  const cleanIg = String(instagram || '').trim();
  const cleanAud = AUDIENCE_POINTS[audienceSize] ? audienceSize : '';
  const combinedText = `${String(brandConnection || '').trim()} ${String(notes || '').trim()} ${String(partnerName || '').trim()}`.trim();

  let score = PROFILE_POINTS[cleanType];
  const reasons = [];

  reasons.push(PROFILE_LABELS[cleanType]);

  if (cleanIg && cleanIg.length >= 3 && /[@./a-z0-9_]/i.test(cleanIg)) {
    score += 12;
    reasons.push(`canal informado (${cleanIg.slice(0, 36)})`);
  }

  if (cleanAud) {
    score += AUDIENCE_POINTS[cleanAud];
  }

  let signalPts = 0;
  const matchedTags = [];
  for (const sig of BRAND_SIGNALS) {
    if (sig.rx.test(combinedText)) {
      signalPts += sig.pts;
      matchedTags.push(sig.tag);
    }
  }
  score += Math.min(signalPts, 32);

  if (matchedTags.length > 0) {
    reasons.push(`conexão: ${matchedTags.slice(0, 2).join(' + ')}`);
  } else if (String(brandConnection || '').trim().length < 15) {
    score = Math.max(10, score - 12);
    reasons.push('explicação curta ou sem contexto do tema');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  let { tier, label } = classifyTier(score);

  // Refinamento opcional via TypeSafe Jev quando TYPESAFE_API_KEY estiver presente no ambiente
  const typesafeKey = (process.env.TYPESAFE_API_KEY || '').trim();
  if (typesafeKey && combinedText.length >= 8) {
    try {
      const resp = await fetch('https://api.typesafe.ai/v1/score', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${typesafeKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(2500),
        body: JSON.stringify({
          model: 'jev-latest',
          input: `Marca: TiwShirts (streetwear autoral, contracultura, cultura canabica, reducao de danos, skateshops e headshops conceituais). Perfil: ${PROFILE_LABELS[cleanType]}. Canal: ${cleanIg || 'nao informado'}. Relacao informada: ${combinedText.slice(0, 320)}`,
          question: 'Qual o alinhamento autentico deste perfil com a marca TiwShirts? 0=baixo/generico, 1=moderado, 2=alto/autentico.',
        }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        const jevScore = Number(data && (data.score ?? data.value));
        if (Number.isFinite(jevScore) && jevScore >= 0 && jevScore <= 2) {
          score = Math.max(0, Math.min(100, Math.round(score * 0.65 + (jevScore / 2) * 35)));
          ({ tier, label } = classifyTier(score));
        }
      }
    } catch {}
  }

  return {
    score,
    tier,
    tier_label: label,
    profile_label: PROFILE_LABELS[cleanType],
    summary: `${label} (${score}/100) · ${reasons.join(' · ')}`,
  };
}

module.exports = {
  PROFILE_LABELS,
  qualifyPartnerApplication,
};
