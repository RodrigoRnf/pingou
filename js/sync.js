// Pingou — sincronização criptografada de ponta a ponta
// A senha nunca sai do aparelho: dela derivamos (1) a senha de login do Firebase e (2) a chave AES-256 que cifra os dados.
// Cada item (um lançamento, ou o conjunto de categorias, cartões etc.) vira um documento cifrado; o id do documento
// também é um hash, para não revelar nada sobre o conteúdo.

const enc = new TextEncoder(), dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
const ITER = 310000;

const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
const unb64 = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Deriva, da senha, o segredo de login e a chave de criptografia */
export async function deriveKeys(email, password) {
  const e = String(email).trim().toLowerCase();
  const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  const authBits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('pingou:auth:v1:' + e), iterations: ITER }, base, 256);
  const encKey = await subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('pingou:enc:v1:' + e), iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { authSecret: 'pg1-' + hex(authBits), encKey };
}

export async function encryptObj(key, obj) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const c = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), c: b64(c) };
}
export async function decryptObj(key, { iv, c }) {
  const p = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(c));
  return JSON.parse(dec.decode(p));
}

/** id opaco do documento remoto */
export async function docId(uid, itemKey) {
  const h = await subtle().digest('SHA-256', enc.encode('pingou:id:v1:' + uid + ':' + itemKey));
  return hex(h).slice(0, 40);
}

/** hash rápido (FNV-1a 52 bits) para detectar mudanças locais */
export function fhash(str) {
  let h1 = 0x811c9dc5, h2 = 0x050c5d1f;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

const SINGLE = ['cats', 'rules', 'cards', 'people', 'imports', 'settings', 'meta'];

/** Transforma o estado em itens independentes: chave -> valor */
export function itemsOf(S) {
  const m = new Map();
  for (const t of S.tx) m.set('tx:' + t.id, t);
  m.set('cats', S.cats);
  m.set('rules', S.rules);
  m.set('cards', S.cards);
  m.set('people', S.people);
  m.set('imports', S.imports);
  m.set('settings', S.settings);
  m.set('meta', { seeded: !!S.seeded, catsVersion: S.catsVersion || 1 });
  return m;
}

function applyItem(S, k, v) {
  if (k.startsWith('tx:')) {
    const id = k.slice(3);
    const i = S.tx.findIndex((t) => t.id === id);
    if (v == null) { if (i >= 0) S.tx.splice(i, 1); }
    else if (i >= 0) S.tx[i] = v; else S.tx.push(v);
    return;
  }
  if (v == null) return;
  if (k === 'meta') { S.seeded = v.seeded; S.catsVersion = v.catsVersion; return; }
  if (SINGLE.includes(k)) S[k] = v;
}

/**
 * Uma rodada de sincronização.
 * S: estado do app; L: estado local de sync { cursor, hashes: {chave: hash} }; key: CryptoKey; uid; remote: adaptador
 * remote.pull(cursor) -> { docs: [{ id, iv, c, del, u }], cursor }
 * remote.push([{ id, iv, c, del }])
 */
export async function syncOnce(S, L, key, uid, remote, opts = {}) {
  L.hashes = L.hashes || {};
  const stats = { recebidos: 0, enviados: 0, apagados: 0 };
  // 1) baixa o que mudou na nuvem
  const cur0 = itemsOf(S);
  const curHash = new Map([...cur0].map(([k, v]) => [k, fhash(JSON.stringify(v))]));
  const pulled = await remote.pull(L.cursor || 0);
  for (const d of pulled.docs) {
    let payload;
    try { payload = await decryptObj(key, d); } catch (e) { throw new Error('Senha diferente da usada nos dados da nuvem.'); }
    const k = payload.k;
    const known = L.hashes[k];
    const localChanged = known !== undefined && curHash.get(k) !== known;
    const localNeverSynced = known === undefined && curHash.has(k) && !k.startsWith('tx:') && opts.preferLocal;
    if (localChanged || localNeverSynced) continue; // a versão local vence e será enviada logo abaixo
    if (payload.del) {
      applyItem(S, k, null);
      delete L.hashes[k];
      if (k.startsWith('tx:')) stats.apagados++;
    } else {
      applyItem(S, k, payload.v);
      L.hashes[k] = fhash(JSON.stringify(payload.v));
      stats.recebidos++;
    }
  }
  L.cursor = pulled.cursor;
  // 2) envia o que mudou aqui
  const cur = itemsOf(S);
  const out = [];
  for (const [k, v] of cur) {
    const h = fhash(JSON.stringify(v));
    if (L.hashes[k] === h) continue;
    const e = await encryptObj(key, { k, v });
    out.push({ id: await docId(uid, k), ...e, del: false, _k: k, _h: h });
  }
  for (const k of Object.keys(L.hashes)) {
    if (cur.has(k)) continue;
    const e = await encryptObj(key, { k, del: true });
    out.push({ id: await docId(uid, k), ...e, del: true, _k: k, _h: null });
  }
  if (out.length) {
    await remote.push(out.map(({ _k, _h, ...d }) => d));
    for (const o of out) { if (o._h) L.hashes[o._k] = o._h; else delete L.hashes[o._k]; }
    stats.enviados = out.length;
  }
  L.last = Date.now();
  return stats;
}

/** Nuvem simulada (para testes) */
export function memoryRemote() {
  const docs = new Map();
  let clock = 0;
  return {
    docs,
    async pull(cursor) {
      const l = [...docs.values()].filter((d) => d.u > cursor).sort((a, b) => a.u - b.u);
      return { docs: l, cursor: l.length ? l[l.length - 1].u : cursor };
    },
    async push(list) { for (const d of list) docs.set(d.id, { ...d, u: ++clock }); },
    async wipe() { docs.clear(); },
  };
}
