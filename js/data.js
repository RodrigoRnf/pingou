// Pingou — dados, categorias, regras, importação e previstos
import { merchantKey, stripAccents, round2, contaDedupKey, baseDesc, valeKey } from './parsers.js';

/* ------------------------------------------------------------------ */
/* Persistência (IndexedDB, um único documento)                        */
/* ------------------------------------------------------------------ */
const DB_NAME = 'pingou', STORE = 'kv', KEY = 'state';
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key = KEY) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const q = db.transaction(STORE).objectStore(STORE).get(key);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(v, key = KEY) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, 'readwrite');
    if (v === undefined) t.objectStore(STORE).delete(key); else t.objectStore(STORE).put(v, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export const S = {
  version: 1,
  tx: [],
  cats: [],
  rules: {},        // chave -> id da categoria (regras aprendidas)
  cards: {},        // final -> { apelido, resp, cor }
  people: [],       // [{ id, nome }]
  imports: [],      // histórico
  settings: { saldoInicial: null, saldoData: null, contaResp: null, base: 'compra' },
};

/** chaves auxiliares só deste aparelho (estado da sincronização, chave de criptografia) */
export const kvGet = (k) => idbGet(k);
export const kvPut = (k, v) => idbPut(v, k);
let onSaveHook = null;
export function setOnSave(fn) { onSaveHook = fn; }

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbPut(JSON.parse(JSON.stringify(S))).then(() => onSaveHook && onSaveHook()).catch((e) => console.error(e)), 250);
}
export async function saveNow(silent) { clearTimeout(saveTimer); await idbPut(JSON.parse(JSON.stringify(S))); if (!silent && onSaveHook) onSaveHook(); }

export async function load() {
  let d = null;
  try { d = await idbGet(); } catch (e) { console.error(e); }
  if (d && d.version) Object.assign(S, d);
  if (!S.cats.length) S.cats = DEFAULT_CATS.map((c) => ({ ...c }));
  if (!S.rules || typeof S.rules !== 'object') S.rules = {};
  S.seeded = true;
  if ((S.catsVersion || 1) < 2) {
    if (!S.cats.some((c) => c.id === 'vale_recebido')) S.cats.push({ ...DEFAULT_CATS.find((c) => c.id === 'vale_recebido') });
    S.catsVersion = 2;
  }
  S.settings = Object.assign({ saldoInicial: null, saldoData: null, contaResp: null, base: 'compra' }, S.settings || {});
  return S;
}

export function replaceAll(d) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
}

/* ------------------------------------------------------------------ */
/* Categorias padrão                                                    */
/* ------------------------------------------------------------------ */
export const DEFAULT_CATS = [
  { id: 'mercado', nome: 'Mercado', tipo: 'saida', cor: '#16A34A', ico: '🛒' },
  { id: 'restaurantes', nome: 'Restaurantes e lanches', tipo: 'saida', cor: '#EA580C', ico: '🍽️' },
  { id: 'delivery', nome: 'Delivery', tipo: 'saida', cor: '#DC2626', ico: '🛵' },
  { id: 'combustivel', nome: 'Combustível', tipo: 'saida', cor: '#CA8A04', ico: '⛽' },
  { id: 'carro_pedagio', nome: 'Carro – Pedágio/Estacionamento', tipo: 'saida', cor: '#A16207', ico: '🅿️' },
  { id: 'carro_manut', nome: 'Carro – Manutenção', tipo: 'saida', cor: '#78716C', ico: '🔧' },
  { id: 'transporte', nome: 'Transporte/Aluguel de carro', tipo: 'saida', cor: '#0891B2', ico: '🚗' },
  { id: 'saude', nome: 'Farmácia/Saúde', tipo: 'saida', cor: '#E11D48', ico: '💊' },
  { id: 'assinaturas', nome: 'Assinaturas', tipo: 'saida', cor: '#7C3AED', ico: '📺' },
  { id: 'compras_online', nome: 'Compras online', tipo: 'saida', cor: '#2563EB', ico: '📦' },
  { id: 'contas_fixas', nome: 'Contas fixas', tipo: 'saida', cor: '#475569', ico: '📱' },
  { id: 'academia', nome: 'Academia', tipo: 'saida', cor: '#059669', ico: '🏋️' },
  { id: 'viagem', nome: 'Viagem', tipo: 'saida', cor: '#0284C7', ico: '✈️' },
  { id: 'beleza', nome: 'Beleza', tipo: 'saida', cor: '#DB2777', ico: '💇' },
  { id: 'taxas', nome: 'Taxas', tipo: 'saida', cor: '#6B7280', ico: '🧾' },
  { id: 'moradia', nome: 'Moradia', tipo: 'saida', cor: '#9333EA', ico: '🏠' },
  { id: 'energia', nome: 'Energia', tipo: 'saida', cor: '#F59E0B', ico: '💡' },
  { id: 'transf_pessoas', nome: 'Transferências para pessoas', tipo: 'saida', cor: '#0D9488', ico: '👥' },
  { id: 'outros', nome: 'Outros gastos', tipo: 'saida', cor: '#9CA3AF', ico: '❔' },
  { id: 'salario', nome: 'Salário', tipo: 'entrada', cor: '#15803D', ico: '💰' },
  { id: 'transf_recebidas', nome: 'Transferências recebidas', tipo: 'entrada', cor: '#0F766E', ico: '📥' },
  { id: 'reembolsos', nome: 'Reembolsos/Estornos', tipo: 'entrada', cor: '#4D7C0F', ico: '↩️' },
  { id: 'vale_recebido', nome: 'Vale-refeição/alimentação', tipo: 'entrada', cor: '#B45309', ico: '🍽️' },
  { id: 'outras_entradas', nome: 'Outras entradas', tipo: 'entrada', cor: '#65A30D', ico: '➕' },
];

