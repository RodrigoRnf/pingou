// Pingou — interface
import * as P from './parsers.js';
import {
  S, load, save, saveNow, replaceAll, catById, prepareImport, commitImport, removeImport, setCategory, reapplyRules,
  addManual, statusOf, isNeutral, respOf, personName, ensurePerson, addMonths, today, uid, DEFAULT_CATS, kvGet, kvPut, setOnSave,
} from './data.js';
import { deriveKeys, syncOnce } from './sync.js';

/* ------------------------------------------------------------------ */
/* Plugins nativos (Android)                                            */
/* ------------------------------------------------------------------ */
const CX = window.capacitorExports;
const regPlugin = (n) => (CX && CX.registerPlugin ? CX.registerPlugin(n) : null);
const NP = { App: regPlugin('App'), Filesystem: regPlugin('Filesystem'), Share: regPlugin('Share'), Leitor: regPlugin('LeitorTexto') };

/* ------------------------------------------------------------------ */
/* Utilidades                                                           */
/* ------------------------------------------------------------------ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmt = (v) => BRL.format(Math.round((v || 0) * 100) / 100);
const MES_NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ym = (d) => d.slice(0, 7);
const ymAdd = (m, n) => addMonths(m + '-01', n).slice(0, 7);
const ymLabel = (m) => `${MES_NOMES[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const ymShort = (m) => `${MES_CURTO[+m.slice(5) - 1]}/${m.slice(2, 4)}`;
const dLabel = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const dayLabel = (d) => { const dt = new Date(d + 'T12:00:00'); return `${d.slice(8, 10)} de ${MES_NOMES[dt.getMonth()].toLowerCase()} · ${DIAS[dt.getDay()]}`; };
const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, '0');

const METODO = { vale: 'Vale Alelo', credito: 'Crédito', debito: 'Débito', pix: 'PIX', boleto: 'Boleto', transferencia: 'Transferência', 'debito em conta': 'Débito em conta', 'credito em conta': 'Crédito em conta', dinheiro: 'Dinheiro', investimento: 'Investimento', 'pagamento de fatura': 'Pagamento de fatura', estorno: 'Estorno', outro: 'Outro' };
const metodoLabel = (m) => METODO[m] || 'Outro';
const SPECIAL = { investimento: { nome: 'Investimento (ignorado)', cor: '#9CA3AF', ico: '🏦' }, pagfatura: { nome: 'Pagamento de fatura', cor: '#9CA3AF', ico: '🔁' } };
const catInfo = (id) => catById(id) || SPECIAL[id] || { nome: 'A classificar', cor: '#F59E0B', ico: '❓' };
const CORES = ['#16A34A', '#059669', '#0D9488', '#0891B2', '#0284C7', '#2563EB', '#4F46E5', '#7C3AED', '#9333EA', '#C026D3', '#DB2777', '#E11D48', '#DC2626', '#EA580C', '#F59E0B', '#CA8A04', '#65A30D', '#78716C', '#475569', '#374151'];
const EMOJIS = ['🛒', '🍽️', '🛵', '⛽', '🅿️', '🔧', '🚗', '💊', '📺', '📦', '📱', '🏋️', '✈️', '💇', '🧾', '🏠', '💡', '👥', '❔', '💰', '📥', '↩️', '➕', '🎮', '🐶', '👶', '🎓', '🎁', '👕', '⚽', '🍺', '☕', '🏥', '🦷', '🧹', '🛠️', '💻', '📚', '🎬', '🎵', '🚌', '🏍️', '🛡️', '💳', '🏦', '📈', '⛪', '🎉', '🧴', '🍼'];

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ */
/* Estado da interface                                                  */
/* ------------------------------------------------------------------ */
const ui = { tab: 'painel', mode: 'mes', ref: ym(today()), f: { resp: null, card: null, meio: null, cat: null }, q: '', prev: true, semCat: false };
let charts = [];

// Sempre pelo mês em que o gasto aconteceu (data da compra), nunca pelo mês da fatura
const monthOf = (t) => ym(t.date);
function range() {
  const r = ui.ref;
  switch (ui.mode) {
    case '3m': return [ymAdd(r, -2), r];
    case '6m': return [ymAdd(r, -5), r];
    case '12m': return [ymAdd(r, -11), r];
    case 'ano': return [r.slice(0, 4) + '-01', r.slice(0, 4) + '-12'];
    case 'tudo': return ['0000-00', '9999-99'];
    default: return [r, r];
  }
}
function periodLabel() {
  const [a, b] = range();
  if (ui.mode === 'mes') return ymLabel(ui.ref);
  if (ui.mode === 'ano') return `Ano ${ui.ref.slice(0, 4)}`;
  if (ui.mode === 'tudo') return 'Todo o período';
  return `${ymShort(a)} a ${ymShort(b)}`;
}
const inRange = (t, [a, b] = range()) => { const m = monthOf(t); return m >= a && m <= b; };
const cardKey = (t) => t.card || (t.origem === 'cartao' ? '__sem' : null);
const usaCartao = (t) => t.origem === 'cartao' || t.origem === 'vale' || t.method === 'credito';
function passFilters(t, skip = {}) {
  const f = ui.f;
  if (f.resp && !skip.resp && respOf(t) !== f.resp) return false;
  if (f.card && !skip.card && cardKey(t) !== f.card) return false;
  if (f.meio && !skip.meio && metodoGrupo(t) !== f.meio) return false;
  if (f.cat && !skip.cat && (t.cat || '__none') !== f.cat) return false;
  return true;
}
const metodoGrupo = (t) => (t.method === 'vale' ? 'Vale' : t.method === 'credito' ? 'Crédito' : t.method === 'debito' || t.method === 'debito em conta' ? 'Débito' : t.method === 'pix' ? 'PIX' : t.method === 'boleto' ? 'Boleto' : metodoLabel(t.method));
const gasto = (t) => (isNeutral(t) ? 0 : t.dir === 'saida' ? t.amount : t.origem === 'cartao' || t.kind === 'estorno' ? -t.amount : 0);
const entrada = (t) => (isNeutral(t) || t.dir !== 'entrada' || t.origem === 'cartao' || t.kind === 'estorno' ? 0 : t.amount);
const sum = (arr, f) => Math.round(arr.reduce((s, t) => s + f(t), 0) * 100) / 100;
const cardName = (k) => {
  if (k === '__sem') return 'Outros do cartão';
  if (k === 'NUTAG') return (S.cards.NUTAG && S.cards.NUTAG.apelido) || 'NuTag (pedágio)';
  if (k === 'ALELO') return (S.cards.ALELO && S.cards.ALELO.apelido) || 'Vale Alelo';
  const c = S.cards[k];
  return c && c.apelido ? `${c.apelido} •••• ${k}` : `Cartão •••• ${k}`;
};

/* ------------------------------------------------------------------ */
/* Modais                                                               */
/* ------------------------------------------------------------------ */
const stack = [];
function openModal(html, mount) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });
  $('#modals').appendChild(bg);
  const m = bg.firstElementChild;
  stack.push(bg);
  $$('[data-close]', m).forEach((b) => b.addEventListener('click', () => closeModal()));
  if (mount) mount(m);
  return m;
}
function closeModal() {
  const bg = stack.pop();
  if (bg) { if (bg._onclose) bg._onclose(); bg.remove(); }
}
const head = (t) => `<h2>${t}<button data-close aria-label="Fechar">✕</button></h2>`;
function confirmBox(msg, ok = 'Confirmar', danger = false) {
  return new Promise((res) => {
    let done = false;
    const m = openModal(`${head('Confirmar')}<p>${msg}</p><div class="btns"><button class="btn sec" data-no>Cancelar</button><button class="btn ${danger ? 'danger' : ''}" data-yes>${ok}</button></div>`);
    stack[stack.length - 1]._onclose = () => { if (!done) res(false); };
    $('[data-no]', m).onclick = () => { done = true; closeModal(); res(false); };
    $('[data-yes]', m).onclick = () => { done = true; closeModal(); res(true); };
  });
}

/* ------------------------------------------------------------------ */
/* Barra de período                                                     */
/* ------------------------------------------------------------------ */
function syncBadge() {
  const b = $('#syncBadge');
  if (!b) return;
  const st = SY.busy ? ['⟳', 'Sincronizando…', 'busy'] : SY.status === 'ok' ? ['☁️', 'Sincronizado', 'ok'] : SY.status === 'erro' ? ['⚠️', 'Erro na sincronização', 'err'] : SY.status === 'relogin' ? ['🔒', 'Entre novamente', 'err'] : ['☁️', 'Sincronização desligada', 'off'];
  b.textContent = st[0]; b.title = st[1]; b.className = 'sync ' + st[2];
}
function renderPeriod() {
  const modes = [['mes', 'Mês'], ['3m', '3 meses'], ['6m', '6 meses'], ['12m', '12 meses'], ['ano', 'Ano'], ['tudo', 'Tudo']];
  $('#periodBar').innerHTML = `<button class="nav" data-p="-1">‹</button><div class="lbl">${periodLabel()}</div><button class="nav" data-p="1">›</button>` +
    modes.map(([k, l]) => `<button class="chip ${ui.mode === k ? 'on' : ''}" data-m="${k}">${l}</button>`).join('');
  $$('#periodBar [data-p]').forEach((b) => (b.onclick = () => { ui.ref = ymAdd(ui.ref, ui.mode === 'ano' ? 12 * +b.dataset.p : +b.dataset.p); render(); }));
  $$('#periodBar [data-m]').forEach((b) => (b.onclick = () => { ui.mode = b.dataset.m; render(); }));
}

/* ------------------------------------------------------------------ */
/* Filtros                                                              */
/* ------------------------------------------------------------------ */
function filterChips(extra = '') {
  const f = ui.f;
  const lbl = (k, v) => ({ resp: personName(v), card: cardName(v), meio: v, cat: v === '__none' ? 'A classificar' : catInfo(v).nome }[k]);
  const chip = (k, t) => `<button class="fchip ${f[k] ? 'on' : ''}" data-f="${k}">${f[k] ? esc(lbl(k, f[k])) : t} ▾</button>`;
  const any = Object.values(f).some(Boolean);
  return `<div class="filters">${any ? '<button class="fchip clear" data-fclear>✕ Limpar</button>' : ''}${chip('resp', 'Pessoa')}${chip('card', 'Cartão')}${chip('meio', 'Meio')}${chip('cat', 'Categoria')}${extra}</div>`;
}
function bindFilters(root) {
  $$('[data-f]', root).forEach((b) => (b.onclick = () => pickFilter(b.dataset.f)));
  const c = $('[data-fclear]', root);
  if (c) c.onclick = () => { ui.f = { resp: null, card: null, meio: null, cat: null }; render(); };
}
function pickFilter(k) {
  let opts = [];
  const base = S.tx.filter((t) => inRange(t));
  if (k === 'resp') opts = S.people.map((p) => [p.id, p.nome]);
  if (k === 'card') opts = [...new Set(base.map(cardKey).filter(Boolean))].map((c) => [c, cardName(c)]);
  if (k === 'meio') opts = [...new Set(base.map(metodoGrupo))].map((m) => [m, m]);
  if (k === 'cat') opts = [['__none', '❓ A classificar'], ...S.cats.map((c) => [c.id, `${c.ico} ${c.nome}`])];
  const titles = { resp: 'Pessoa', card: 'Cartão', meio: 'Meio de pagamento', cat: 'Categoria' };
  const m = openModal(`${head(titles[k])}<div class="list">
    <div class="it" data-v=""><div class="grow"><b>Todos</b></div>${!ui.f[k] ? '✓' : ''}</div>
    ${opts.map(([v, l]) => `<div class="it" data-v="${esc(v)}"><div class="grow">${esc(l)}</div>${ui.f[k] === v ? '✓' : ''}</div>`).join('')}
  </div>`);
  $$('[data-v]', m).forEach((el) => (el.onclick = () => { ui.f[k] = el.dataset.v || null; closeModal(); render(); }));
}

/* ------------------------------------------------------------------ */
/* Render principal                                                     */
/* ------------------------------------------------------------------ */
function render() {
  charts.forEach((c) => c.destroy());
  charts = [];
  renderPeriod();
  syncBadge();
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const v = $('#view');
  ({ painel: viewPainel, lanc: viewLanc, importar: viewImportar, cartoes: viewCartoes, ajustes: viewAjustes })[ui.tab](v);
  $('#periodBar').style.display = ui.tab === 'importar' || ui.tab === 'ajustes' ? 'none' : '';
  document.body.style.paddingTop = ui.tab === 'importar' || ui.tab === 'ajustes' ? 'calc(62px + var(--safe-top))' : '';
}
function goTab(t) { ui.tab = t; window.scrollTo(0, 0); render(); }

