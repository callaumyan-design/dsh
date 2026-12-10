import * as lib from './lib.js';

const $ = (sel) => document.querySelector(sel);
const HORIZON = 92; // 预测多少天

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KIND = { reset: '直接重置', voucher: '发了自己领的重置' };
const ptFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

const state = {
  data: null,
  today: lib.todayBJ(),
  month: null, // { y, m }
  enabled: new Set(),
  selected: null,
  showAll: false,
};
let byProvider = {}; // id → 记录（带 time、day）
let eventsByDay = new Map(); // day → 记录
let fcByDay = new Map(); // day → [{ provider, p, rate, factors }]
let summaries = {}; // id → summarize() 的结果
let providerOf = {};

// ---- 加载 ----

async function load() {
  const res = await fetch('resets.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const errors = lib.validate(data);
  if (errors.length) console.warn('数据有问题：', errors);
  return data;
}

function prepare(data) {
  state.data = data;
  providerOf = Object.fromEntries(data.providers.map((p) => [p.id, p]));
  for (const p of data.providers) {
    state.enabled.add(p.id);
    byProvider[p.id] = lib.eventsOf(data.events, p.id);
    for (const e of byProvider[p.id]) {
      if (!eventsByDay.has(e.day)) eventsByDay.set(e.day, []);
      eventsByDay.get(e.day).push(e);
    }
    const fc = lib.forecast(data, p.id, state.today, HORIZON);
    summaries[p.id] = { ...lib.summarize(fc), rate: fc[0].rate };
    for (const f of fc) {
      if (!fcByDay.has(f.day)) fcByDay.set(f.day, []);
      fcByDay.get(f.day).push({ provider: p.id, ...f });
    }
  }
  for (const list of eventsByDay.values()) list.sort((a, b) => a.time - b.time);
  const [y, m] = lib.fromDay(state.today).split('-').map(Number);
  state.month = { y, m };
  state.selected = state.today;
}

// ---- 小部件 ----

const initial = (p) => p.company[0];
const chip = (e) => {
  const p = providerOf[e.provider];
  return `<i class="chip chip-${e.kind}" style="--c:${p.color}" title="${esc(`${p.name}：${KIND[e.kind]}`)}">${esc(initial(p))}</i>`;
};
const fmtDay = (d) => {
  const [, m, dd] = lib.fromDay(d).split('-');
  return `${Number(m)} 月 ${Number(dd)} 日（${lib.WEEKDAYS[lib.weekday(d)]}）`;
};
const shortTime = (ms) => lib.formatBJ(ms).slice(5).replace('-', '/');

function eventLine(e) {
  const p = providerOf[e.provider];
  const tags = [];
  if (e.partial) tags.push('<span class="tag">只发给部分人</span>');
  if (e.confidence === 'reported') tags.push('<span class="tag">只有一家追踪站记录</span>');
  if (e.until) tags.push(`<span class="tag">领取截止 ${esc(lib.formatBJ(Date.parse(e.until)).slice(5))}</span>`);
  return `<li class="event">
    ${chip(e)}
    <div>
      <div><b>${esc(p.name)}</b> · ${KIND[e.kind]} · <time datetime="${new Date(e.time).toISOString()}">${esc(lib.formatBJ(e.time))}</time>
        <span class="muted">（美西 ${esc(ptFormat.format(e.time))}）</span></div>
      <div>${esc(e.reason)}</div>
      <div class="muted">范围：${esc(e.scope)} · <a href="${esc(e.source)}" rel="noopener" target="_blank">原帖</a> ${tags.join(' ')}</div>
    </div>
  </li>`;
}

// ---- 顶部提醒：还能领的重置、今天的重置 ----

function renderNotice() {
  const now = Date.now();
  const items = [];
  for (const e of state.data.events) {
    if (!e.until) continue;
    const end = Date.parse(e.until);
    if (end <= now) continue;
    const p = providerOf[e.provider];
    const hours = (end - now) / 3600000;
    const left = hours < 48 ? `还剩 ${Math.max(1, Math.floor(hours))} 小时` : `还剩 ${Math.floor(hours / 24)} 天`;
    items.push(`<p class="notice notice-voucher">${chip({ ...e })}
      <span><b>${esc(p.name)}</b> 有一次可以自己领的重置还没过期：${esc(e.scope)}。截止北京时间 ${esc(lib.formatBJ(end))}（${left}）。
      <a href="${esc(e.source)}" rel="noopener" target="_blank">原帖</a></span></p>`);
  }
  const todays = (eventsByDay.get(state.today) ?? []).filter((e) => !e.partial);
  for (const e of todays) {
    items.push(`<p class="notice">${chip(e)}<span><b>${esc(providerOf[e.provider].name)}</b> 今天 ${esc(lib.formatBJ(e.time).slice(11))} 刚${e.kind === 'reset' ? '重置过' : '发了自己领的重置'}：${esc(e.reason)}。<a href="${esc(e.source)}" rel="noopener" target="_blank">原帖</a></span></p>`);
  }
  $('#notice').innerHTML = items.join('');
}

// ---- 每家一张卡片 ----

function renderCards() {
  $('#cards').innerHTML = state.data.providers.map((p) => {
    const evs = byProvider[p.id].filter((e) => !e.partial);
    const last = evs.at(-1);
    const s = summaries[p.id];
    const count = (n) => new Set(evs.filter((e) => e.day > state.today - n && e.day <= state.today).map((e) => e.day)).size;
    const best14 = lib.summarize(lib.forecast(state.data, p.id, state.today, 14)).best;
    const bestWhy = best14.factors.filter((f) => f.factor >= 1.3).map((f) => f.label);
    return `<article class="card pcard" style="--c:${p.color}">
      <h2><i class="dot"></i>${esc(p.name)} <small>${esc(p.company)}</small></h2>
      <div class="big">
        <div><b>${lib.pct(s.within[7])}</b><span>7 天内有重置</span></div>
        <div><b>${lib.pct(s.within[30])}</b><span>30 天内</span></div>
      </div>
      <dl class="facts">
        <dt>上次</dt><dd>${last ? `${esc(shortTime(last.time))}（${lib.ago(state.today - last.day)}）<br><span class="muted">${esc(last.reason)}</span>` : '没有记录'}</dd>
        <dt>频率</dt><dd>近 30 天 ${count(30)} 天有重置，近 90 天 ${count(90)} 天<br><span class="muted">按最近的节奏，大约每 ${lib.everyDays(s.rate)} 一次</span></dd>
        <dt>两周内最可能</dt><dd>${esc(fmtDay(best14.day))}，${lib.pct(best14.p)}${bestWhy.length ? `<br><span class="muted">${esc(bestWhy.join('、'))}</span>` : ''}</dd>
      </dl>
      <p class="muted small">${esc(p.who)}宣布。${esc(p.note)}。</p>
    </article>`;
  }).join('');
}

// ---- 日历 ----

function renderFilters() {
  $('#filters').innerHTML = '<legend class="sr-only">显示哪几家</legend>' + state.data.providers.map((p) => `
    <label class="filter" style="--c:${p.color}">
      <input type="checkbox" value="${esc(p.id)}" ${state.enabled.has(p.id) ? 'checked' : ''}>
      <i class="dot"></i>${esc(p.name)}
    </label>`).join('');
}

function monthBounds() {
  const first = Math.min(...state.data.providers.map((p) => lib.toDay(p.since)));
  const [fy, fm] = lib.fromDay(first).split('-').map(Number);
  const [ly, lm] = lib.fromDay(state.today + HORIZON - 1).split('-').map(Number);
  return { min: fy * 12 + fm - 1, max: ly * 12 + lm - 1 };
}

function renderCalendar() {
  const { y, m } = state.month;
  $('#cal-title').textContent = `${y} 年 ${m} 月`;
  const idx = y * 12 + m - 1;
  const b = monthBounds();
  $('#prev').disabled = idx <= b.min;
  $('#next').disabled = idx >= b.max;

  const head = ['一', '二', '三', '四', '五', '六', '日'].map((w) => `<div class="cal-wd" role="columnheader">${w}</div>`).join('');
  const cells = lib.monthGrid(y, m).map(({ day, inMonth }) => {
    const evs = (eventsByDay.get(day) ?? []).filter((e) => state.enabled.has(e.provider));
    const fcs = day >= state.today ? (fcByDay.get(day) ?? []).filter((f) => state.enabled.has(f.provider)) : [];
    const occ = [...new Set(state.data.providers.flatMap((p) => lib.occasionsOn(state.data.occasions, p.id, day).map((o) => o.label)))];
    const cls = ['cal-day', inMonth ? '' : 'out', day === state.today ? 'today' : '', day === state.selected ? 'selected' : '', day < state.today ? 'past' : ''].filter(Boolean).join(' ');
    const label = [fmtDay(day), ...evs.map((e) => `${providerOf[e.provider].name}${KIND[e.kind]}`), ...fcs.map((f) => `${providerOf[f.provider].name} ${lib.pct(f.p)}`), ...occ].join('，');
    const bars = fcs.map((f) => {
      const p = providerOf[f.provider];
      const alpha = Math.min(1, 0.12 + f.p * 2);
      return `<span class="pbar" style="--c:${p.color};--a:${alpha.toFixed(2)}"><i>${esc(initial(p))}</i>${lib.pct(f.p)}</span>`;
    }).join('');
    return `<button type="button" role="gridcell" class="${cls}" data-day="${day}" aria-label="${esc(label)}" ${day === state.selected ? 'aria-selected="true"' : ''}>
      <span class="num">${Number(lib.fromDay(day).slice(8))}</span>
      ${occ.length ? `<span class="occ">${esc(occ[0])}</span>` : ''}
      ${evs.length ? `<span class="chips">${evs.map(chip).join('')}</span>` : ''}
      ${bars ? `<span class="pbars">${bars}</span>` : ''}
    </button>`;
  }).join('');
  $('#cal').innerHTML = head + cells;
  renderDetail();
}

function renderDetail() {
  const day = state.selected;
  if (day == null) {
    $('#detail').innerHTML = '';
    return;
  }
  const evs = (eventsByDay.get(day) ?? []).filter((e) => state.enabled.has(e.provider));
  const fcs = day >= state.today ? (fcByDay.get(day) ?? []).filter((f) => state.enabled.has(f.provider)) : [];
  let html = `<h3>${esc(fmtDay(day))}${day === state.today ? ' · 今天' : ''}</h3>`;
  if (evs.length) html += `<ul class="events">${evs.map(eventLine).join('')}</ul>`;
  else if (day < state.today) html += '<p class="muted">这天没有重置。</p>';
  if (fcs.length) {
    html += `<p class="muted">${day === state.today ? '今天' : '这天'}的预测：</p><ul class="fcs">` + fcs.map((f) => {
      const p = providerOf[f.provider];
      const base = 1 - Math.exp(-f.rate);
      const parts = f.factors.filter((x) => Math.abs(x.factor - 1) >= 0.05).map((x) => `${esc(x.label)} ×${x.factor.toFixed(1)}`);
      return `<li><i class="dot" style="--c:${p.color}"></i><b>${esc(p.name)}</b> ${lib.pct(f.p)}
        <span class="muted">（平时一天 ${lib.pct(base)}${parts.length ? `；${parts.join('；')}` : ''}）</span></li>`;
    }).join('') + '</ul>';
  } else if (day >= state.today + HORIZON) {
    html += '<p class="muted">只预测未来 ' + HORIZON + ' 天。</p>';
  }
  $('#detail').innerHTML = html;
}

// ---- 全部记录 ----

function renderList() {
  const all = state.data.events
    .filter((e) => state.enabled.has(e.provider))
    .map((e) => ({ ...e, time: lib.eventTime(e) }))
    .sort((a, b) => b.time - a.time);
  const shown = state.showAll ? all : all.slice(0, 20);
  let html = '';
  let month = '';
  for (const e of shown) {
    const mm = lib.formatBJ(e.time).slice(0, 7);
    if (mm !== month) {
      if (month) html += '</ul>';
      month = mm;
      html += `<h3>${Number(mm.slice(0, 4))} 年 ${Number(mm.slice(5))} 月</h3><ul class="events">`;
    }
    html += eventLine(e);
  }
  if (month) html += '</ul>';
  if (!state.showAll && all.length > shown.length) html += `<button type="button" class="more" id="more">显示全部 ${all.length} 条</button>`;
  $('#list').innerHTML = html || '<p class="muted">没有选中的厂商。</p>';
}

// ---- 回测表 ----

function renderBacktest() {
  const rows = state.data.providers.map((p) => {
    const r = lib.backtest(state.data, p.id, state.today);
    if (!r) return '';
    const verdict = r.skill > 0.05 ? '比平均频率准' : r.skill > -0.02 ? '和平均频率差不多' : '不如平均频率';
    return `<tr><th scope="row"><i class="dot" style="--c:${p.color}"></i>${esc(p.name)}</th>
      <td>${r.samples}</td><td>${lib.pct(r.observed)}</td><td>${lib.pct(r.predicted)}</td>
      <td>${(r.skill * 100).toFixed(0)}%<br><span class="muted">${verdict}</span></td></tr>`;
  }).join('');
  $('#backtest').innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th scope="col">厂商</th><th scope="col">检验了几天</th><th scope="col">实际有重置的比例</th><th scope="col">模型平均给的概率</th><th scope="col">提升</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="muted small">“提升”= 1 − 模型的 Brier 分数 ÷ 平均频率的 Brier 分数，大于 0 就是比单纯按平均频率猜更准。后两列越接近，说明预测整体不偏高也不偏低。</p>`;
}

// ---- 交互 ----

function shiftMonth(n) {
  const idx = state.month.y * 12 + state.month.m - 1 + n;
  state.month = { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
  renderCalendar();
}

function bind() {
  $('#prev').addEventListener('click', () => shiftMonth(-1));
  $('#next').addEventListener('click', () => shiftMonth(1));
  $('#today').addEventListener('click', () => {
    const [y, m] = lib.fromDay(state.today).split('-').map(Number);
    state.month = { y, m };
    state.selected = state.today;
    renderCalendar();
  });
  $('#cal').addEventListener('click', (ev) => {
    const cell = ev.target.closest('[data-day]');
    if (!cell) return;
    state.selected = Number(cell.dataset.day);
    renderCalendar();
    $(`[data-day="${state.selected}"]`)?.focus();
  });
  $('#filters').addEventListener('change', (ev) => {
    const id = ev.target.value;
    if (ev.target.checked) state.enabled.add(id);
    else state.enabled.delete(id);
    renderCalendar();
    renderList();
  });
  $('#list').addEventListener('click', (ev) => {
    if (ev.target.id !== 'more') return;
    state.showAll = true;
    renderList();
  });
}

async function main() {
  try {
    prepare(await load());
  } catch (err) {
    $('#cards').innerHTML = `<p class="message-error">数据加载失败：${esc(err.message)}</p>`;
    return;
  }
  $('#footer').insertAdjacentHTML('beforeend', ` 数据更新到 ${esc(state.data.updated)}。`);
  renderNotice();
  renderCards();
  renderFilters();
  renderCalendar();
  renderList();
  bind();
  // 回测要把过去每一天都算一遍，放到页面画完之后
  setTimeout(renderBacktest, 0);
}

main();