// Regras automáticas por palavra-chave (a ordem importa: a primeira que casar vence)
const KEYWORD_RULES = [
  ['taxas', /^IOF\b/],
  ['assinaturas', /IFOOD CLUB|SPOTIFY|YOUTUBE|NETFLIX|CRUNCHYROLL|GOOGLE ONE|DISNEY|PRIME VIDEO|AMAZON PRIME|HBO|\bMAX\b|DEEZER|ANTHROPIC|CLAUDE|OPENAI|CHATGPT|APPLE COM|GLOBOPLAY|PARAMOUNT|ICLOUD/],
  ['delivery', /^IFD\b|IFOOD|RAPPI|FOOD/],
  ['compras_online', /MERCADOLIVRE|MERCADO LIVRE|AMAZON|SHOPEE|KABUM|MAGALU|ALIEXPRESS|SHEIN|AMERICANAS|CASAS BAHIA|NETSHOES|TEMU/],
  ['combustivel', /POSTO|POSTAO|SHELL|IPIRANGA|PETROBRAS|BR MANIA|COMBUST/],
  ['carro_pedagio', /NUTAG|SEM PARAR|CONECTCAR|VELOE|ESTAPAR|NETPARK|ESTACIONA|\bPARK\b|PEDAGIO|ZUL DIGITAL/],
  ['carro_manut', /AUTO CENTER|AUTOCENTER|MECANIC|PNEU|OFICINA|LAVA RAPIDO|AUTO PECAS|AUTOPECAS|FUNILARIA/],
  ['transporte', /UNIDAS|LOCALIZA|MOVIDA|UBER|CABIFY|\bMETRO\b|CPTM|BILHETE UNICO/],
  ['saude', /DROGASIL|DROGA RAIA|RAIA|PAGUE MENOS|PROMOFARMA|FARMA|DROGARIA|PANVEL|QUALIDOC|HOSPITAL|LABORAT|CLINICA|ODONTO|UNIMED|AMIL|FLEURY/],
  ['mercado', /GERAMARKET|DAKI|ASSAI|ATACAD|SUPERMERC|MERCADINHO|CARREFOUR|COSTA AZUL|TAUSTE|WMB|PAO DE ACUCAR|HORTIFRUTI|SACOLAO|OXXO|MINUTO PA|SONDA|EMPORIO|MERCADO\b/],
  ['contas_fixas', /\bVIVO\b|\bCLARO\b|\bTIM\b|SABESP|COMGAS|INTERNET|TELEFONICA/],
  ['energia', /ENEL|CPFL|CEMIG|LIGHT S|ELETROPAULO|COPEL|ENERGISA/],
  ['moradia', /CONDOMINIO|ALUGUEL|IMOBILI/],
  ['academia', /ACADEMIA|SMARTFIT|SMART FIT|BLUEFIT|TOTALPASS|WELLHUB|GYMPASS/],
  ['viagem', /BOOKING|AIRBNB|DECOLAR|LATAM|\bGOL\b|AZUL LINHAS|HOTEL|POUSADA|123MILHAS/],
  ['beleza', /BELEZA|SALAO|BARBEARIA|STUDIO|ESTETICA|MANICURE/],
  ['restaurantes', /RESTAUR|\bBAR\b|PASTE|SUSHI|CAFE|SALGADO|SUCOS|GELEE|CALDO|POLLO|PIZZ|BURGER|BURGUER|LANCH|PADARIA|HARUMI|PARRON|CHURRASC|SORVET|ACAI|BOTECO|CERVEJ|OUTBACK|MCDONALD|BURGER KING|SUBWAY|HABIB|SPOLETO|COCO BAMBU/],
];