/* ------------------------------------------------------------------ */
/* PAINEL                                                               */
/* ------------------------------------------------------------------ */
function viewPainel(v) {
  if (!S.tx.length) {
    v.innerHTML = `<div class="card empty"><div class="big">💧</div><h3 style="justify-content:center">Bem-vindo ao Pingou</h3>
      <p>Comece importando a fatura do cartão (PDF) e o extrato da conta (CSV) do Nubank.</p>
      <button class="btn ouro" data-go="importar">Importar arquivos</button></div>`;
    $('[data-go]', v).onclick = () => goTab('importar');
    return;
  }
  const rng = range();
  const all = S.tx.filter((t) => passFilters(t));
  const per = all.filter((t) => inRange(t, rng));
  const real = per.filter((t) => statusOf(t) === 'realizado');
  const prev = per.filter((t) => statusOf(t) === 'previsto');
  const ent = sum(real, entrada), sai = sum(real, gasto), saiPrev = sum(prev, gasto);
  const cred = sum(real.filter((t) => t.method === 'credito'), gasto);
  const valeG = sum(real.filter((t) => t.origem === 'vale'), gasto);
  const outros = Math.round((sai - cred - valeG) * 100) / 100;
  const futuras = sum(all.filter((t) => statusOf(t) === 'previsto' && t.date > today()), gasto);
  const semCat = S.tx.filter((t) => !t.cat && !isNeutral(t)).length;

  let saldoHtml = '';
  if (S.settings.saldoInicial != null && S.settings.saldoData) {
    const mov = S.tx.filter((t) => t.origem === 'conta' && t.date >= S.settings.saldoData);
    const saldo = S.settings.saldoInicial + sum(mov, (t) => (t.dir === 'entrada' ? t.amount : -t.amount));
    saldoHtml = `<div class="kpi"><div class="t">Saldo em conta</div><div class="v">${fmt(saldo)}</div><div class="s">pelos extratos importados</div></div>`;
  }
  const lastFat = S.imports.find((i) => i.tipo === 'fatura');
  const fatHtml = lastFat ? `<div class="kpi"><div class="t">Última fatura</div><div class="v">${fmt(lastFat.info.totalAPagar ?? sum(S.tx.filter((t) => t.importId === lastFat.id), gasto))}</div><div class="s">vence ${dLabel(lastFat.vencimento)}</div></div>` : '';

  v.innerHTML = `
  ${semCat ? `<div class="alert"><div class="grow"><b>${semCat} lançamento${semCat > 1 ? 's' : ''} a classificar</b><div style="font-size:12px">Escolha a categoria uma vez e o Pingou aprende.</div></div><button data-cls>Classificar</button></div>` : ''}
  ${filterChips()}
  <div class="kpis">
    <div class="kpi"><div class="t">Entradas</div><div class="v pos">${fmt(ent)}</div><div class="s">salário e recebimentos</div></div>
    <div class="kpi"><div class="t">Saídas</div><div class="v neg">${fmt(sai)}</div><div class="s">${saiPrev ? `+ ${fmt(saiPrev)} previsto` : 'gastos realizados'}</div></div>
    <div class="kpi"><div class="t">Resultado</div><div class="v ${ent - sai >= 0 ? 'pos' : 'neg'}">${fmt(ent - sai)}</div><div class="s">entradas − saídas</div></div>
    <div class="kpi"><div class="t">No crédito</div><div class="v">${fmt(cred)}</div><div class="s">débito/PIX/boleto: ${fmt(outros)}${valeG ? ` · vale: ${fmt(valeG)}` : ''}</div></div>
    <div class="kpi"><div class="t">Parcelas futuras</div><div class="v prv">${fmt(futuras)}</div><div class="s">já comprometido</div></div>
    ${fatHtml}${saldoHtml}
  </div>
  ${evoOn() ? evoHtml() : ''}
  <div class="pgrid">
  <div class="card"><h3>Gastos por categoria <small>toque para filtrar</small></h3><div class="chartbox"><canvas id="chCat"></canvas></div><div class="legend" id="lgCat"></div></div>
  <div class="card"><h3>Evolução mensal <small>realizado e previsto</small></h3><div class="chartbox tall"><canvas id="chMes"></canvas></div></div>
  <div class="card"><h3>Por pessoa</h3><div id="lgResp"></div></div>
  <div class="card"><h3>Por cartão e vale</h3><div id="lgCard"></div></div>
  <div class="card"><h3>Por meio de pagamento</h3><div id="lgMeio"></div></div>
  <div class="card"><h3>Onde mais gastou <small>top 10</small></h3><div id="top"></div></div>
  <div class="card"><h3>Parcelamentos em andamento</h3><div id="parc"></div></div>
  <div class="card"><h3>Próximos meses <small>lançamentos previstos</small></h3><div id="prox"></div></div>
  <div class="card"><h3>Gastos recorrentes <small>assinaturas e contas</small></h3><div id="rec"></div></div>
  </div>`;

  const cls = $('[data-cls]', v);
  if (cls) cls.onclick = openClassify;
  bindFilters(v);

  // --- Categorias
  const byCat = groupSum(real.filter((t) => gasto(t) !== 0), (t) => t.cat || '__none', gasto).filter(([, val]) => val > 0.005);
  const totCat = byCat.reduce((s, [, x]) => s + x, 0);
  if (byCat.length) {
    charts.push(new Chart($('#chCat'), {
      type: 'doughnut',
      data: { labels: byCat.map(([k]) => catInfo(k === '__none' ? null : k).nome), datasets: [{ data: byCat.map(([, x]) => x), backgroundColor: byCat.map(([k]) => catInfo(k === '__none' ? null : k).cor), borderWidth: 2, borderColor: '#fff' }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${c.label}: ${fmt(c.raw)}` } } } },
      plugins: [centerText(fmt(totCat), 'gastos')],
    }));
    $('#lgCat').innerHTML = byCat.map(([k, x]) => { const ci = catInfo(k === '__none' ? null : k); return `<div class="lrow" data-cat="${k}"><span class="dot" style="background:${ci.cor}"></span><span class="n">${ci.ico} ${esc(ci.nome)}</span><span class="p">${((x / totCat) * 100).toFixed(1)}%</span><span class="val">${fmt(x)}</span></div>`; }).join('');
    $$('#lgCat [data-cat]').forEach((el) => (el.onclick = () => { painelFilter('cat', el.dataset.cat); }));
  } else $('#chCat').parentElement.outerHTML = '<p class="muted">Sem gastos no período.</p>';

  if (evoOn()) renderEvo(v);
  // --- Evolução mensal
  const months = []; for (let i = -6; i <= 5; i++) months.push(ymAdd(ui.ref, i));
  const inM = (m) => all.filter((t) => monthOf(t) === m);
  charts.push(new Chart($('#chMes'), {
    type: 'bar',
    data: {
      labels: months.map(ymShort),
      datasets: [
        { label: 'Entradas', data: months.map((m) => sum(inM(m).filter((t) => statusOf(t) === 'realizado'), entrada)), backgroundColor: '#22C55E', borderRadius: 4 },
        { label: 'Saídas', data: months.map((m) => sum(inM(m).filter((t) => statusOf(t) === 'realizado'), gasto)), backgroundColor: '#374151', borderRadius: 4, stack: 's' },
        { label: 'Previsto', data: months.map((m) => sum(inM(m).filter((t) => statusOf(t) === 'previsto'), gasto)), backgroundColor: '#A78BFA', borderRadius: 4, stack: 's' },
      ],
    },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt(c.raw)}` } } }, scales: { y: { ticks: { callback: (x) => 'R$ ' + (x >= 1000 ? (x / 1000).toFixed(1) + 'k' : x) } }, x: { grid: { display: false } } } },
  }));

  // --- Barras simples
  const bars = (el, rows, onClick) => {
    const max = Math.max(1, ...rows.map((r) => r[2]));
    $(el).innerHTML = rows.length ? rows.map(([k, label, x]) => `<div class="lrow" data-k="${esc(k)}" style="display:block"><div style="display:flex;gap:8px"><span class="n">${label}</span><span class="val">${fmt(x)}</span></div><div class="bar"><i style="width:${Math.max(2, (x / max) * 100)}%"></i></div></div>`).join('') : '<p class="muted">Sem dados no período.</p>';
    if (onClick) $$(el + ' [data-k]').forEach((d) => (d.onclick = () => onClick(d.dataset.k)));
  };
  bars('#lgResp', groupSum(real.filter((t) => gasto(t)), (t) => respOf(t) || '__', gasto).map(([k, x]) => [k, esc(k === '__' ? 'Não definido' : personName(k)), x]), (k) => { if (k !== '__') painelFilter('resp', k); });
  bars('#lgCard', groupSum(real.filter((t) => usaCartao(t) && gasto(t)), (t) => cardKey(t) || '__sem', gasto).map(([k, x]) => [k, esc(cardName(k)) + (S.cards[k] && S.cards[k].resp ? ` <span class="muted">· ${esc(personName(S.cards[k].resp))}</span>` : ''), x]), (k) => painelFilter('card', k));
  bars('#lgMeio', groupSum(real.filter((t) => gasto(t)), metodoGrupo, gasto).map(([k, x]) => [k, esc(k), x]), (k) => painelFilter('meio', k));

  // --- Top estabelecimentos
  const top = groupSum(real.filter((t) => gasto(t) > 0), (t) => t.key || P.baseDesc(t.desc), gasto).slice(0, 10);
  const nameOfKey = (k) => { const t = real.find((x) => (x.key || P.baseDesc(x.desc)) === k); return t ? (t.counterpart || P.baseDesc(t.desc)) : k; };
  const cntOfKey = (k) => real.filter((x) => (x.key || P.baseDesc(x.desc)) === k).length;
  $('#top').innerHTML = top.length ? `<table class="t"><tr><th>Estabelecimento</th><th class="r">Vezes</th><th class="r">Total</th></tr>${top.map(([k, x]) => `<tr><td>${esc(nameOfKey(k))}</td><td class="r">${cntOfKey(k)}</td><td class="r">${fmt(x)}</td></tr>`).join('')}</table>` : '<p class="muted">Sem dados.</p>';

  // --- Parcelamentos
  const fut = all.filter((t) => t.parcela && statusOf(t) === 'previsto' && t.dir === 'saida');
  const chains = {};
  for (const t of fut) {
    const k = (t.key || P.baseDesc(t.desc)) + '|' + t.parcela.N + '|' + (t.group || '');
    (chains[k] = chains[k] || []).push(t);
  }
  const prows = Object.values(chains).map((l) => { l.sort((a, b) => a.date.localeCompare(b.date)); return { d: P.baseDesc(l[0].desc), prox: l[0].parcela.n, N: l[0].parcela.N, valor: l[0].amount, rest: sum(l, (t) => t.amount), fim: l[l.length - 1].date, card: l[0].card, resp: respOf(l[0]) }; }).sort((a, b) => b.rest - a.rest);
  $('#parc').innerHTML = prows.length ? `<table class="t"><tr><th>Compra</th><th class="r">Próx.</th><th class="r">Parcela</th><th class="r">Falta</th></tr>${prows.map((r) => `<tr><td>${esc(r.d)}<div class="muted">${r.card ? esc(cardName(r.card)) + ' · ' : ''}termina ${ymShort(ym(r.fim))}</div></td><td class="r">${r.prox}/${r.N}</td><td class="r">${fmt(r.valor)}</td><td class="r"><b>${fmt(r.rest)}</b></td></tr>`).join('')}</table>` : '<p class="muted">Nenhum parcelamento em aberto.</p>';

  // --- Próximos meses
  const nextM = []; const cur = ym(today()); for (let i = 0; i < 6; i++) nextM.push(ymAdd(cur, i));
  const prox = nextM.map((m) => { const l = all.filter((t) => statusOf(t) === 'previsto' && monthOf(t) === m); return [m, sum(l, gasto), sum(l, entrada), l.length]; }).filter((r) => r[3]);
  $('#prox').innerHTML = prox.length ? `<table class="t"><tr><th>Mês</th><th class="r">Itens</th><th class="r">Saídas</th><th class="r">Entradas</th></tr>${prox.map(([m, s, e, n]) => `<tr data-m="${m}"><td>${ymLabel(m)}</td><td class="r">${n}</td><td class="r prv"><b>${fmt(s)}</b></td><td class="r">${e ? fmt(e) : '—'}</td></tr>`).join('')}</table>` : '<p class="muted">Nada previsto. Parcelas do cartão e lançamentos manuais futuros aparecem aqui.</p>';
  $$('#prox [data-m]').forEach((r) => (r.onclick = () => { ui.mode = 'mes'; ui.ref = r.dataset.m; render(); scrollToTop(); }));

  // --- Recorrentes
  const realAll = all.filter((t) => statusOf(t) === 'realizado' && gasto(t) > 0 && !t.parcela);
  const byKey = {};
  for (const t of realAll) { const k = t.key || P.baseDesc(t.desc); (byKey[k] = byKey[k] || []).push(t); }
  const rec = Object.entries(byKey).map(([k, l]) => {
    const ms = [...new Set(l.map(monthOf))];
    const cat = l[0].cat;
    const isRec = ms.length >= 2 || ['assinaturas', 'contas_fixas', 'moradia', 'energia', 'academia'].includes(cat);
    return isRec ? { nome: l[0].counterpart || P.baseDesc(l[0].desc), media: sum(l, gasto) / ms.length, meses: ms.length, cat } : null;
  }).filter(Boolean).sort((a, b) => b.media - a.media);
  $('#rec').innerHTML = rec.length ? `<table class="t"><tr><th>Item</th><th class="r">Meses</th><th class="r">Média/mês</th></tr>${rec.map((r) => `<tr><td>${catInfo(r.cat).ico} ${esc(r.nome)}</td><td class="r">${r.meses}</td><td class="r">${fmt(r.media)}</td></tr>`).join('')}<tr><td><b>Total mensal estimado</b></td><td></td><td class="r"><b>${fmt(rec.reduce((s, r) => s + r.media, 0))}</b></td></tr></table>` : '<p class="muted">Aparece conforme você importa mais meses.</p>';
}

