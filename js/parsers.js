// Pingou — leitores de arquivos do Nubank (fatura do cartão e extrato da conta)
// Funciona no navegador/WebView e no Node (para testes).

export const MESES = { JAN: 1, FEV: 2, MAR: 3, ABR: 4, MAI: 5, JUN: 6, JUL: 7, AGO: 8, SET: 9, OUT: 10, NOV: 11, DEZ: 12 };

const pad = (n) => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

/** "R$ 1.234,56" | "−R$ 3,98" | "- 5.735,44" | "+30.999,13" -> número com sinal */
export function parseBRL(s) {
  if (s == null) return NaN;
  let t = String(s).replace(/−/g, '-').replace(/R\$/g, '').replace(/\s/g, '');
  const neg = t.startsWith('-');
  t = t.replace(/^[+-]/, '').replace(/\./g, '').replace(',', '.');
  const v = parseFloat(t);
  return neg ? -v : v;
}

export function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Chave estável de um estabelecimento/contraparte para regras de categoria */
export function merchantKey(desc) {
  return stripAccents(desc)
    .toUpperCase()
    .replace(/\s*-\s*PARCELA\s*\d+\s*\/\s*\d+/g, '')
    .replace(/\d+/g, ' ')
    .replace(/[^A-Z]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseParcela(desc) {
  const m = /Parcela\s*(\d+)\s*\/\s*(\d+)/i.exec(desc || '');
  return m ? { n: +m[1], N: +m[2] } : null;
}

export function baseDesc(desc) {
  return String(desc || '').replace(/\s*-\s*Parcela\s*\d+\s*\/\s*\d+/i, '').trim();
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */
export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/* ------------------------------------------------------------------ */
/* PDF -> linhas (células ordenadas por x)                            */
/* ------------------------------------------------------------------ */
export async function pdfToPages(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, verbosity: 0, isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items
      .filter((it) => it.str && it.str.trim() !== '')
      .map((it) => ({ s: it.str.trim(), x: it.transform[4], y: it.transform[5] }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const ln = lines.find((l) => Math.abs(l.y - it.y) <= 3);
      if (ln) ln.cells.push(it);
      else lines.push({ y: it.y, cells: [it] });
    }
    lines.forEach((l) => l.cells.sort((a, b) => a.x - b.x));
    lines.sort((a, b) => b.y - a.y);
    pages.push(lines);
  }
  return pages;
}

export function pagesText(pages) {
  return pages.map((ls) => ls.map((l) => l.cells.map((c) => c.s).join(' ')).join('\n')).join('\n');
}

/* ------------------------------------------------------------------ */
/* Detecção do tipo de arquivo                                         */
/* ------------------------------------------------------------------ */
export function detectCSV(rows) {
  const h = (rows[0] || []).map((x) => stripAccents(x).trim().toLowerCase()).join(',');
  if (h.startsWith('date,title,amount')) return 'fatura';
  if (h.startsWith('data,valor,identificador,descricao')) return 'extrato';
  return null;
}

export function detectPDF(text) {
  if (/TRANSA[ÇC][ÕO]ES/.test(text) && /FATURA\s+\d{2}\s+[A-Z]{3}\s+\d{4}/.test(text)) return 'fatura';
  if (/Movimenta[çc][õo]es/.test(text) && /Saldo inicial/.test(text)) return 'extrato';
  return null;
}

/* ------------------------------------------------------------------ */
/* Classificação básica pela descrição (tipo, meio, contraparte)       */
/* ------------------------------------------------------------------ */
function cardKindFromTitle(title, amount) {
  const t = stripAccents(title).toLowerCase();
  if (/^pagamento (recebido|em )/.test(t)) return 'pagamento_fatura';
  if (/^iof de volta/.test(t) || /^estorno/.test(t)) return 'estorno';
  if (amount < 0) return 'estorno';
  return 'normal';
}

/* ------------------------------------------------------------------ */
/* Fatura do cartão — CSV                                              */
/* ------------------------------------------------------------------ */
export function parseFaturaCSV(text, fileName = '') {
  const rows = parseCSV(text);
  if (detectCSV(rows) !== 'fatura') throw new Error('CSV não reconhecido como fatura do cartão Nubank.');
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(fileName);
  const vencimento = m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  const tx = [];
  for (const r of rows.slice(1)) {
    const [date, title, amountStr] = r;
    if (!date || !title) continue;
    const v = parseBRL(amountStr);
    const kind = cardKindFromTitle(title, v);
    const isNuTag = /^NuTag\*/i.test(title);
    tx.push({
      date: date.trim(),
      desc: title.trim(),
      amount: Math.abs(v),
      dir: v < 0 ? 'entrada' : 'saida',
      method: 'credito',
      card: isNuTag ? 'NUTAG' : null,
      holder: null,
      parcela: parseParcela(title),
      kind,
    });
  }
  const total = round2(tx.filter((t) => t.kind !== 'pagamento_fatura').reduce((s, t) => s + (t.dir === 'saida' ? t.amount : -t.amount), 0));
  return { type: 'fatura', format: 'CSV', vencimento, periodo: null, total, tx, info: {} };
}

/* ------------------------------------------------------------------ */
/* Fatura do cartão — PDF                                              */
/* ------------------------------------------------------------------ */
export function parseFaturaPDF(pages) {
  const text = pagesText(pages);
  const mv = /FATURA\s+(\d{2})\s+([A-Z]{3})\s+(\d{4})/.exec(text);
  if (!mv) throw new Error('PDF não reconhecido como fatura do cartão Nubank.');
  const vy = +mv[3], vm = MESES[mv[2]], vd = +mv[1];
  const vencimento = iso(vy, vm, vd);
  const yearFor = (mon) => (mon > vm ? vy - 1 : vy);

  const info = {};
  const grab = (re) => { const r = re.exec(text); return r ? parseBRL(r[1]) : null; };
  info.totalAPagar = grab(/^\s*Total a pagar\s+(-?R\$\s*[\d.,]+)\s*$/m);
  info.limiteTotal = grab(/Limite total do cart[ãa]o de cr[ée]dito:\s*(R\$\s*[\d.,]+)/);
  info.saldoProxima = grab(/Saldo em aberto da pr[óo]xima fatura\s+(R\$\s*[\d.,]+)/);
  info.saldoAbertoTotal = grab(/Saldo em aberto total\s+(R\$\s*[\d.,]+)/);
  info.pagamentoMinimo = grab(/Pagamento m[íi]nimo para n[ãa]o ficar em atraso\s+(R\$\s*[\d.,]+)/);
  const mp = /Per[íi]odo vigente:\s*(\d{2}\s+[A-Z]{3})\s+a\s+(\d{2}\s+[A-Z]{3})/.exec(text);
  const periodo = mp ? `${mp[1]} a ${mp[2]}` : null;
  const mfc = /Fechamento da pr[óo]xima fatura\s+(\d{2})\s+([A-Z]{3})\s+(\d{4})/.exec(text);
  if (mfc) info.proximoFechamento = iso(+mfc[3], MESES[mfc[2]], +mfc[1]);

  const tx = [];
  const holders = [];
  let inTx = false, holder = null, section = 'compras', last = null;
  const isMoney = (s) => /^[−-]?R\$\s*[\d.]+,\d{2}$/.test(s.replace(/−/g, '-'));
  const isDate = (s) => /^\d{2}\s+[A-Z]{3}$/.test(s) && MESES[s.slice(3)];
  for (const lines of pages) {
    for (const ln of lines) {
      const cells = ln.cells.map((c) => c.s);
      const joined = cells.join(' ');
      if (/^TRANSA[ÇC][ÕO]ES/.test(joined)) { inTx = true; last = null; continue; }
      if (!inTx) continue;
      if (/FATURA\s+\d{2}\s+[A-Z]{3}\s+\d{4}/.test(joined) || /^\d+ de \d+$/.test(joined) || /^[A-ZÀ-Ú ]+$/.test(joined) && cells.length === 1 && ln.cells[0].x > 300) { last = null; continue; }
      const moneyCell = cells.length > 1 && isMoney(cells[cells.length - 1]) ? cells[cells.length - 1] : null;
      if (isDate(cells[0]) && moneyCell) {
        const [dd, mon] = cells[0].split(/\s+/);
        const m = MESES[mon];
        let card = null;
        const mid = cells.slice(1, -1);
        if (mid.length && /^•+\s*\d{4}$/.test(mid[0])) card = mid.shift().replace(/\D/g, '');
        const desc = mid.join(' ').trim();
        const v = parseBRL(moneyCell);
        let kind = section === 'pagamentos' ? 'pagamento_fatura' : cardKindFromTitle(desc, v);
        if (/^Transa[çc][ãa]o de NuTag/i.test(desc)) card = 'NUTAG';
        last = {
          date: iso(yearFor(m), m, +dd),
          desc,
          amount: Math.abs(v),
          dir: v < 0 ? 'entrada' : 'saida',
          method: 'credito',
          card,
          holder: section === 'pagamentos' ? null : holder,
          parcela: parseParcela(desc),
          kind,
        };
        tx.push(last);
        continue;
      }
      if (moneyCell && cells.length === 2 && !isDate(cells[0])) {
        const name = cells[0].replace(/^Compras de\s+/i, '').trim();
        if (/^Pagamentos$/i.test(name)) { section = 'pagamentos'; holder = null; }
        else { section = 'compras'; holder = name; holders.push({ name, total: parseBRL(moneyCell) }); }
        last = null;
        continue;
      }
      if (last && !moneyCell && /^(BRL|USD|EUR|Convers)/.test(cells[0])) {
        last.note = (last.note ? last.note + ' · ' : '') + joined;
      }
    }
  }
  const total = round2(tx.filter((t) => t.kind !== 'pagamento_fatura').reduce((s, t) => s + (t.dir === 'saida' ? t.amount : -t.amount), 0));
  info.holders = holders;
  return { type: 'fatura', format: 'PDF', vencimento, periodo, total, tx, info };
}

/* ------------------------------------------------------------------ */
/* Extrato da conta — interpretação de uma movimentação               */
/* ------------------------------------------------------------------ */
export function classifyContaMov(tipo, detalhe, signed) {
  const t = stripAccents(tipo).toLowerCase().trim();
  const out = { kind: 'normal', method: 'outro', counterpart: (detalhe || '').trim(), dir: signed < 0 ? 'saida' : 'entrada' };
  const name = (detalhe || '').split(' - ')[0].trim();
  if (/^aplicacao|^resgate|rdb|caixinha|guardad/.test(t)) { out.kind = 'investimento'; out.method = 'investimento'; out.counterpart = tipo; }
  else if (/^pagamento de fatura/.test(t)) { out.kind = 'pagamento_fatura'; out.method = 'pagamento de fatura'; out.counterpart = 'Fatura do cartão'; }
  else if (/compra no debito/.test(t)) { out.method = 'debito'; out.counterpart = detalhe.trim(); }
  else if (/pagamento de boleto/.test(t)) { out.method = 'boleto'; out.counterpart = detalhe.trim(); }
  else if (/pix/.test(t)) { out.method = 'pix'; out.counterpart = name; }
  else if (/^transferencia/.test(t)) { out.method = 'transferencia'; out.counterpart = name; }
  else if (/^debito em conta/.test(t)) { out.method = 'debito em conta'; out.counterpart = ''; }
  else if (/^credito em conta/.test(t)) { out.method = 'credito em conta'; out.counterpart = ''; }
  else if (/estorno|reembolso/.test(t)) { out.method = 'estorno'; }
  return out;
}

const TIPOS_CONTA = [
  'Transferência enviada pelo Pix', 'Transferência recebida pelo Pix via Open Banking', 'Transferência recebida pelo Pix',
  'Transferência Recebida', 'Transferência enviada', 'Compra no débito', 'Pagamento de boleto efetuado', 'Pagamento de fatura',
  'Aplicação RDB', 'Resgate RDB', 'Débito em conta', 'Crédito em conta',
];

function splitContaDesc(desc) {
  for (const t of TIPOS_CONTA) {
    if (desc.toLowerCase().startsWith(t.toLowerCase())) {
      return [desc.slice(0, t.length), desc.slice(t.length).replace(/^\s*-\s*/, '')];
    }
  }
  const i = desc.indexOf(' - ');
  return i > 0 ? [desc.slice(0, i), desc.slice(i + 3)] : [desc, ''];
}

/* ------------------------------------------------------------------ */
/* Extrato da conta — CSV                                              */
/* ------------------------------------------------------------------ */
export function parseExtratoCSV(text) {
  const rows = parseCSV(text);
  if (detectCSV(rows) !== 'extrato') throw new Error('CSV não reconhecido como extrato da conta Nubank.');
  const tx = [];
  for (const r of rows.slice(1)) {
    const [data, valor, id, descricao] = r;
    if (!data) continue;
    const [d, m, y] = data.trim().split('/').map(Number);
    const v = parseFloat(String(valor).trim());
    const desc = (descricao || '').replace(/\s+/g, ' ').trim();
    const [tipo, detalhe] = splitContaDesc(desc);
    const c = classifyContaMov(tipo, detalhe, v);
    tx.push({ date: iso(y, m, d), desc, tipo, amount: Math.abs(v), dir: c.dir, method: c.method, kind: c.kind, counterpart: c.counterpart, extId: (id || '').trim() });
  }
  const dates = tx.map((t) => t.date).sort();
  return { type: 'extrato', format: 'CSV', periodo: dates.length ? `${dates[0]} a ${dates[dates.length - 1]}` : null, tx, info: {} };
}

/* ------------------------------------------------------------------ */
/* Extrato da conta — PDF                                              */
/* ------------------------------------------------------------------ */
const MESES_LONGOS = { JANEIRO: 1, FEVEREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6, JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12 };

export function parseExtratoPDF(pages) {
  const text = pagesText(pages);
  if (detectPDF(text) !== 'extrato') throw new Error('PDF não reconhecido como extrato da conta Nubank.');
  const info = {};
  const g = (re) => { const r = re.exec(text); return r ? parseBRL(r[1]) : null; };
  info.saldoInicial = g(/Saldo inicial\s+(-?[\d.]+,\d{2})/);
  info.saldoFinal = g(/Saldo final do per[íi]odo\s+(-?[\d.]+,\d{2})\s*$/m);
  info.totalEntradas = g(/Total de entradas\s+(\+?[\d.]+,\d{2})/);
  info.totalSaidas = g(/Total de sa[íi]das\s+(-?[\d.]+,\d{2})/);
  const mp = /(\d{2}) DE ([A-Z]+) DE (\d{4}) A (\d{2}) DE ([A-Z]+) DE (\d{4})/.exec(stripAccents(text).toUpperCase());
  if (mp) info.inicio = iso(+mp[3], MESES_LONGOS[mp[2]], +mp[1]), info.fim = iso(+mp[6], MESES_LONGOS[mp[5]], +mp[4]);

  const tx = [];
  let date = null, sign = 0, last = null, started = false;
  const isVal = (s) => /^[+-]?\s*[\d.]+,\d{2}$/.test(s);
  for (const lines of pages) {
    last = null;
    for (const ln of lines) {
      if (ln.y >= 690) continue;
      const cells = ln.cells;
      const txt = cells.map((c) => c.s).join(' ');
      if (/^Movimenta/.test(txt)) { started = true; continue; }
      if (!started) continue;
      const first = cells[0];
      const md = /^(\d{2}) ([A-Z]{3}) (\d{4})$/.exec(first.s);
      if (md && first.x < 110) {
        date = iso(+md[3], MESES[md[2]], +md[1]);
        cells.shift();
      }
      if (!cells.length) continue;
      if (cells[0].x < 110) { last = null; continue; } // rodapé / textos fora da tabela
      const rest = cells.map((c) => c.s).join(' ');
      if (/^Total de entradas/.test(rest)) { sign = 1; last = null; continue; }
      if (/^Total de sa[íi]das/.test(rest)) { sign = -1; last = null; continue; }
      const valCell = cells.length && cells[cells.length - 1].x > 470 && isVal(cells[cells.length - 1].s) ? cells[cells.length - 1] : null;
      const tipoCells = cells.filter((c) => c.x < 250);
      const detCells = cells.filter((c) => c.x >= 250 && c !== valCell);
      if (valCell && date && sign) {
        last = { date, tipo: tipoCells.map((c) => c.s).join(' '), detalhe: detCells.map((c) => c.s).join(' '), amount: Math.abs(parseBRL(valCell.s)), sign };
        tx.push(last);
      } else if (last && !valCell) {
        if (tipoCells.length) last.tipo += ' ' + tipoCells.map((c) => c.s).join(' ');
        if (detCells.length) last.detalhe += ' ' + detCells.map((c) => c.s).join(' ');
      }
    }
  }
  const out = tx.map((t) => {
    const tipo = t.tipo.replace(/\s+/g, ' ').trim();
    const detalhe = t.detalhe.replace(/\s+/g, ' ').trim();
    const c = classifyContaMov(tipo, detalhe, t.sign * t.amount);
    return { date: t.date, desc: detalhe ? `${tipo} - ${detalhe}` : tipo, tipo, amount: t.amount, dir: c.dir, method: c.method, kind: c.kind, counterpart: c.counterpart, extId: null };
  });
  return { type: 'extrato', format: 'PDF', periodo: info.inicio ? `${info.inicio} a ${info.fim}` : null, tx: out, info };
}

export function round2(v) { return Math.round(v * 100) / 100; }

/** Chave para evitar duplicidade entre importações (CSV x PDF do mesmo extrato) */
export function contaDedupKey(t) {
  const letters = stripAccents(t.desc).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 40);
  return `${t.date}|${t.dir}|${t.amount.toFixed(2)}|${letters}`;
}

/* ------------------------------------------------------------------ */
/* Vale Alelo — print do extrato (texto lido por OCR)                  */
/* ------------------------------------------------------------------ */
/**
 * words: [{ t, x, y, r, b }] — palavras com posição (pixels da imagem)
 * W: largura da imagem. Retorna { refDate, tx: [...], avisos }
 * Layout do app Alelo: ícone | nome (1–2 linhas) + data dd/mm abaixo | valor à direita "- R$ 63,28"
 */
export function parseAleloWords(words, W, today = new Date()) {
  const ws = words.filter((w) => w && w.t && String(w.t).trim()).map((w) => ({ ...w, t: String(w.t).trim(), cy: (w.y + w.b) / 2, h: w.b - w.y }));
  const allText = ws.slice().sort((a, b) => a.cy - b.cy || a.x - b.x).map((w) => w.t).join(' ');
  // data da consulta (rodapé): "Consulta efetuada em 04/12/2026 às 13h02"
  let ref = null;
  const mr = /Consulta\s+efetuada\s+em\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(allText);
  if (mr) ref = { d: +mr[1], m: +mr[2], y: +mr[3] };
  else ref = { d: today.getDate(), m: today.getMonth() + 1, y: today.getFullYear() };

  const hs = ws.map((w) => w.h).sort((a, b) => a - b);
  const lh = hs.length ? hs[Math.floor(hs.length / 2)] : 20;
  // agrupa palavras em linhas pela altura
  const sorted = ws.slice().sort((a, b) => a.cy - b.cy);
  const lines = [];
  for (const w of sorted) {
    const ln = lines.find((l) => Math.abs(l.cy - w.cy) <= lh * 0.55);
    if (ln) { ln.ws.push(w); ln.cy = (ln.cy * (ln.ws.length - 1) + w.cy) / ln.ws.length; }
    else lines.push({ cy: w.cy, ws: [w] });
  }
  lines.forEach((l) => l.ws.sort((a, b) => a.x - b.x));
  lines.sort((a, b) => a.cy - b.cy);

  const iconMax = W * 0.12, valMin = W * 0.6;
  const moneyRe = /([+\-−–—])?\s*R\s*\$?\s*([\d.]+[,.]\d{2})\b/;
  const fixDate = (s) => s.replace(/[Oo]/g, '0').replace(/[lI|i]/g, '1').replace(/\s+/g, '');
  const dateRe = /^(\d{1,2})\/(\d{1,2})$/;

  const amounts = [], rows = [];
  for (const l of lines) {
    const left = l.ws.filter((w) => w.r > iconMax && w.x < valMin);
    const right = l.ws.filter((w) => w.x >= valMin * 0.92 && !left.includes(w));
    let leftText = left.map((w) => w.t).join(' ').trim();
    let rightText = right.map((w) => w.t).join(' ').trim();
    // valor colado no nome (OCR juntou a linha inteira)
    const m1 = moneyRe.exec(leftText + ' ' + rightText);
    if (m1 && /R\s*\$/.test(rightText + leftText)) {
      const v = parseFloat(m1[2].replace(/\.(?=\d{3})/g, '').replace(',', '.'));
      let sign = m1[1] ? (m1[1] === '+' ? 1 : -1) : 0;
      amounts.push({ v, sign, cy: l.cy, used: false });
      leftText = leftText.replace(moneyRe, '').trim();
    }
    if (!leftText) continue;
    const fd = fixDate(leftText);
    const md = dateRe.exec(fd);
    if (md && +md[1] >= 1 && +md[1] <= 31 && +md[2] >= 1 && +md[2] <= 12) rows.push({ kind: 'date', d: +md[1], m: +md[2], cy: l.cy });
    else if (/^\d{1,2}\s*\/\s*\S{1,3}$/.test(leftText)) rows.push({ kind: 'date', bad: leftText, cy: l.cy });
    else rows.push({ kind: 'name', t: leftText, cy: l.cy });
  }

  const ignore = /^(extrato|\d+\s*dias|consulta efetuada|para mais informa|sua empresa|saldo|\d{1,2}:\d{2})/i;
  const tx = [], avisos = [];
  let names = [];
  let lastDate = null;
  for (const r of rows) {
    if (r.kind === 'name') {
      if (ignore.test(r.t)) { names = []; continue; }
      // nome muito distante da data seguinte pertence a outra coisa: mantém só as 2 últimas linhas
      names.push(r);
      if (names.length > 2) names.shift();
      continue;
    }
    if (!names.length) continue;
    const top = names[0].cy, bot = r.cy;
    if (bot - top > lh * 4) names = names.filter((n) => bot - n.cy <= lh * 3.2);
    const desc = names.map((n) => n.t).join(' ').replace(/\s+/g, ' ').trim();
    names = [];
    if (!desc) continue;
    // valor: o mais próximo do centro do bloco, dentro dele
    const c = (top + bot) / 2;
    let best = null;
    for (const a of amounts) {
      if (a.used || a.cy < top - lh * 1.2 || a.cy > bot + lh * 0.8) continue;
      if (!best || Math.abs(a.cy - c) < Math.abs(best.cy - c)) best = a;
    }
    const item = { desc, ok: true };
    if (r.bad) { item.ok = false; item.motivo = 'data ilegível'; }
    else {
      const y = r.m > ref.m ? ref.y - 1 : ref.y;
      item.date = iso(y, r.m, r.d);
      lastDate = item.date;
    }
    if (!item.date) item.date = lastDate || iso(ref.y, ref.m, ref.d);
    if (best) {
      best.used = true;
      const entrada = best.sign === 1 || /benef[íi]cio\s*ca/i.test(stripAccents(desc).replace(/i/g, 'i'));
      item.amount = best.v;
      item.dir = entrada ? 'entrada' : 'saida';
    } else { item.ok = false; item.motivo = (item.motivo ? item.motivo + ', ' : '') + 'valor não encontrado'; item.amount = 0; item.dir = 'saida'; }
    if (/benef[ií]cio\s*ca/i.test(desc)) { item.dir = 'entrada'; item.recarga = true; item.desc = 'Benefício Alelo recebido'; }
    tx.push(item);
  }
  const sobras = amounts.filter((a) => !a.used).length;
  if (sobras) avisos.push(`${sobras} valor(es) na imagem não foram associados a um lançamento`);
  return { refDate: iso(ref.y, ref.m, ref.d), tx, avisos };
}

/** Chave para evitar duplicidade do vale entre prints que se sobrepõem */
export function valeKey(t) {
  return `${t.date}|${t.dir}|${Number(t.amount).toFixed(2)}|${merchantKey(t.desc).replace(/\s/g, '').slice(0, 24)}`;
}