export const catById = (id) => S.cats.find((c) => c.id === id);

/* ------------------------------------------------------------------ */
/* Chaves para regras                                                   */
/* ------------------------------------------------------------------ */
export function keyFor(t) {
  if (t.origem === 'cartao') {
    if (/^Transa[çc][ãa]o de NuTag/i.test(t.desc)) return 'NUTAG';
    return merchantKey(t.desc) || null;
  }
  if (t.origem === 'vale') return t.recarga ? null : merchantKey(t.desc) || null;
  if (t.origem === 'conta') {
    const cp = stripAccents(t.counterpart || '').toUpperCase().replace(/\s+/g, ' ').trim();
    switch (t.method) {
      case 'debito': return cp ? 'DEBITO: ' + merchantKey(cp) : null;
      case 'boleto': return cp ? 'BOLETO: ' + merchantKey(cp) : null;
      case 'pix':
      case 'transferencia': return cp ? (t.dir === 'entrada' ? 'RECEBIDO: ' : 'ENVIADO: ') + cp : null;
      default: return null;
    }
  }
  return null;
}

export function autoCategory(t) {
  if (t.kind === 'investimento') return 'investimento';
  if (t.kind === 'pagamento_fatura') return 'pagfatura';
  if (t.origem === 'vale' && t.recarga) return 'vale_recebido';
  if (t.key && S.rules[t.key] && catById(S.rules[t.key])) return S.rules[t.key];
  if (t.origem === 'vale') {
    // vale: mercado quando reconhecido; o resto vai para restaurantes e lanches
    const mk = KEYWORD_RULES.find(([c]) => c === 'mercado')[1];
    return mk.test(t.key || merchantKey(t.desc)) ? 'mercado' : 'restaurantes';
  }
  let k;
  if (t.origem === 'conta') {
    // PIX, transferências e movimentações sem descrição: só com regra aprendida
    if (t.method !== 'debito' && t.method !== 'boleto') return null;
    k = (t.key || '').replace(/^(DEBITO|BOLETO): /, '');
  } else k = t.key || merchantKey(t.desc);
  if (!k) return null;
  for (const [cat, re] of KEYWORD_RULES) if (re.test(k)) return cat;
  return null;
}

/* ------------------------------------------------------------------ */
/* Utilidades de data                                                   */
/* ------------------------------------------------------------------ */
export function addMonths(isoDate, n) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export { uid };

/* ------------------------------------------------------------------ */
/* Pessoas e cartões                                                    */
/* ------------------------------------------------------------------ */
export function ensurePerson(nome) {
  if (!nome) return null;
  const n = nome.trim();
  let p = S.people.find((x) => x.nome.toLowerCase() === n.toLowerCase() || (x.aliases || []).some((a) => a.toLowerCase() === n.toLowerCase()));
  if (!p) { p = { id: uid(), nome: n, aliases: [] }; S.people.push(p); }
  return p.id;
}
export const personName = (id) => (S.people.find((p) => p.id === id) || {}).nome || 'Não definido';

export function respOf(t) {
  if (t.resp) return t.resp;
  if (t.origem === 'cartao') {
    const c = t.card && S.cards[t.card];
    if (c && c.resp) return c.resp;
    if (t.holder) return ensurePersonSilent(t.holder);
    return null;
  }
  if (t.origem === 'vale') return (S.cards.ALELO && S.cards.ALELO.resp) || S.settings.contaResp || (S.people[0] && S.people[0].id) || null;
  if (t.origem === 'conta') return S.settings.contaResp || (S.people[0] && S.people[0].id) || null;
  return null;
}
function ensurePersonSilent(nome) {
  const p = S.people.find((x) => x.nome.toLowerCase() === nome.toLowerCase() || (x.aliases || []).some((a) => a.toLowerCase() === nome.toLowerCase()));
  return p ? p.id : null;
}