/** Filtra o painel pelo item tocado (toque de novo para limpar) e volta ao topo, onde ficam os indicadores e o gráfico */
function painelFilter(k, v) {
  ui.f[k] = ui.f[k] === v ? null : v;
  render();
  scrollToTop();
  toast(ui.f[k] ? 'Filtro aplicado' : 'Filtro removido');
}
function scrollToTop() { window.scrollTo({ top: 0, behavior: 'smooth' }); }

/* ------------------------------------------------------------------ */
/* Gráficos de evolução (entradas, saídas e comparação) — versão web    */
/* ------------------------------------------------------------------ */
const evoOn = () => !isNative();
ui.evo = ui.evo || { ent: 'total', sai: 'total', cmpE: 'total', cmpS: 'total' };
function evoMonths() {
  let [a, b] = range();
  if (ui.mode === 'tudo') {
    const ms = S.tx.filter((t) => statusOf(t) === 'realizado').map(monthOf).sort();
    if (!ms.length) return [];
    a = ms[0]; b = ms[ms.length - 1];
  }
  if (ui.mode === 'mes') { b = ui.ref; a = ymAdd(b, -11); }
  const out = []; for (let m = a; m <= b && out.length < 60; m = ymAdd(m, 1)) out.push(m);
  // começa no primeiro mês com movimento (evita meses vazios antes de você começar a usar o app)
  const temMov = new Set(S.tx.filter((t) => statusOf(t) === 'realizado').map(monthOf));
  while (out.length > 2 && !temMov.has(out[0])) out.shift();
  if (out.length < 2) out.unshift(ymAdd(out[0], -1));
  return out;
}
function evoSelect(id, tipo, val) {
  const cats = S.cats.filter((c) => c.tipo === tipo);
  return `<select data-evo="${id}" class="evosel"><option value="total" ${val === 'total' ? 'selected' : ''}>Total</option>${cats.map((c) => `<option value="${c.id}" ${val === c.id ? 'selected' : ''}>${c.ico} ${esc(c.nome)}</option>`).join('')}</select>`;
}
function evoHtml() {
  const ms = evoMonths();
  const sub = ms.length ? `${ymShort(ms[0])} a ${ymShort(ms[ms.length - 1])}` : '';
  return `<div class="evo">
    <div class="card"><h3><span>Evolução das entradas <small>${sub}</small></span>${evoSelect('ent', 'entrada', ui.evo.ent)}</h3><div class="chartbox"><canvas id="evoEnt"></canvas></div></div>
    <div class="card"><h3><span>Evolução das saídas <small>${sub}</small></span>${evoSelect('sai', 'saida', ui.evo.sai)}</h3><div class="chartbox"><canvas id="evoSai"></canvas></div></div>
    <div class="card"><h3><span>Entradas x saídas <small>${sub}</small></span><span class="evof"><span class="lg e">Entradas</span>${evoSelect('cmpE', 'entrada', ui.evo.cmpE)}<span class="lg s">Saídas</span>${evoSelect('cmpS', 'saida', ui.evo.cmpS)}</span></h3><div class="chartbox tall"><canvas id="evoCmp"></canvas></div></div>
  </div>`;
}
function renderEvo(v) {
  const ms = evoMonths();
  if (!ms.length) return;
  const base = S.tx.filter((t) => statusOf(t) === 'realizado' && passFilters(t, { cat: true }));
  const serie = (fn, cat) => ms.map((m) => sum(base.filter((t) => monthOf(t) === m && (cat === 'total' || t.cat === cat)), fn));
  const VERDE = '#16A34A', VERM = '#DC2626';
  const ds = (label, data, cor, a = '2E') => ({ label, data, borderColor: cor, backgroundColor: cor + a, fill: true, tension: 0.4, pointRadius: 3.5, pointHoverRadius: 6, pointBackgroundColor: cor, borderWidth: 2.5 });
  const opts = (legend) => ({
    maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: legend, position: 'bottom', labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt(c.raw)}` } } },
    scales: { y: { beginAtZero: true, ticks: { callback: (x) => 'R$ ' + (x >= 1000 ? (x / 1000).toFixed(x >= 10000 ? 0 : 1) + 'k' : x) }, grid: { color: '#EEF0F3' } }, x: { grid: { display: false } } },
  });
  const labels = ms.map(ymShort);
  const nomeCat = (id) => (id === 'total' ? 'Total' : catInfo(id).nome);
  charts.push(new Chart($('#evoEnt', v), { type: 'line', data: { labels, datasets: [ds('Entradas · ' + nomeCat(ui.evo.ent), serie(entrada, ui.evo.ent), VERDE)] }, options: opts(false) }));
  charts.push(new Chart($('#evoSai', v), { type: 'line', data: { labels, datasets: [ds('Saídas · ' + nomeCat(ui.evo.sai), serie(gasto, ui.evo.sai), VERM)] }, options: opts(false) }));
  charts.push(new Chart($('#evoCmp', v), { type: 'line', data: { labels, datasets: [ds('Entradas · ' + nomeCat(ui.evo.cmpE), serie(entrada, ui.evo.cmpE), VERDE, '14'), ds('Saídas · ' + nomeCat(ui.evo.cmpS), serie(gasto, ui.evo.cmpS), VERM, '14')] }, options: opts(true) }));
  $$('[data-evo]', v).forEach((sel) => (sel.onchange = () => { ui.evo[sel.dataset.evo] = sel.value; const y = window.scrollY; render(); window.scrollTo(0, y); }));
}

function groupSum(arr, keyF, valF) {
  const m = new Map();
  for (const t of arr) { const k = keyF(t); m.set(k, (m.get(k) || 0) + valF(t)); }
  return [...m.entries()].map(([k, x]) => [k, Math.round(x * 100) / 100]).sort((a, b) => b[1] - a[1]);
}
function centerText(a, b) {
  return { id: 'ct', afterDraw(c) { const { ctx, chartArea: ca } = c; const x = (ca.left + ca.right) / 2, y = (ca.top + ca.bottom) / 2; ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = '#111827'; ctx.font = '700 17px system-ui'; ctx.fillText(a, x, y + 2); ctx.fillStyle = '#6B7280'; ctx.font = '12px system-ui'; ctx.fillText(b, x, y + 20); ctx.restore(); } };
}

/* ------------------------------------------------------------------ */
/* LANÇAMENTOS                                                          */
/* ------------------------------------------------------------------ */
function currentList() {
  const q = P.stripAccents(ui.q).toLowerCase().trim();
  return S.tx.filter((t) => inRange(t) && passFilters(t))
    .filter((t) => ui.prev || statusOf(t) !== 'previsto')
    .filter((t) => !ui.semCat || (!t.cat && !isNeutral(t)))
    .filter((t) => !q || P.stripAccents(`${t.desc} ${t.counterpart || ''} ${catInfo(t.cat).nome} ${t.note || ''}`).toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date) || (a.status === 'previsto') - (b.status === 'previsto'));
}

function txHtml(t) {
  const ci = catInfo(t.cat);
  const st = statusOf(t);
  const neutral = isNeutral(t);
  const meta = [metodoLabel(t.method) + (t.card && t.card !== 'NUTAG' && t.card !== 'ALELO' ? ` •••• ${t.card}` : t.card === 'NUTAG' ? ' · NuTag' : ''), respOf(t) ? personName(respOf(t)) : null, t.cat ? ci.nome : null].filter(Boolean).join(' · ');
  const val = t.dir === 'entrada' ? `<span class="pos">+ ${fmt(t.amount)}</span>` : `<span class="${neutral ? 'muted' : ''}">− ${fmt(t.amount)}</span>`;
  const tags = [st === 'previsto' ? '<span class="tag">Previsto</span>' : '', t.parcela ? `<span class="tag" style="background:#E0F2FE;color:#0369A1">${t.parcela.n}/${t.parcela.N}</span>` : '', !t.cat && !neutral ? '<span class="tag y">A classificar</span>' : ''].join('');
  return `<div class="tx ${st === 'previsto' ? 'previsto' : ''} ${!t.cat && !neutral ? 'semcat' : ''}" data-id="${t.id}">
    <div class="ic" style="background:${alpha(ci.cor, 0.15)}">${ci.ico}</div>
    <div class="mid"><div class="d">${esc(P.baseDesc(t.origem === 'conta' && t.counterpart ? t.counterpart : t.desc) || t.tipo || t.desc)}</div><div class="m">${tags ? tags.replace(/margin-left:4px|class="tag/g, (x) => x) + ' ' : ''}${esc(meta)}</div></div>
    <div class="a">${val}${neutral ? '<small>não conta</small>' : ''}</div></div>`;
}

function viewLanc(v) {
  const list = currentList();
  const s = sum(list.filter((t) => statusOf(t) === 'realizado'), gasto), e = sum(list.filter((t) => statusOf(t) === 'realizado'), entrada);
  const extra = `<button class="fchip ${ui.prev ? 'on' : ''}" data-tprev>Previstos</button><button class="fchip ${ui.semCat ? 'on' : ''}" data-tsem>A classificar</button>`;
  let body = '', day = null;
  for (const t of list) {
    if (t.date !== day) {
      day = t.date;
      const dl = list.filter((x) => x.date === day);
      body += `<div class="day"><span>${dayLabel(day)}</span><span>${fmt(sum(dl, gasto))}</span></div>`;
    }
    body += txHtml(t);
  }
  v.innerHTML = `<div class="search"><input id="q" placeholder="Buscar lançamento" value="${esc(ui.q)}" /><button class="btn sec" data-xls title="Exportar Excel">⬇ Excel</button></div>
    ${filterChips(extra)}
    <div class="muted" style="margin:0 4px 4px">${list.length} lançamentos · saídas ${fmt(s)} · entradas ${fmt(e)}</div>
    ${body || '<div class="empty"><div class="big">🔍</div>Nenhum lançamento encontrado neste período.</div>'}
    <button class="fab" data-add aria-label="Novo lançamento">+</button>`;
  bindFilters(v);
  const q = $('#q', v);
  q.oninput = () => { ui.q = q.value; clearTimeout(q.h); q.h = setTimeout(() => { const pos = q.selectionStart; render(); const nq = $('#q'); nq.focus(); nq.setSelectionRange(pos, pos); }, 300); };
  $('[data-tprev]', v).onclick = () => { ui.prev = !ui.prev; render(); };
  $('[data-tsem]', v).onclick = () => { ui.semCat = !ui.semCat; render(); };
  $('[data-xls]', v).onclick = () => exportExcel(list);
  $('[data-add]', v).onclick = () => openManual();
  $$('.tx', v).forEach((el) => (el.onclick = () => openTx(S.tx.find((t) => t.id === el.dataset.id))));
}

/* --- Seletor de categoria com "+ Nova categoria" --- */
function catOptions(sel, dir) {
  const grp = (tipo, label) => `<optgroup label="${label}">${S.cats.filter((c) => c.tipo === tipo).map((c) => `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>${c.ico} ${esc(c.nome)}</option>`).join('')}</optgroup>`;
  const order = dir === 'entrada' ? [['entrada', 'Entradas'], ['saida', 'Saídas']] : [['saida', 'Saídas'], ['entrada', 'Entradas']];
  return `<option value="" ${!sel ? 'selected' : ''}>— Escolha a categoria —</option>${order.map(([a, b]) => grp(a, b)).join('')}<option value="__new">＋ Nova categoria…</option>`;
}
function bindCatSelect(selEl, dir) {
  selEl.dataset.prev = selEl.value;
  selEl.addEventListener('change', () => {
    if (selEl.value !== '__new') { selEl.dataset.prev = selEl.value; return; }
    selEl.value = selEl.dataset.prev || '';
    openCatEdit(null, dir === 'entrada' ? 'entrada' : 'saida', (c) => {
      $$('select[data-catsel]').forEach((s) => { const v = s.value; s.innerHTML = catOptions(v, s.dataset.dir); });
      selEl.value = c.id; selEl.dataset.prev = c.id;
      selEl.dispatchEvent(new Event('change'));
    });
  });
}

/* --- Detalhe / edição de lançamento --- */
function openTx(t) {
  if (!t) return;
  const ci = catInfo(t.cat);
  const neutral = t.kind === 'investimento' || t.kind === 'pagamento_fatura';
  const isManual = t.origem === 'manual';
  const peopleOpts = (sel) => `<option value="">Automático (${esc(personName(respOfAuto(t)))})</option>` + S.people.map((p) => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');
  const m = openModal(`${head(`${ci.ico} Lançamento`)}
    <div class="sum">
      <span>Descrição</span><b>${esc(t.desc)}</b>
      <span>Data</span><b>${dLabel(t.date)}${statusOf(t) === 'previsto' ? ' <span class="tag">Previsto</span>' : ''}</b>
      <span>Valor</span><b class="${t.dir === 'entrada' ? 'pos' : ''}">${t.dir === 'entrada' ? '+' : '−'} ${fmt(t.amount)}</b>
      <span>Meio</span><b>${metodoLabel(t.method)}${t.card && t.card !== 'ALELO' ? ' · ' + esc(cardName(t.card)) : ''}</b>
      ${t.parcela ? `<span>Parcela</span><b>${t.parcela.n} de ${t.parcela.N}</b>` : ''}
      ${t.faturaRef ? `<span>Fatura</span><b>vence ${dLabel(t.faturaRef)}</b>` : ''}
      ${t.note ? `<span>Obs.</span><b>${esc(t.note)}</b>` : ''}
      <span>Origem</span><b>${t.origem === 'cartao' ? 'Fatura do cartão' : t.origem === 'conta' ? 'Extrato da conta' : t.origem === 'vale' ? 'Extrato do vale (print)' : 'Lançamento manual'}</b>
    </div>
    ${neutral ? `<p class="muted">${t.kind === 'investimento' ? 'Aplicações e resgates ficam fora dos gastos e entradas.' : 'O pagamento da fatura não conta como gasto, porque as compras já estão no cartão.'}</p>` : `
    <div class="f"><label>Categoria</label><select id="eCat" data-catsel data-dir="${t.dir}">${catOptions(t.cat, t.dir)}</select></div>
    ${t.key ? `<label class="check"><input type="checkbox" id="eSempre" ${t.catManual ? '' : 'checked'} /><span>Aplicar sempre a <b>${esc(t.counterpart || P.baseDesc(t.desc))}</b> (lançamentos atuais e futuros)</span></label>` : '<p class="muted">Este lançamento veio sem descrição do banco: a categoria vale só para ele.</p>'}
    <div class="f"><label>Responsável</label><select id="eResp">${peopleOpts(t.resp)}</select></div>
    <label class="check"><input type="checkbox" id="eIgn" ${t.ignorar ? 'checked' : ''} /><span>Ignorar nos relatórios</span></label>`}
    <div class="btns">${isManual || statusOf(t) === 'previsto' ? '<button class="btn danger" data-del>Excluir</button>' : ''}<button class="btn" data-save>Salvar</button></div>`);
  const sel = $('#eCat', m);
  if (sel) bindCatSelect(sel, t.dir);
  $('[data-save]', m).onclick = () => {
    if (sel) {
      const sempre = $('#eSempre', m) ? $('#eSempre', m).checked : false;
      if (sel.value !== (t.cat || '') || sempre) setCategory(t, sel.value || null, sempre && !!sel.value);
      t.resp = $('#eResp', m).value || null;
      t.ignorar = $('#eIgn', m).checked || undefined;
    }
    save(); closeModal(); render(); toast('Lançamento atualizado');
  };
  const del = $('[data-del]', m);
  if (del) del.onclick = async () => {
    const grp = t.group ? S.tx.filter((x) => x.group === t.group) : [];
    if (!(await confirmBox(grp.length > 1 ? `Excluir este lançamento? Ele faz parte de uma série de ${grp.length}. Só este será excluído.` : 'Excluir este lançamento?', 'Excluir', true))) return;
    S.tx = S.tx.filter((x) => x.id !== t.id); save(); closeModal(); render(); toast('Lançamento excluído');
  };
}
function respOfAuto(t) { const r = t.resp; t.resp = null; const a = respOf(t); t.resp = r; return a; }

/* --- Classificação em lote --- */
function openClassify() {
  const pend = S.tx.filter((t) => !t.cat && !isNeutral(t));
  const groups = new Map();
  for (const t of pend) { const k = t.key || 'id:' + t.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const rows = [...groups.entries()].sort((a, b) => sum(b[1], (t) => t.amount) - sum(a[1], (t) => t.amount));
  const m = openModal(`${head('Classificar lançamentos')}
    <p class="muted" style="margin-top:-6px">Escolha a categoria de cada item. Com "aplicar sempre", o Pingou guarda a regra para as próximas faturas e extratos.</p>
    ${rows.map(([k, l], i) => { const t = l[0]; return `<div class="cls" data-i="${i}">
      <div class="h"><div>${esc(t.counterpart || P.baseDesc(t.desc) || t.tipo)}<small>${metodoLabel(t.method)}${t.card && t.card !== 'NUTAG' ? ' •••• ' + t.card : ''} · ${l.length > 1 ? l.length + ' lançamentos' : dLabel(t.date)}${!t.key ? ' · sem descrição do banco' : ''}</small></div><div class="${t.dir === 'entrada' ? 'pos' : ''}">${t.dir === 'entrada' ? '+' : '−'} ${fmt(sum(l, (x) => x.amount))}</div></div>
      <select data-catsel data-dir="${t.dir}">${catOptions(null, t.dir)}</select>
      ${t.key ? `<label class="check"><input type="checkbox" checked /><span>Aplicar sempre</span></label>` : ''}
    </div>`; }).join('')}
    <div class="btns" style="position:sticky;bottom:0;background:#fff;padding-top:8px"><button class="btn sec" data-close>Depois</button><button class="btn ouro" data-ok>Salvar</button></div>`);
  $$('select[data-catsel]', m).forEach((s) => bindCatSelect(s, s.dataset.dir));
  $('[data-ok]', m).onclick = () => {
    let n = 0;
    $$('.cls', m).forEach((el) => {
      const v = $('select', el).value; if (!v) return;
      const cb = $('input[type=checkbox]', el);
      const l = rows[+el.dataset.i][1];
      for (const t of l) { setCategory(t, v, cb ? cb.checked : false); n++; }
    });
    save(); closeModal(); render(); toast(n ? `${n} lançamento${n > 1 ? 's' : ''} classificado${n > 1 ? 's' : ''}` : 'Nada alterado');
  };
}

/* --- Nova categoria / edição --- */
function openCatEdit(cat, tipo = 'saida', onSave) {
  const c = cat ? { ...cat } : { id: null, nome: '', tipo, cor: CORES[Math.floor(Math.random() * CORES.length)], ico: '❔' };
  const m = openModal(`${head(cat ? 'Editar categoria' : 'Nova categoria')}
    <div class="f"><label>Nome</label><input id="cNome" value="${esc(c.nome)}" placeholder="Ex.: Pets" /></div>
    <div class="f"><label>Tipo</label><div class="seg" id="cTipo"><button data-t="saida" class="s ${c.tipo === 'saida' ? 'on' : ''}">Saída</button><button data-t="entrada" class="e ${c.tipo === 'entrada' ? 'on' : ''}">Entrada</button></div></div>
    <div class="f"><label>Ícone</label><div class="emojis">${EMOJIS.map((e) => `<button data-e="${e}" class="${c.ico === e ? 'on' : ''}">${e}</button>`).join('')}</div></div>
    <div class="f"><label>Cor</label><div class="swatches">${CORES.map((x) => `<button data-c="${x}" style="background:${x}" class="${c.cor === x ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="btns">${cat ? '<button class="btn danger" data-del>Excluir</button>' : ''}<button class="btn" data-ok>Salvar</button></div>`);
  $$('#cTipo button', m).forEach((b) => (b.onclick = () => { c.tipo = b.dataset.t; $$('#cTipo button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('[data-e]', m).forEach((b) => (b.onclick = () => { c.ico = b.dataset.e; $$('[data-e]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $$('[data-c]', m).forEach((b) => (b.onclick = () => { c.cor = b.dataset.c; $$('[data-c]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('[data-ok]', m).onclick = () => {
    c.nome = $('#cNome', m).value.trim();
    if (!c.nome) { toast('Dê um nome à categoria'); return; }
    if (!cat) { c.id = 'c_' + uid(); S.cats.push(c); } else Object.assign(cat, c);
    save(); closeModal(); if (onSave) onSave(cat || c); else render(); toast('Categoria salva');
  };
  const del = $('[data-del]', m);
  if (del) del.onclick = async () => {
    const n = S.tx.filter((t) => t.cat === cat.id).length;
    if (!(await confirmBox(`Excluir "${esc(cat.nome)}"? ${n ? `${n} lançamento(s) voltarão para "A classificar".` : ''}`, 'Excluir', true))) return;
    S.cats = S.cats.filter((x) => x.id !== cat.id);
    S.tx.forEach((t) => { if (t.cat === cat.id) { t.cat = null; t.catManual = false; } });
    for (const k of Object.keys(S.rules)) if (S.rules[k] === cat.id) delete S.rules[k];
    save(); closeModal(); render();
  };
}

/* --- Lançamento manual --- */
function openManual() {
  const f = { dir: 'saida', meio: 'pix', data: today(), parcelas: 1, repetir: 1 };
  const cards = Object.keys(S.cards);
  const m = openModal(`${head('Novo lançamento')}
    <div class="f"><div class="seg" id="mDir"><button data-d="saida" class="s on">Saída</button><button data-d="entrada" class="e">Entrada</button></div></div>
    <div class="f"><label>Descrição</label><input id="mDesc" placeholder="Ex.: Feira, Mecânico, Freela" /></div>
    <div class="row2"><div class="f"><label>Valor total (R$)</label><input id="mVal" inputmode="decimal" placeholder="0,00" /></div><div class="f"><label>Data</label><input id="mData" type="date" value="${f.data}" /></div></div>
    <div class="f"><label>Categoria</label><select id="mCat" data-catsel data-dir="saida">${catOptions(null, 'saida')}</select></div>
    <div class="row2"><div class="f"><label>Meio</label><select id="mMeio">${['pix', 'debito', 'credito', 'dinheiro', 'boleto', 'transferencia', 'outro'].map((x) => `<option value="${x}" ${x === f.meio ? 'selected' : ''}>${metodoLabel(x)}</option>`).join('')}</select></div>
    <div class="f" id="mCardF" style="display:none"><label>Cartão</label><select id="mCard"><option value="">—</option>${cards.map((c) => `<option value="${c}">${esc(cardName(c))}</option>`).join('')}</select></div></div>
    <div class="f"><label>Responsável</label><select id="mResp"><option value="">—</option>${S.people.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select></div>
    <div class="row2"><div class="f"><label>Parcelas</label><select id="mParc">${Array.from({ length: 48 }, (_, i) => `<option value="${i + 1}">${i ? i + 1 + 'x' : 'À vista'}</option>`).join('')}</select></div>
    <div class="f"><label>Repetir todo mês</label><select id="mRep">${[1, 2, 3, 4, 5, 6, 9, 12, 18, 24, 36].map((n) => `<option value="${n}">${n === 1 ? 'Não' : n + ' meses'}</option>`).join('')}</select></div></div>
    <div class="f"><label>Observação</label><input id="mObs" /></div>
    <p class="muted" id="mHint"></p>
    <div class="btns"><button class="btn ouro" data-ok>Lançar</button></div>`);
  const sel = $('#mCat', m);
  bindCatSelect(sel, 'saida');
  $$('#mDir button', m).forEach((b) => (b.onclick = () => {
    f.dir = b.dataset.d; $$('#mDir button', m).forEach((x) => x.classList.toggle('on', x === b));
    sel.dataset.dir = f.dir; const v = sel.value; sel.innerHTML = catOptions(v, f.dir);
  }));
  const hint = () => {
    const n = +$('#mParc', m).value, r = +$('#mRep', m).value, v = P.parseBRL($('#mVal', m).value);
    $('#mCardF', m).style.display = $('#mMeio', m).value === 'credito' ? '' : 'none';
    $('#mHint', m).textContent = n > 1 && v ? `${n} parcelas de ${fmt(v / n)} — as futuras entram como previstas.` : r > 1 && v ? `${r} lançamentos de ${fmt(v)}, um por mês — os futuros entram como previstos.` : '';
    $('#mRep', m).disabled = n > 1;
  };
  ['#mParc', '#mRep', '#mVal', '#mMeio'].forEach((s) => $(s, m).addEventListener('input', hint));
  $('[data-ok]', m).onclick = () => {
    const desc = $('#mDesc', m).value.trim(), val = P.parseBRL($('#mVal', m).value), data = $('#mData', m).value;
    if (!desc) return toast('Informe a descrição');
    if (!(val > 0)) return toast('Informe um valor válido');
    if (!data) return toast('Informe a data');
    const out = addManual({ dir: f.dir, desc, valor: val, data, cat: sel.value || null, meio: $('#mMeio', m).value, card: $('#mCard', m).value, resp: $('#mResp', m).value, parcelas: $('#mParc', m).value, repetir: $('#mParc', m).value > 1 ? 1 : $('#mRep', m).value, obs: $('#mObs', m).value.trim() });
    closeModal(); render(); toast(out.length > 1 ? `${out.length} lançamentos criados` : 'Lançamento criado');
  };
}

/* ------------------------------------------------------------------ */
/* IMPORTAR                                                             */
/* ------------------------------------------------------------------ */
function viewImportar(v) {
  v.innerHTML = `
  <div class="upl">
    <h3>💳 Fatura do cartão</h3>
    <div class="muted">No app do Nubank: Cartão › Faturas › baixar a fatura.</div>
    <div class="fmt"><span class="best">PDF — recomendado</span><span>CSV — alternativa</span></div>
    <div class="warn">⚠️ Envie aqui <b>só a fatura do cartão</b>. O PDF traz o final de cada cartão e o titular. O CSV não traz essas informações.</div>
    <button class="btn block" data-up="fatura">Selecionar fatura (PDF ou CSV)</button>
  </div>
  <div class="upl">
    <h3>🏦 Extrato da conta</h3>
    <div class="muted">No app do Nubank: Conta › Extrato › exportar o período.</div>
    <div class="fmt"><span class="best">CSV — recomendado</span><span>PDF — alternativa</span></div>
    <div class="warn">⚠️ Envie aqui <b>só o extrato da conta</b> (PIX, débito, boletos, salário). O CSV evita duplicidade. Se enviar o PDF, ele também informa o saldo inicial.</div>
    <button class="btn block" data-up="extrato">Selecionar extrato (CSV ou PDF)</button>
  </div>
  <div class="upl">
    <h3>🍽️ Vale-refeição (Alelo)</h3>
    <div class="muted">No app da Alelo: Extrato › escolha o período › tire um print (pode ser print com rolagem/longo).</div>
    <div class="fmt"><span class="best">Print da tela (imagem)</span><span>Pode enviar vários de uma vez</span></div>
    <div class="warn">⚠️ Envie aqui <b>só prints do extrato da Alelo</b>. O app lê o texto da imagem no próprio celular, sem internet, e mostra tudo para você conferir antes de gravar. Prints repetidos ou sobrepostos não duplicam lançamentos.</div>
    <button class="btn block" data-up="vale">Selecionar print(s) do vale</button>
  </div>
  <div class="card"><h3>Histórico de importações</h3>
    ${S.imports.length ? `<div class="list">${S.imports.map((i) => `<div class="it"><div style="font-size:22px">${i.tipo === 'fatura' ? '💳' : i.tipo === 'vale' ? '🍽️' : '🏦'}</div><div class="grow"><b>${i.tipo === 'fatura' ? `Fatura · vence ${dLabel(i.vencimento)}` : i.tipo === 'vale' ? `Vale Alelo · ${esc(fmtPeriodo(i.periodo))}` : `Extrato · ${esc(fmtPeriodo(i.periodo))}`}</b><div class="sub">${i.formato} · ${i.qtd} lançamentos · importado em ${dLabel(i.data.slice(0, 10))}</div></div><button class="linkbtn" data-rm="${i.id}">Remover</button></div>`).join('')}</div>` : '<p class="muted">Nenhum arquivo importado ainda.</p>'}
  </div>`;
  $$('[data-up]', v).forEach((b) => (b.onclick = () => $(b.dataset.up === 'fatura' ? '#fileFatura' : b.dataset.up === 'vale' ? '#fileVale' : '#fileExtrato').click()));
  $$('[data-rm]', v).forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Remover esta importação e todos os lançamentos dela (inclusive parcelas previstas geradas por ela)?', 'Remover', true))) return;
    removeImport(b.dataset.rm); render(); toast('Importação removida');
  }));
}
const fmtPeriodo = (p) => (p && /^\d{4}-\d{2}-\d{2} a \d{4}-\d{2}-\d{2}$/.test(p) ? p.split(' a ').map(dLabel).join(' a ') : p || '');

let pdfjsLib = null;
async function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import('../lib/pdf.min.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjsLib;
}

async function handleFile(file, slot) {
  if (!file) return;
  const wait = openModal(`<div style="text-align:center;padding:20px"><span class="spin"></span><p>Lendo ${esc(file.name)}…</p></div>`);
  try {
    if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) { closeModal(); return handleVale([file]); }
    const buf = new Uint8Array(await file.arrayBuffer());
    const isPdf = buf.length > 4 && String.fromCharCode(buf[0], buf[1], buf[2], buf[3], buf[4]) === '%PDF-';
    let kind, parsed, pages, rows, text;
    if (isPdf) {
      const lib = await getPdfjs();
      pages = await P.pdfToPages(lib, buf);
      kind = P.detectPDF(P.pagesText(pages));
    } else {
      text = new TextDecoder('utf-8').decode(buf);
      rows = P.parseCSV(text);
      kind = P.detectCSV(rows);
    }
    closeModal();
    if (!kind) {
      openModal(`${head('Arquivo não reconhecido')}<p>Não consegui identificar <b>${esc(file.name)}</b> como fatura ou extrato do Nubank.</p><p class="muted">Use o PDF da fatura do cartão ou o CSV do extrato da conta, exportados pelo app do Nubank.</p><button class="btn block" data-close>Entendi</button>`);
      return;
    }
    if (kind !== slot) {
      const ok = await new Promise((res) => {
        const m = openModal(`${head('⚠️ Arquivo no campo errado')}
          <p>Você enviou um <b>${kind === 'fatura' ? 'arquivo de FATURA DO CARTÃO' : 'arquivo de EXTRATO DA CONTA'}</b> no campo <b>${slot === 'fatura' ? 'Fatura do cartão' : 'Extrato da conta'}</b>.</p>
          <p class="muted">Posso importar no lugar certo, como ${kind === 'fatura' ? 'fatura do cartão' : 'extrato da conta'}.</p>
          <div class="btns"><button class="btn sec" data-n>Cancelar</button><button class="btn" data-y>Importar como ${kind === 'fatura' ? 'fatura' : 'extrato'}</button></div>`);
        stack[stack.length - 1]._onclose = () => res(false);
        $('[data-n]', m).onclick = () => { stack[stack.length - 1]._onclose = null; closeModal(); res(false); };
        $('[data-y]', m).onclick = () => { stack[stack.length - 1]._onclose = null; closeModal(); res(true); };
      });
      if (!ok) return;
    }
    if (kind === 'fatura') parsed = isPdf ? P.parseFaturaPDF(pages) : P.parseFaturaCSV(text, file.name);
    else parsed = isPdf ? P.parseExtratoPDF(pages) : P.parseExtratoCSV(text);
    showPreview(parsed, file.name);
  } catch (e) {
    console.error(e);
    while (stack.length) closeModal();
    openModal(`${head('Não foi possível ler o arquivo')}<p>${esc(e.message || e)}</p><button class="btn block" data-close>Fechar</button>`);
  }
}

function showPreview(parsed, fileName, venc) {
  let prep;
  const needVenc = parsed.type === 'fatura' && !parsed.vencimento && !venc;
  if (!needVenc) {
    try { prep = prepareImport(parsed, { fileName, vencimento: venc }); } catch (e) { toast(e.message); return; }
  }
  const tx = parsed.tx;
  const novos = prep ? prep.novos : [];
  let body = '';
  if (parsed.type === 'fatura') {
    const compras = tx.filter((t) => t.kind !== 'pagamento_fatura');
    const holders = (parsed.info.holders || []);
    body = `<div class="sum">
      <span>Arquivo</span><b>${parsed.format}</b>
      ${parsed.vencimento || venc ? `<span>Vencimento</span><b>${dLabel(parsed.vencimento || venc)}</b>` : ''}
      ${parsed.periodo ? `<span>Período</span><b>${esc(parsed.periodo)}</b>` : ''}
      <span>Lançamentos</span><b>${compras.length}</b>
      <span>Total da fatura</span><b>${fmt(parsed.total)}</b>
      ${parsed.info.totalAPagar != null && Math.abs(parsed.info.totalAPagar - parsed.total) > 0.01 ? `<span>Total no PDF</span><b class="neg">${fmt(parsed.info.totalAPagar)}</b>` : ''}
      ${holders.map((h) => `<span>· ${esc(h.name)}</span><b>${fmt(h.total)}</b>`).join('')}
      <span>Parcelados</span><b>${compras.filter((t) => t.parcela).length}</b>
      ${prep ? `<span>Classificados automaticamente</span><b>${novos.filter((t) => t.cat).length}</b><span>A classificar</span><b>${prep.semCat}</b>` : ''}
    </div>
    ${parsed.format === 'CSV' ? '<p class="muted">O CSV não informa o cartão nem o titular. Se puder, importe o PDF desta fatura: ele substitui este automaticamente.</p>' : ''}
    ${needVenc ? `<div class="f"><label>Data de vencimento da fatura</label><input type="date" id="pVenc" /></div>` : ''}
    ${prep && prep.substitui ? `<p class="alert" style="display:block">Esta fatura já foi importada (${prep.substitui.formato}, em ${dLabel(prep.substitui.data.slice(0, 10))}). Ao confirmar, ela será <b>substituída</b>.</p>` : ''}`;
  } else {
    const e = tx.filter((t) => t.dir === 'entrada' && t.kind === 'normal'), s = tx.filter((t) => t.dir === 'saida' && t.kind === 'normal');
    const inv = tx.filter((t) => t.kind === 'investimento'), pf = tx.filter((t) => t.kind === 'pagamento_fatura');
    body = `<div class="sum">
      <span>Arquivo</span><b>${parsed.format}</b>
      <span>Período</span><b>${esc(fmtPeriodo(parsed.periodo))}</b>
      <span>Movimentações</span><b>${tx.length}</b>
      <span>Entradas</span><b class="pos">${fmt(sum(e, (t) => t.amount))}</b>
      <span>Saídas (gastos)</span><b class="neg">${fmt(sum(s, (t) => t.amount))}</b>
      <span>Pagamento de fatura</span><b>${fmt(sum(pf, (t) => t.amount))} <span class="muted">(não conta)</span></b>
      <span>Aplicações/resgates</span><b>${inv.length} <span class="muted">(ignorados)</span></b>
      ${parsed.info.saldoInicial != null ? `<span>Saldo inicial</span><b>${fmt(parsed.info.saldoInicial)}</b><span>Saldo final</span><b>${fmt(parsed.info.saldoFinal)}</b>` : ''}
      <span>Novos</span><b>${novos.length}</b>
      ${prep.duplicados ? `<span>Já importados (ignorados)</span><b>${prep.duplicados}</b>` : ''}
      <span>A classificar</span><b>${prep.semCat}</b>
    </div>
    ${parsed.info.saldoInicial != null ? `<label class="check"><input type="checkbox" id="pSaldo" ${S.settings.saldoInicial == null || (S.settings.saldoData || '') > (parsed.info.inicio || '') ? 'checked' : ''} /><span>Usar ${fmt(parsed.info.saldoInicial)} como saldo inicial da conta em ${dLabel(parsed.info.inicio)}</span></label>` : ''}`;
  }
  const m = openModal(`${head(parsed.type === 'fatura' ? '💳 Conferir fatura' : '🏦 Conferir extrato')}${body}
    <div class="btns"><button class="btn sec" data-close>Cancelar</button><button class="btn ouro" data-ok ${prep && !novos.length ? 'disabled' : ''}>${needVenc ? 'Continuar' : 'Importar'}</button></div>`);
  $('[data-ok]', m).onclick = () => {
    if (needVenc) {
      const vv = $('#pVenc', m).value;
      if (!vv) return toast('Informe o vencimento');
      closeModal(); showPreview(parsed, fileName, vv); return;
    }
    const usarSaldo = $('#pSaldo', m) ? $('#pSaldo', m).checked : false;
    const imp = commitImport(prep, { usarSaldo });
    closeModal();
    const cnt = {};
    S.tx.filter((t) => t.importId === imp.id && t.status === 'realizado').forEach((t) => { const k = monthOf(t); cnt[k] = (cnt[k] || 0) + 1; });
    const best = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b.localeCompare(a))[0];
    if (best) { ui.ref = best; ui.mode = 'mes'; }
    ui.tab = 'painel'; render();
    toast(`${imp.qtd} lançamentos importados`);
    if (prep.semCat) setTimeout(openClassify, 400);
  };
}

/* ------------------------------------------------------------------ */
/* VALE ALELO (prints)                                                  */
/* ------------------------------------------------------------------ */
const readDataURL = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f); });

async function handleVale(files) {
  if (!isNative() || !NP.Leitor) {
    openModal(`${head('Leitura de prints')}<p>A leitura do print do vale funciona no app do Pingou no celular (Android).</p><button class="btn block" data-close>Entendi</button>`);
    return;
  }
  const wait = openModal(`<div style="text-align:center;padding:20px"><span class="spin"></span><p id="vMsg">Lendo o print…</p></div>`);
  try {
    const results = [];
    for (let i = 0; i < files.length; i++) {
      const msg = $('#vMsg', wait); if (msg) msg.textContent = files.length > 1 ? `Lendo print ${i + 1} de ${files.length}…` : 'Lendo o print…';
      const r = await NP.Leitor.ler({ base64: await readDataURL(files[i]) });
      results.push(P.parseAleloWords(r.words || [], r.width || 1080));
    }
    closeModal();
    const merged = mergeVale(results);
    if (!merged.tx.length) {
      openModal(`${head('Nada encontrado')}<p>Não encontrei lançamentos do extrato da Alelo nesse print.</p><p class="muted">Tire o print da tela de Extrato do app da Alelo, com os nomes, datas e valores visíveis.</p><button class="btn block" data-close>Entendi</button>`);
      return;
    }
    reviewVale(merged, files.length);
  } catch (e) {
    console.error(e);
    while (stack.length) closeModal();
    openModal(`${head('Não foi possível ler o print')}<p>${esc(e.message || e)}</p><button class="btn block" data-close>Fechar</button>`);
  }
}

/** Junta vários prints: lançamentos iguais em prints diferentes (sobreposição) contam uma vez */
function mergeVale(results) {
  const out = [], avisos = [];
  const counts = {};
  for (const r of results) {
    avisos.push(...r.avisos);
    const local = {};
    for (const t of r.tx) {
      const k = P.valeKey(t);
      local[k] = (local[k] || 0) + 1;
      if (local[k] > (counts[k] || 0)) { counts[k] = local[k]; out.push(t); }
    }
  }
  out.sort((a, b) => b.date.localeCompare(a.date));
  return { tx: out, avisos };
}

function reviewVale(merged, nImgs) {
  const items = merged.tx.map((t) => ({ ...t, incl: true }));
  const catSel = (t) => (t.recarga ? `<select disabled><option>${catInfo('vale_recebido').ico} ${esc(catInfo('vale_recebido').nome)}</option></select>` : `<select data-catsel data-dir="saida">${catOptions(previewCat(t), 'saida')}</select>`);
  const m = openModal(`${head('🍽️ Conferir vale Alelo')}
    <p class="muted" style="margin-top:-6px">Li ${items.length} lançamento${items.length > 1 ? 's' : ''} em ${nImgs} print${nImgs > 1 ? 's' : ''}. Confira, corrija o que for preciso e desmarque o que não quiser importar.</p>
    ${merged.avisos.length ? `<div class="alert" style="display:block">${merged.avisos.map(esc).join('<br>')}</div>` : ''}
    <div id="vList">${items.map((t, i) => `<div class="cls" data-i="${i}" style="${t.ok ? '' : 'background:#FEF3C7;border-radius:10px;padding:10px'}">
      <label class="check" style="margin:0 0 6px"><input type="checkbox" data-k="incl" checked /><span><b>${t.recarga ? 'Recarga do benefício' : 'Gasto'}</b>${t.ok ? '' : ` <span class="tag y">${esc(t.motivo)}</span>`}</span></label>
      <div class="f" style="margin-bottom:6px"><input data-k="desc" value="${esc(t.desc)}" ${t.recarga ? 'disabled' : ''} /></div>
      <div class="row2"><div class="f" style="margin-bottom:6px"><input type="date" data-k="date" value="${t.date}" /></div><div class="f" style="margin-bottom:6px"><input inputmode="decimal" data-k="amount" value="${String(t.amount.toFixed(2)).replace('.', ',')}" style="text-align:right;${t.dir === 'entrada' ? 'color:var(--ok)' : ''}" /></div></div>
      ${catSel(t)}
      ${t.recarga ? '' : '<label class="check"><input type="checkbox" data-k="sempre" checked /><span>Aplicar sempre a este estabelecimento</span></label>'}
    </div>`).join('')}</div>
    <div class="btns" style="position:sticky;bottom:0;background:#fff;padding-top:8px"><button class="btn sec" data-close>Cancelar</button><button class="btn ouro" data-ok>Importar</button></div>`);
  $$('select[data-catsel]', m).forEach((s) => bindCatSelect(s, 'saida'));
  $('[data-ok]', m).onclick = () => {
    const tx = [];
    for (const el of $$('#vList .cls', m)) {
      const t = items[+el.dataset.i];
      if (!$('[data-k=incl]', el).checked) continue;
      const amount = P.parseBRL($('[data-k=amount]', el).value), date = $('[data-k=date]', el).value, desc = $('[data-k=desc]', el).value.trim();
      if (!(amount > 0) || !date || !desc) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); return toast('Corrija valor, data ou nome do item destacado'); }
      const sel = $('select[data-catsel]', el);
      const sempre = $('[data-k=sempre]', el);
      tx.push({ date, desc, amount, dir: t.dir, recarga: t.recarga, cat: sel ? sel.value || null : null, sempre: sempre ? sempre.checked : false });
    }
    if (!tx.length) return toast('Nenhum lançamento marcado');
    const dates = tx.map((t) => t.date).sort();
    const prep = prepareImport({ type: 'vale', format: 'Print', periodo: `${dates[0]} a ${dates[dates.length - 1]}`, tx, info: {} }, { fileName: 'print Alelo' });
    if (!prep.novos.length) { closeModal(); toast('Esses lançamentos do vale já estavam importados'); return; }
    const imp = commitImport(prep);
    closeModal();
    const cnt = {};
    prep.novos.forEach((t) => { const k = monthOf(t); cnt[k] = (cnt[k] || 0) + 1; });
    const best = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || b.localeCompare(a))[0];
    if (best) { ui.ref = best; ui.mode = 'mes'; }
    ui.tab = 'painel'; render();
    toast(prep.duplicados ? `${imp.qtd} importados · ${prep.duplicados} já existiam` : `${imp.qtd} lançamentos do vale importados`);
  };
}
function previewCat(t) {
  const fake = { origem: 'vale', desc: t.desc, recarga: t.recarga, kind: 'normal' };
  fake.key = P.merchantKey(t.desc);
  if (S.rules[fake.key] && catById(S.rules[fake.key])) return S.rules[fake.key];
  return /GERAMARKET|DAKI|ASSAI|ATACAD|SUPERMERC|MERCADINHO|CARREFOUR|HORTIFRUTI|SACOLAO|OXXO|SONDA|EMPORIO|MERCADO\b|PAO DE ACUCAR/.test(fake.key) ? 'mercado' : 'restaurantes';
}

/* ------------------------------------------------------------------ */
/* CARTÕES                                                              */
/* ------------------------------------------------------------------ */
function viewCartoes(v) {
  const keys = [...new Set([...Object.keys(S.cards), ...S.tx.filter((t) => t.origem === 'cartao' || t.origem === 'vale').map(cardKey)])].filter(Boolean);
  const per = S.tx.filter((t) => inRange(t) && statusOf(t) === 'realizado');
  if (keys.includes('__sem') && Math.abs(sum(per.filter((t) => cardKey(t) === '__sem'), gasto)) < 0.005) keys.splice(keys.indexOf('__sem'), 1);
  const byPerson = {};
  keys.forEach((k) => { const r = (S.cards[k] || {}).resp || '__'; (byPerson[r] = byPerson[r] || []).push(k); });
  const cardHtml = (k) => {
    const c = S.cards[k] || {};
    const tot = sum(per.filter((t) => cardKey(t) === k), gasto);
    const n = per.filter((t) => cardKey(t) === k).length;
    const bg = c.cor || (k === 'NUTAG' ? '#0F766E' : k === '__sem' ? '#6B7280' : k === 'ALELO' ? '#B45309' : '#374151');
    return `<div class="ccard" data-card="${k}" style="background:${bg}">
      <div class="ap">${esc(c.apelido || (k === 'NUTAG' ? 'NuTag (pedágio/estacionamento)' : k === '__sem' ? 'IOF e lançamentos sem cartão' : k === 'ALELO' ? 'Vale-refeição' : 'Nubank'))}</div>
      <div class="resp">${esc(c.resp ? personName(c.resp) : 'Sem responsável')}</div>
      <div class="num">${k === 'NUTAG' ? 'NuTag' : k === '__sem' ? 'Outros' : k === 'ALELO' ? 'Alelo' : '•••• ' + k}</div>
      <div class="tot">${fmt(tot)}<small>${n} lançamentos no período</small></div></div>`;
  };
  v.innerHTML = `${keys.length ? '' : '<div class="card empty"><div class="big">💳</div>Os cartões aparecem aqui depois que você importar a primeira fatura em PDF.</div>'}
    ${Object.entries(byPerson).map(([p, ks]) => `<div class="day"><span>${esc(p === '__' ? 'Sem responsável' : personName(p))}</span><span>${fmt(sum(per.filter((t) => ks.includes(cardKey(t))), gasto))}</span></div>${ks.map(cardHtml).join('')}`).join('')}
    <div class="card"><h3>Pessoas <button class="linkbtn" data-addp>＋ Adicionar</button></h3>
      <div class="list">${S.people.map((p) => `<div class="it" data-p="${p.id}"><div style="font-size:22px">👤</div><div class="grow"><b>${esc(p.nome)}</b><div class="sub">${Object.entries(S.cards).filter(([, c]) => c.resp === p.id).map(([k]) => (k === 'NUTAG' ? 'NuTag' : k === 'ALELO' ? 'Vale Alelo' : '•••• ' + k)).join(', ') || 'nenhum cartão'}${S.settings.contaResp === p.id ? ' · titular da conta' : ''}</div></div><div>${fmt(sum(per.filter((t) => respOf(t) === p.id), gasto))}</div></div>`).join('') || '<p class="muted">As pessoas são criadas a partir dos titulares da fatura em PDF, ou você pode adicionar aqui.</p>'}</div>
    </div>`;
  $$('[data-card]', v).forEach((el) => (el.onclick = () => openCardEdit(el.dataset.card)));
  $$('[data-p]', v).forEach((el) => (el.onclick = () => openPerson(S.people.find((p) => p.id === el.dataset.p))));
  $('[data-addp]', v).onclick = () => openPerson(null);
}