/* ------------------------------------------------------------------ */
/* Importação                                                           */
/* ------------------------------------------------------------------ */
/** Prepara (sem gravar) — devolve resumo para a pré-visualização */
export function prepareImport(parsed, opts = {}) {
  const imp = { id: uid(), tipo: parsed.type, formato: parsed.format, arquivo: opts.fileName || '', data: new Date().toISOString(), vencimento: parsed.vencimento || opts.vencimento || null, periodo: parsed.periodo, info: parsed.info || {} };
  const novos = [];
  let duplicados = 0, substitui = null;

  if (parsed.type === 'fatura') {
    if (!imp.vencimento) throw new Error('Informe a data de vencimento da fatura.');
    const prev = S.imports.find((i) => i.tipo === 'fatura' && i.vencimento === imp.vencimento);
    if (prev) substitui = prev;
    const mesFatura = imp.vencimento.slice(0, 7);
    for (const r of parsed.tx) {
      const t = {
        id: uid(), origem: 'cartao', status: 'realizado', importId: imp.id,
        date: r.date, mesFatura, faturaRef: imp.vencimento,
        desc: r.desc, amount: round2(r.amount), dir: r.dir, method: 'credito',
        card: r.card || null, holder: r.holder || null, parcela: r.parcela || null,
        kind: r.kind, note: r.note || null,
      };
      t.key = keyFor(t);
      t.cat = autoCategory(t);
      novos.push(t);
    }
  } else if (parsed.type === 'vale') {
    // conta quantas vezes cada lançamento já existe (prints que se sobrepõem)
    const have = {};
    S.tx.filter((t) => t.origem === 'vale').forEach((t) => { const k = valeKey(t); have[k] = (have[k] || 0) + 1; });
    for (const r of parsed.tx) {
      const t = {
        id: uid(), origem: 'vale', status: 'realizado', importId: imp.id,
        date: r.date, desc: r.desc, amount: round2(r.amount), dir: r.dir, method: 'vale', card: 'ALELO',
        kind: 'normal', recarga: !!r.recarga,
      };
      const k = valeKey(t);
      if (have[k]) { have[k]--; duplicados++; continue; }
      t.key = keyFor(t);
      t.cat = r.cat || autoCategory(t);
      if (r.cat) t.catManual = !r.sempre;
      if (r.cat && r.sempre && t.key) S.rules[t.key] = r.cat;
      novos.push(t);
    }
  } else {
    const existing = new Set(S.tx.filter((t) => t.origem === 'conta').flatMap((t) => [t.extId, t.dedup].filter(Boolean)));
    for (const r of parsed.tx) {
      const t = {
        id: uid(), origem: 'conta', status: 'realizado', importId: imp.id,
        date: r.date, desc: r.desc, tipo: r.tipo, amount: round2(r.amount), dir: r.dir,
        method: r.method, kind: r.kind, counterpart: r.counterpart, extId: r.extId || null,
      };
      t.dedup = contaDedupKey(t);
      if ((t.extId && existing.has(t.extId)) || existing.has(t.dedup)) { duplicados++; continue; }
      existing.add(t.dedup);
      t.key = keyFor(t);
      t.cat = autoCategory(t);
      novos.push(t);
    }
  }
  const semCat = novos.filter((t) => !t.cat).length;
  return { imp, novos, duplicados, substitui, semCat, parsed };
}