function openCardEdit(k) {
  const c = Object.assign({ apelido: '', resp: null, cor: null }, S.cards[k] || {});
  const m = openModal(`${head(k === 'NUTAG' ? 'NuTag' : k === '__sem' ? 'Outros lançamentos do cartão' : k === 'ALELO' ? 'Vale Alelo' : 'Cartão •••• ' + k)}
    <div class="f"><label>Apelido</label><input id="kAp" value="${esc(c.apelido)}" placeholder="Ex.: Físico, Virtual, Adicional" /></div>
    <div class="f"><label>Responsável</label><select id="kResp"><option value="">— Sem responsável —</option>${S.people.map((p) => `<option value="${p.id}" ${c.resp === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}<option value="__new">＋ Nova pessoa…</option></select></div>
    <div class="f"><label>Cor</label><div class="swatches">${CORES.map((x) => `<button data-c="${x}" style="background:${x}" class="${c.cor === x ? 'on' : ''}"></button>`).join('')}</div></div>
    <p class="muted">O responsável vale para todas as compras deste cartão (exceto as que você ajustar uma a uma).</p>
    <div class="btns"><button class="btn" data-ok>Salvar</button></div>`);
  const rs = $('#kResp', m);
  rs.onchange = () => { if (rs.value === '__new') { rs.value = c.resp || ''; openPerson(null, (p) => { rs.insertAdjacentHTML('beforeend', ''); const o = document.createElement('option'); o.value = p.id; o.textContent = p.nome; rs.insertBefore(o, rs.lastElementChild); rs.value = p.id; }); } };
  $$('[data-c]', m).forEach((b) => (b.onclick = () => { c.cor = b.dataset.c; $$('[data-c]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('[data-ok]', m).onclick = () => { c.apelido = $('#kAp', m).value.trim(); c.resp = rs.value || null; S.cards[k] = c; save(); closeModal(); render(); toast('Cartão atualizado'); };
}

function openPerson(p, onSave) {
  const m = openModal(`${head(p ? 'Editar pessoa' : 'Nova pessoa')}
    <div class="f"><label>Nome</label><input id="pNome" value="${esc(p ? p.nome : '')}" placeholder="Ex.: Ana" /></div>
    <label class="check"><input type="checkbox" id="pConta" ${p && S.settings.contaResp === p.id ? 'checked' : ''} /><span>Titular da conta (responsável pelos lançamentos do extrato)</span></label>
    <div class="btns">${p ? '<button class="btn danger" data-del>Excluir</button>' : ''}<button class="btn" data-ok>Salvar</button></div>`);
  $('[data-ok]', m).onclick = () => {
    const nome = $('#pNome', m).value.trim(); if (!nome) return toast('Informe o nome');
    let pp = p;
    if (pp) { if (pp.nome !== nome) { pp.aliases = [...new Set([...(pp.aliases || []), pp.nome])]; pp.nome = nome; } }
    else { pp = { id: uid(), nome, aliases: [] }; S.people.push(pp); }
    if ($('#pConta', m).checked) S.settings.contaResp = pp.id; else if (S.settings.contaResp === pp.id) S.settings.contaResp = null;
    save(); closeModal(); if (onSave) onSave(pp); else render();
  };
  const d = $('[data-del]', m);
  if (d) d.onclick = async () => {
    if (!(await confirmBox(`Excluir ${esc(p.nome)}? Os cartões dele ficarão sem responsável.`, 'Excluir', true))) return;
    S.people = S.people.filter((x) => x.id !== p.id);
    Object.values(S.cards).forEach((c) => { if (c.resp === p.id) c.resp = null; });
    S.tx.forEach((t) => { if (t.resp === p.id) t.resp = null; });
    if (S.settings.contaResp === p.id) S.settings.contaResp = null;
    save(); closeModal(); render();
  };
}

/* ------------------------------------------------------------------ */
/* AJUSTES                                                              */
/* ------------------------------------------------------------------ */
function viewAjustes(v) {
  const cnt = (id) => S.tx.filter((t) => t.cat === id).length;
  const rules = Object.entries(S.rules).filter(([, c]) => catById(c)).sort((a, b) => a[0].localeCompare(b[0]));
  v.innerHTML = `
  ${syncCardHtml()}
  ${linkCardHtml()}
  <div class="card"><h3>Conta</h3>
    <div class="row2"><div class="f"><label>Saldo inicial (R$)</label><input id="aSaldo" inputmode="decimal" value="${S.settings.saldoInicial != null ? String(S.settings.saldoInicial).replace('.', ',') : ''}" placeholder="0,00" /></div><div class="f"><label>Na data</label><input id="aSaldoD" type="date" value="${S.settings.saldoData || ''}" /></div></div>
    <button class="btn sec block" data-saldo>Salvar saldo</button>
  </div>
  <div class="card"><h3>Categorias <button class="linkbtn" data-newcat>＋ Nova</button></h3>
    <div class="list">${S.cats.map((c) => `<div class="it" data-cat="${c.id}"><div class="ic" style="width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:${alpha(c.cor, 0.15)}">${c.ico}</div><div class="grow"><b>${esc(c.nome)}</b><div class="sub">${c.tipo === 'saida' ? 'Saída' : 'Entrada'} · ${cnt(c.id)} lançamentos</div></div><span class="dot" style="background:${c.cor}"></span></div>`).join('')}</div>
  </div>
  <div class="card"><h3>Regras aprendidas <small>${rules.length}</small></h3>
    ${rules.length ? `<div class="list">${rules.map(([k, c]) => `<div class="it"><div class="grow"><b style="font-size:13px">${esc(k)}</b><div class="sub">→ ${catInfo(c).ico} ${esc(catInfo(c).nome)}</div></div><button class="linkbtn" data-rule="${esc(k)}">Remover</button></div>`).join('')}</div>` : '<p class="muted">Quando você classifica com "aplicar sempre", a regra aparece aqui.</p>'}
    <button class="btn sec block" style="margin-top:10px" data-reapply>Reaplicar regras a todos os lançamentos</button>
  </div>
  <div class="card"><h3>Backup</h3>
    <p class="muted">Seus dados ficam só neste celular. Faça backup de vez em quando (Google Drive, e-mail ou WhatsApp).</p>
    <div class="btns"><button class="btn" data-bkp>Fazer backup</button><button class="btn sec" data-rst>Restaurar</button></div>
    <button class="btn danger block" style="margin-top:10px" data-wipe>Apagar todos os dados</button>
  </div>
  ${isNative() ? '<button class="btn sec block" data-upd>Verificar atualizações</button>' : `<p class="muted" style="text-align:center">No computador o Pingou se atualiza sozinho. <a href="${SITE}download/Pingou.apk">Baixar o app para Android</a></p>`}
  <p class="muted" style="text-align:center">Pingou 1.9 · dados criptografados, só você acessa</p>`;
  bindSyncCard(v);
  bindLinkCard(v);
  const up = $('[data-upd]', v); if (up) up.onclick = () => checkUpdate(true);
  $('[data-saldo]', v).onclick = () => {
    const s = $('#aSaldo', v).value.trim(), d = $('#aSaldoD', v).value;
    if (!s) { S.settings.saldoInicial = null; S.settings.saldoData = null; }
    else { const x = P.parseBRL(s); if (isNaN(x) || !d) return toast('Informe valor e data'); S.settings.saldoInicial = x; S.settings.saldoData = d; }
    save(); toast('Saldo salvo');
  };
  $('[data-newcat]', v).onclick = () => openCatEdit(null, 'saida');
  $$('[data-cat]', v).forEach((el) => (el.onclick = () => openCatEdit(catById(el.dataset.cat))));
  $$('[data-rule]', v).forEach((b) => (b.onclick = () => { delete S.rules[b.dataset.rule]; save(); render(); toast('Regra removida'); }));
  $('[data-reapply]', v).onclick = () => { reapplyRules(); render(); toast('Regras reaplicadas'); };
  $('[data-bkp]', v).onclick = backup;
  $('[data-rst]', v).onclick = () => $('#fileBackup').click();
  $('[data-wipe]', v).onclick = async () => {
    if (!(await confirmBox(`Apagar <b>todos</b> os lançamentos, categorias, cartões e regras${SY.key ? ' <b>neste aparelho e na nuvem</b>' : ''}? Isso não pode ser desfeito. Faça um backup antes, se quiser guardar.`, 'Apagar tudo', true))) return;
    replaceAll({ version: 1, tx: [], cats: DEFAULT_CATS.map((c) => ({ ...c })), rules: {}, seeded: true, cards: {}, people: [], imports: [], settings: { saldoInicial: null, saldoData: null, contaResp: null, base: 'compra' } });
    await saveNow(); render(); toast('Dados apagados');
  };
}

/* ------------------------------------------------------------------ */
/* Exportação (Excel / backup)                                          */
/* ------------------------------------------------------------------ */
const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
async function shareFile(name, base64, mime) {
  if (isNative()) {
    const r = await NP.Filesystem.writeFile({ path: name, data: base64, directory: 'CACHE' });
    await NP.Share.share({ title: name, files: [r.uri], dialogTitle: 'Salvar ou enviar' });
  } else {
    const bin = atob(base64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u], { type: mime })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}
async function exportExcel(list) {
  if (!window.XLSX) {
    toast('Preparando a planilha…');
    await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'lib/xlsx.full.min.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  }
  const rows = list.map((t) => ({
    Data: dLabel(t.date), Descrição: t.desc, Categoria: t.cat ? catInfo(t.cat).nome : isNeutral(t) ? catInfo(t.cat).nome : 'A classificar',
    Tipo: t.dir === 'entrada' ? 'Entrada' : 'Saída', Valor: t.dir === 'entrada' ? t.amount : -t.amount, Meio: metodoLabel(t.method),
    Cartão: t.card ? (t.card === 'NUTAG' ? 'NuTag' : t.card === 'ALELO' ? 'Vale Alelo' : '•••• ' + t.card) : '', Responsável: respOf(t) ? personName(respOf(t)) : '',
    Parcela: t.parcela ? `${t.parcela.n}/${t.parcela.N}` : '', Situação: statusOf(t) === 'previsto' ? 'Previsto' : 'Realizado',
    'Mês da fatura': t.faturaRef ? dLabel(t.faturaRef) : '', Origem: t.origem === 'cartao' ? 'Fatura' : t.origem === 'conta' ? 'Extrato' : t.origem === 'vale' ? 'Vale' : 'Manual',
    'Conta nos relatórios': isNeutral(t) ? 'Não' : 'Sim',
  }));
  const real = list.filter((t) => statusOf(t) === 'realizado');
  const resumo = (keyF, nameF) => groupSum(real.filter((t) => gasto(t)), keyF, gasto).map(([k, x]) => ({ Item: nameF(k), Total: x }));
  const wb = XLSX.utils.book_new();
  const add = (name, data) => { const ws = XLSX.utils.json_to_sheet(data.length ? data : [{}]); ws['!cols'] = Object.keys(data[0] || {}).map((h) => ({ wch: Math.max(10, h.length + 2, ...data.map((r) => String(r[h] ?? '').length + 1)) })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add('Lançamentos', rows);
  add('Por categoria', resumo((t) => t.cat || '__none', (k) => (k === '__none' ? 'A classificar' : catInfo(k).nome)));
  add('Por pessoa', resumo((t) => respOf(t) || '__', (k) => (k === '__' ? 'Não definido' : personName(k))));
  add('Por cartão', resumo((t) => cardKey(t) || 'conta', (k) => (k === 'conta' ? 'Conta (débito/PIX/boleto)' : cardName(k))));
  const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const name = `Pingou ${periodLabel().replace(/[^\wÀ-ú ]+/g, ' ').trim()}.xlsx`;
  try { await shareFile(name, b64, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Não foi possível exportar: ' + (e.message || e)); }
}
async function backup() {
  const json = JSON.stringify(S);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  try { await shareFile(`Pingou backup ${today()}.json`, b64, 'application/json'); } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Não foi possível gerar o backup'); }
}
async function restore(file) {
  try {
    const d = JSON.parse(await file.text());
    if (!d || !Array.isArray(d.tx) || !Array.isArray(d.cats)) throw new Error('Arquivo de backup inválido.');
    if (!(await confirmBox(`Restaurar o backup com ${d.tx.length} lançamentos? Os dados atuais serão substituídos.`, 'Restaurar', true))) return;
    replaceAll(d); await saveNow(); await load(); render(); toast('Backup restaurado');
  } catch (e) { toast(e.message || 'Backup inválido'); }
}

/* ------------------------------------------------------------------ */
/* SINCRONIZAÇÃO (nuvem criptografada)                                  */
/* ------------------------------------------------------------------ */
const SY = { lib: null, L: null, key: null, status: 'off', busy: false, err: null, timer: null, again: false };
async function fbLib() {
  if (!SY.lib) { SY.lib = await import('../lib/firebase.mjs'); SY.lib.setup(); }
  return SY.lib;
}
async function syncInit() {
  const [L, key] = await Promise.all([kvGet('sync'), kvGet('encKey')]);
  if (!L || !L.uid || !key) { SY.status = 'off'; syncBadge(); return; }
  SY.L = L; SY.key = key;
  try {
    const lib = await fbLib();
    const u = await lib.currentUser();
    if (!u || u.uid !== L.uid) { SY.status = 'relogin'; syncBadge(); return; }
    runSync();
  } catch (e) { SY.status = 'erro'; SY.err = e.message; syncBadge(); }
}
function scheduleSync(ms = 4000) {
  if (!SY.key) return;
  clearTimeout(SY.timer);
  SY.timer = setTimeout(runSync, ms);
}
async function runSync() {
  if (!SY.key || !SY.L) return;
  if (SY.busy) { SY.again = true; return; }
  SY.busy = true; syncBadge();
  try {
    const lib = await fbLib();
    const st = await syncOnce(S, SY.L, SY.key, SY.L.uid, lib.remoteFor(SY.L.uid));
    await kvPut('sync', SY.L);
    if (st.recebidos || st.apagados) { await saveNow(true); if (!stack.length) render(); }
    SY.status = 'ok'; SY.err = null;
  } catch (e) {
    SY.status = 'erro'; SY.err = e.message || String(e);
  } finally {
    SY.busy = false; syncBadge();
    if (ui.tab === 'ajustes' && !stack.length) render();
    if (SY.again) { SY.again = false; scheduleSync(1000); }
  }
}
function syncCardHtml() {
  if (!SY.L || !SY.key) return `<div class="card"><h3>☁️ Sincronização <small>desligada</small></h3>
    <p class="muted">Use o Pingou no celular e no computador com os mesmos dados. Tudo é <b>criptografado no aparelho</b> com a sua senha antes de ir para a nuvem: ninguém além de você consegue ler, nem o dono do servidor.</p>
    <div class="btns"><button class="btn ouro" data-sync="signup">Criar conta</button><button class="btn sec" data-sync="login">Entrar</button></div></div>`;
  const quando = SY.L.last ? new Date(SY.L.last).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  return `<div class="card"><h3>☁️ Sincronização <small>${SY.status === 'ok' ? 'ativa' : SY.status === 'relogin' ? 'entre novamente' : SY.status === 'erro' ? 'com erro' : ''}</small></h3>
    <div class="sum"><span>Conta</span><b>${esc(SY.L.email)}</b><span>Última sincronização</span><b>${SY.busy ? '<span class="spin"></span>' : quando}</b></div>
    ${SY.err ? `<div class="alert" style="display:block">${esc(SY.err)}</div>` : ''}
    <div class="btns">${SY.status === 'relogin' ? '<button class="btn ouro" data-sync="login">Entrar de novo</button>' : '<button class="btn" data-sync="now">Sincronizar agora</button>'}<button class="btn sec" data-sync="logout">Sair</button></div>
    <button class="btn danger block" style="margin-top:10px" data-sync="wipe">Apagar meus dados da nuvem</button></div>`;
}
function bindSyncCard(v) {
  $$('[data-sync]', v).forEach((b) => (b.onclick = () => {
    const a = b.dataset.sync;
    if (a === 'signup' || a === 'login') openAuth(a);
    if (a === 'now') runSync();
    if (a === 'logout') syncLogout();
    if (a === 'wipe') syncWipe();
  }));
}
function openAuth(mode) {
  let m = null;
  const draw = () => {
    const signup = mode === 'signup';
    const html = `${head(signup ? '☁️ Criar conta' : '☁️ Entrar')}
      <div class="f"><div class="seg" id="aMode"><button data-m="login" class="${!signup ? 'on' : ''}">Entrar</button><button data-m="signup" class="${signup ? 'on' : ''}">Criar conta</button></div></div>
      <div class="f"><label>E-mail</label><input id="aEmail" type="email" autocomplete="username" value="${esc((SY.L && SY.L.email) || '')}" placeholder="voce@email.com" /></div>
      <div class="f"><label>Senha do Pingou ${signup ? '(mínimo 8 caracteres)' : ''}</label><input id="aPass" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" /></div>
      ${signup ? `<div class="f"><label>Repita a senha</label><input id="aPass2" type="password" autocomplete="new-password" /></div>
      <div class="warn" style="font-size:12px;color:#92400E;background:#FEF3C7;border-radius:8px;padding:8px;margin-bottom:8px">🔐 A senha protege e criptografa seus dados. <b>Ela não pode ser recuperada</b>: se esquecer, os dados da nuvem ficam inacessíveis (os do aparelho continuam com você e podem ser enviados de novo com uma nova conta).</div>
      <label class="check"><input type="checkbox" id="aOk" /><span>Entendi que a senha não tem recuperação</span></label>` : '<p class="muted">Use o mesmo e-mail e senha em todos os seus aparelhos.</p>'}
      <p id="aErr" style="color:var(--bad);font-size:13px;min-height:1em"></p>
      <div class="btns"><button class="btn ouro" data-ok>${signup ? 'Criar conta e sincronizar' : 'Entrar e sincronizar'}</button></div>`;
    if (!m) m = openModal(html); else m.innerHTML = html;
    $$('[data-close]', m).forEach((b) => (b.onclick = () => closeModal()));
    $$('#aMode button', m).forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    $('[data-ok]', m).onclick = () => doAuth(mode, m);
  };
  draw();
}
async function doAuth(mode, m) {
  const err = (t) => { $('#aErr', m).textContent = t; };
  const email = $('#aEmail', m).value.trim().toLowerCase(), pass = $('#aPass', m).value;
  if (!/^\S+@\S+\.\S+$/.test(email)) return err('Informe um e-mail válido.');
  if (pass.length < 8) return err('A senha precisa ter pelo menos 8 caracteres.');
  if (mode === 'signup') {
    if ($('#aPass2', m).value !== pass) return err('As senhas não conferem.');
    if (!$('#aOk', m).checked) return err('Marque a confirmação sobre a recuperação da senha.');
  }
  const btn = $('[data-ok]', m); btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Protegendo a senha…';
  try {
    const lib = await fbLib();
    const { authSecret, encKey } = await deriveKeys(email, pass);
    btn.innerHTML = '<span class="spin"></span> Conectando…';
    const user = mode === 'signup' ? await lib.signUp(email, authSecret) : await lib.signIn(email, authSecret);
    const remote = lib.remoteFor(user.uid);
    const temNuvem = mode === 'login' && (await remote.hasData());
    const temLocal = S.tx.length > 0;
    let L = SY.L && SY.L.uid === user.uid ? SY.L : { uid: user.uid, email, cursor: 0, hashes: {} };
    L.email = email;
    if (temNuvem && temLocal && !(SY.L && SY.L.uid === user.uid)) {
      const escolha = await new Promise((res) => {
        const q = openModal(`${head('Já existem dados nos dois lugares')}<p>Este aparelho tem ${S.tx.length} lançamentos e a sua conta na nuvem também tem dados.</p>
          <div class="list"><div class="it" data-e="juntar"><div class="grow"><b>Juntar os dois</b><div class="sub">Mantém os lançamentos daqui e da nuvem. Categorias, cartões e regras da nuvem prevalecem.</div></div></div>
          <div class="it" data-e="nuvem"><div class="grow"><b>Usar só os da nuvem</b><div class="sub">Substitui o que está neste aparelho pelo que está na nuvem.</div></div></div></div>`);
        stack[stack.length - 1]._onclose = () => res(null);
        $$('[data-e]', q).forEach((el) => (el.onclick = () => { stack[stack.length - 1]._onclose = null; closeModal(); res(el.dataset.e); }));
      });
      if (!escolha) throw new Error('Cancelado.');
      if (escolha === 'nuvem') {
        replaceAll({ version: 1, tx: [], cats: DEFAULT_CATS.map((c) => ({ ...c })), rules: {}, seeded: true, catsVersion: 2, cards: {}, people: [], imports: [], settings: { saldoInicial: null, saldoData: null, contaResp: null, base: 'compra' } });
      }
    }
    await kvPut('encKey', encKey);
    await kvPut('sync', L);
    SY.L = L; SY.key = encKey; SY.status = 'ok'; SY.err = null;
    closeModal();
    toast(mode === 'signup' ? 'Conta criada. Sincronizando…' : 'Conectado. Sincronizando…');
    await runSync();
    render();
  } catch (e) {
    btn.disabled = false; btn.textContent = mode === 'signup' ? 'Criar conta e sincronizar' : 'Entrar e sincronizar';
    err(e.message || String(e));
  }
}
async function syncLogout() {
  if (!(await confirmBox('Sair da sincronização neste aparelho? Os dados continuam aqui e na nuvem; só param de sincronizar até você entrar de novo.', 'Sair'))) return;
  try { const lib = await fbLib(); await lib.logOut(); } catch (e) { /* segue */ }
  await kvPut('encKey', undefined); await kvPut('sync', undefined);
  SY.L = null; SY.key = null; SY.status = 'off'; SY.err = null; syncBadge(); render();
}
async function syncWipe() {
  if (!(await confirmBox('Apagar <b>todos os seus dados da nuvem</b>? Os dados deste aparelho continuam aqui. Outros aparelhos conectados deixam de receber atualizações.', 'Apagar da nuvem', true))) return;
  try {
    const lib = await fbLib();
    await lib.remoteFor(SY.L.uid).wipe();
    await lib.logOut();
    await kvPut('encKey', undefined); await kvPut('sync', undefined);
    SY.L = null; SY.key = null; SY.status = 'off'; syncBadge(); render(); toast('Dados apagados da nuvem');
  } catch (e) { toast(e.message || 'Não foi possível apagar'); }
}

/* ------------------------------------------------------------------ */
/* LINKS: abrir/copiar/enviar a versão web e o app                      */
/* ------------------------------------------------------------------ */
const linkWeb = () => SITE;
const linkApk = () => SITE + 'download/Pingou.apk';
function linkCardHtml() {
  return `<div class="card"><h3>🔗 Pingou no computador e no celular</h3>
    ${isNative() ? `<p class="muted" style="margin-top:-4px">Abra no computador pelo link abaixo e entre com o mesmo e-mail e senha da sincronização.</p>` : `<p class="muted" style="margin-top:-4px">Para usar no celular, aponte a câmera para o QR Code e instale o app Android.</p>`}
    <div class="f"><label>Versão para computador</label><div class="search" style="margin:0"><input readonly value="${esc(linkWeb())}" /><button class="btn sec" data-ln="copy-web">Copiar</button></div></div>
    <div class="btns" style="margin-bottom:12px">${isNative() ? '<button class="btn" data-ln="share-web">Enviar link</button><button class="btn sec" data-ln="open-web">Abrir</button>' : ''}</div>
    <div class="f"><label>App para Android (para você ou para compartilhar)</label><div class="search" style="margin:0"><input readonly value="${esc(linkApk())}" /><button class="btn sec" data-ln="copy-apk">Copiar</button></div></div>
    ${isNative() ? '<button class="btn ouro block" data-ln="share-apk">Compartilhar o Pingou com alguém</button>' : '<div id="qrApk" style="display:flex;justify-content:center;margin-top:6px"></div>'}
  </div>`;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (x) {} a.remove(); }
  toast('Link copiado');
}
async function shareText(title, text, url) {
  try {
    if (isNative() && NP.Share) await NP.Share.share({ title, text, url, dialogTitle: title });
    else if (navigator.share) await navigator.share({ title, text, url });
    else await copyText(url);
  } catch (e) { if (!/cancel/i.test(e.message || '')) copyText(url); }
}
function openExternal(url) { if (isNative()) window.location.href = url; else window.open(url, '_blank'); }
function bindLinkCard(v) {
  $$('[data-ln]', v).forEach((b) => (b.onclick = () => {
    const a = b.dataset.ln;
    if (a === 'copy-web') copyText(linkWeb());
    if (a === 'copy-apk') copyText(linkApk());
    if (a === 'open-web') openExternal(linkWeb());
    if (a === 'share-web') shareText('Pingou no computador', 'Abra o Pingou no computador: ', linkWeb());
    if (a === 'share-apk') shareText('Pingou — controle financeiro', 'Conheça o Pingou, app de controle financeiro. Baixe e instale no Android: ', linkApk());
  }));
  const q = $('#qrApk', v);
  if (q) loadQr().then(() => { try { const qr = window.qrcode(0, 'M'); qr.addData(linkApk()); qr.make(); q.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: false }); } catch (e) { q.remove(); } }).catch(() => q.remove());
}
let qrLoading = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  if (!qrLoading) qrLoading = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'lib/qrcode.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  return qrLoading;
}
function openLinks() {
  const m = openModal(`${head('🔗 Links do Pingou')}${linkCardHtml().replace('<div class="card">', '<div>').replace(/<h3>.*?<\/h3>/, '')}`);
  bindLinkCard(m);
}

/* ------------------------------------------------------------------ */
/* ATUALIZAÇÕES (APK) — o site publica version.json; o app avisa quando há versão nova */
/* ------------------------------------------------------------------ */
// endereço principal do site; o version.json pode indicar um novo endereço ("site") no futuro, sem precisar de outro APK
const SITES_PADRAO = ['https://pingou-silk.vercel.app/', 'https://rodrigornf.github.io/pingou/'];
let SITE = (() => { try { return localStorage.getItem('pingou-site') || SITES_PADRAO[0]; } catch (e) { return SITES_PADRAO[0]; } })();
async function fetchVersion() {
  const lista = [...new Set([SITE, ...SITES_PADRAO])];
  for (const base of lista) {
    try {
      const r = await fetch(base + 'version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) continue;
      const v = await r.json();
      if (v.site && /^https:\/\//.test(v.site)) { SITE = v.site.endsWith('/') ? v.site : v.site + '/'; try { localStorage.setItem('pingou-site', SITE); } catch (e) {} }
      else SITE = base;
      return v;
    } catch (e) { /* tenta o próximo */ }
  }
  throw new Error('sem conexão');
}
async function checkUpdate(manual) {
  if (!isNative() || !NP.App) return;
  try {
    const info = await NP.App.getInfo();
    const atual = parseInt(info.build, 10) || 0;
    const v = await fetchVersion();
    if (v.versionCode > atual) {
      if (!manual && localStorage.getItem('pingou-pular') === String(v.versionCode)) return;
      const m = openModal(`${head('💧 Nova versão do Pingou')}<p>A versão <b>${esc(v.versionName)}</b> está disponível (você está na ${esc(info.version)}).</p>
        ${v.notas ? `<div class="muted" style="white-space:pre-line;margin-bottom:12px">${esc(v.notas)}</div>` : ''}
        <p class="muted">O download abre no navegador. Depois é só tocar no arquivo e em <b>Instalar</b>: ela instala por cima e mantém seus dados.</p>
        <div class="btns"><button class="btn sec" data-skip>Agora não</button><button class="btn ouro" data-get>Baixar atualização</button></div>`);
      $('[data-skip]', m).onclick = () => { try { localStorage.setItem('pingou-pular', String(v.versionCode)); } catch (e) {} closeModal(); };
      $('[data-get]', m).onclick = () => { closeModal(); window.location.href = new URL(v.url, SITE).href; };
    } else if (manual) toast('Você já está na versão mais nova');
  } catch (e) { if (manual) toast('Não foi possível verificar agora (sem internet?)'); }
}

/* ------------------------------------------------------------------ */
/* Inicialização                                                        */
/* ------------------------------------------------------------------ */
async function init() {
  await load();
  // mês inicial: o mais recente com movimento
  const counts = {};
  S.tx.filter((t) => statusOf(t) === 'realizado').forEach((t) => { const m = monthOf(t); counts[m] = (counts[m] || 0) + 1; });
  const months = Object.keys(counts).filter((m) => counts[m] >= 5).sort();
  if (months.length) ui.ref = months[months.length - 1];
  $$('#tabs button').forEach((b) => (b.onclick = () => goTab(b.dataset.tab)));
  $('#fileFatura').onchange = (e) => { handleFile(e.target.files[0], 'fatura'); e.target.value = ''; };
  $('#fileExtrato').onchange = (e) => { handleFile(e.target.files[0], 'extrato'); e.target.value = ''; };
  $('#fileBackup').onchange = (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
  if (isNative() && NP.App) {
    NP.App.addListener('backButton', () => {
      if (stack.length) closeModal();
      else if (ui.tab !== 'painel') goTab('painel');
      else NP.App.exitApp();
    });
    NP.App.addListener('pause', () => saveNow().catch(() => {}));
  }
  $('#fileVale').onchange = (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) handleVale(fs); };
  render();
  setOnSave(() => scheduleSync());
  $('#syncBadge').onclick = () => goTab('ajustes');
  $('#linkBtn').onclick = openLinks;
  syncInit();
  if (isNative() && NP.App) NP.App.addListener('resume', () => scheduleSync(500));
  window.addEventListener('focus', () => scheduleSync(800));
  window.addEventListener('online', () => scheduleSync(800));
  setTimeout(() => checkUpdate(false), 6000);
  if (!isNative() && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.__pingou = { S, ui, render, handleFile, SY, runSync, valeFromWords: (lst) => reviewVale(mergeVale(lst.map((x) => P.parseAleloWords(x.words, x.width))), lst.length) };
init();