/** Grava o que foi preparado */
export function commitImport(prep, opts = {}) {
  const { imp, novos, substitui, parsed } = prep;
  if (substitui) removeImport(substitui.id);
  imp.qtd = novos.length;
  S.imports.unshift(imp);

  if (parsed.type === 'fatura') {
    // titulares e cartões vindos do PDF
    for (const t of novos) {
      if (t.holder) {
        const pid = ensurePerson(t.holder);
        if (t.card && (!S.cards[t.card] || !S.cards[t.card].resp)) {
          S.cards[t.card] = Object.assign({ apelido: '', cor: null }, S.cards[t.card] || {}, { resp: pid });
        }
      } else if (t.card && !S.cards[t.card]) S.cards[t.card] = { apelido: '', resp: null, cor: null };
    }
    if (!S.settings.contaResp && S.people[0]) S.settings.contaResp = S.people[0].id;
    // remove previstos que agora chegaram como parcela real
    for (const t of novos) {
      if (t.parcela) {
        const i = S.tx.findIndex((p) => p.status === 'previsto' && p.origem === 'cartao' && p.key === t.key && p.parcela && p.parcela.N === t.parcela.N && p.parcela.n === t.parcela.n && Math.abs(p.amount - t.amount) < 1.0);
        if (i >= 0) {
          if (!t.cat && S.tx[i].cat) t.cat = S.tx[i].cat;
          S.tx.splice(i, 1);
        }
      }
    }
    S.tx.push(...novos);
    // gera parcelas futuras
    for (const t of novos) {
      if (!t.parcela || t.parcela.n >= t.parcela.N || t.dir !== 'saida') continue;
      for (let k = t.parcela.n + 1; k <= t.parcela.N; k++) {
        const off = k - t.parcela.n;
        const exists = S.tx.some((p) => p.origem === 'cartao' && p.key === t.key && p.parcela && p.parcela.N === t.parcela.N && p.parcela.n === k && Math.abs(p.amount - t.amount) < 1.0);
        if (exists) continue;
        S.tx.push({
          id: uid(), origem: 'cartao', status: 'previsto', importId: imp.id, genFrom: t.id,
          date: addMonths(t.date, off), mesFatura: addMonths(imp.vencimento, off).slice(0, 7), faturaRef: addMonths(imp.vencimento, off),
          desc: `${baseDesc(t.desc)} - Parcela ${k}/${t.parcela.N}`, amount: t.amount, dir: 'saida', method: 'credito',
          card: t.card, holder: t.holder, parcela: { n: k, N: t.parcela.N }, kind: 'normal', key: t.key, cat: t.cat,
        });
      }
    }
  } else if (parsed.type === 'vale') {
    if (!S.cards.ALELO) S.cards.ALELO = { apelido: 'Vale Alelo', resp: S.settings.contaResp || (S.people[0] && S.people[0].id) || null, cor: '#B45309' };
    S.tx.push(...novos);
  } else {
    S.tx.push(...novos);
    if (opts.usarSaldo && parsed.info && parsed.info.saldoInicial != null && parsed.info.inicio) {
      S.settings.saldoInicial = parsed.info.saldoInicial;
      S.settings.saldoData = parsed.info.inicio;
    }
  }
  save();
  return imp;
}

export function removeImport(id) {
  S.tx = S.tx.filter((t) => t.importId !== id);
  S.imports = S.imports.filter((i) => i.id !== id);
  save();
}

/* ------------------------------------------------------------------ */
/* Regras: aplica categoria a todos com a mesma chave                   */
/* ------------------------------------------------------------------ */
export function setCategory(tx, catId, sempre) {
  tx.cat = catId;
  if (sempre && tx.key) {
    S.rules[tx.key] = catId;
    for (const t of S.tx) if (t.key === tx.key && !t.catManual) t.cat = catId;
  } else tx.catManual = true;
  save();
}

export function reapplyRules() {
  for (const t of S.tx) if (!t.catManual) t.cat = autoCategory(t);
  save();
}

/* ------------------------------------------------------------------ */
/* Lançamento manual                                                    */
/* ------------------------------------------------------------------ */
export function addManual(f) {
  const n = Math.max(1, +f.parcelas || 1);
  const rep = Math.max(1, +f.repetir || 1);
  const group = uid();
  const total = round2(+f.valor);
  const per = n > 1 ? round2(total / n) : total;
  const out = [];
  const count = n > 1 ? n : rep;
  for (let i = 0; i < count; i++) {
    const date = addMonths(f.data, i);
    let amount = per;
    if (n > 1 && i === n - 1) amount = round2(total - per * (n - 1));
    const t = {
      id: uid(), origem: 'manual', status: 'auto', group,
      date, desc: n > 1 ? `${f.desc} - Parcela ${i + 1}/${n}` : f.desc,
      amount, dir: f.dir, method: f.meio, card: f.meio === 'credito' ? f.card || null : null,
      resp: f.resp || null, cat: f.cat || null, catManual: true, kind: 'normal',
      parcela: n > 1 ? { n: i + 1, N: n } : null, note: f.obs || null,
    };
    t.mesFatura = date.slice(0, 7);
    out.push(t);
  }
  S.tx.push(...out);
  save();
  return out;
}

/** Status efetivo: manuais com data futura contam como previstos */
export function statusOf(t) {
  if (t.status === 'auto') return t.date > today() ? 'previsto' : 'realizado';
  return t.status;
}

/** Sinal no fluxo: +entrada / -saída. Estornos do cartão abatem gastos. */
export function isNeutral(t) { return t.kind === 'investimento' || t.kind === 'pagamento_fatura' || t.ignorar; }
