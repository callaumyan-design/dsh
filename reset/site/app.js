import * as lib from './lib.js';

const $ = (sel) => document.querySelector(sel);
const HORIZON = 92; // 预测多少天
const SOON = 7; // “未来几天”的概率看多少天
const NEXTRESET = 'https://nextreset.org/api/v1/events.json'; // Codex 官方预告，随时更新，允许跨站读取

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KIND = { reset: '直接重置', voucher: '发了一次自己领的重置' };

const state = { data: null, today: lib.todayBJ(), month: null, selected: null };
let providerOf = {};
let eventsByDay = new Map(); // day → 记录（带 time）
let forecasts = {}; // 哪家 → 从今天起每天的预测
let planned = {}; // 哪家 → 官方预告 { day, source }

// 别处（比如 callaum.com）放的是发布时的副本；数据每天自动更新在 GitHub 网站上，所以先去那里取最新的，取不到再用自带的。
const LIVE = 'https://callaumyan-design.github.io/dsh/reset/resets.json';

async function fetchData(url, timeout) {
  const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const freshness = (d) => d.checked ?? d.updated;
const newer = (a, b) => freshness(a) > freshness(b);

async function load() {
  const remote = new URL(LIVE).origin === location.origin
    ? Promise.resolve(null)
    : fetchData(LIVE, 6000).then((d) => (lib.validate(d).length ? null : d)).catch(() => null);
  const [local, live] = await Promise.all([fetchData('resets.json', 15000).catch((err) => err), remote]);
  if (local instanceof Error && !live) throw local;
  const data = local instanceof Error || (live && newer(live, local)) ? live : local;
  const errors = lib.validate(data);
  if (errors.length) console.warn('数据有问题：', errors);
  return data;
}

function prepare(data) {
  state.data = data;
  providerOf = Object.fromEntries(data.providers.map((p) => [p.id, p]));
  for (const p of data.providers) {
    for (const e of lib.eventsOf(data.events, p.id)) {
      if (!eventsByDay.has(e.day)) eventsByDay.set(e.day, []);
      eventsByDay.get(e.day).push(e);
    }
    forecasts[p.id] = lib.forecast(data, p.id, state.today, HORIZON);
  }
  for (const list of eventsByDay.values()) list.sort((a, b) => a.time - b.time);
  const [y, m] = lib.fromDay(state.today).split('-').map(Number);
  state.month = { y, m };
  state.selected = state.today;
}

async function loadPlanned() {
  const landed = state.data.events.filter((e) => e.provider === 'codex').map(lib.eventTime);
  const codex = lib.pendingAnnouncement(await fetchData(NEXTRESET, 10000), landed, Date.now());
  if (codex) planned = { codex };
}

const fmtDay = (d) => {
  const [, m, dd] = lib.fromDay(d).split('-');
  return `${Number(m)} 月 ${Number(dd)} 日 ${lib.WEEKDAYS[lib.weekday(d)]}`;
};

/** 这天涂哪几家：发给所有人的重置（只发给少数人的不涂），每家一次。 */
const paintedOn = (day) => [...new Set((eventsByDay.get(day) ?? []).filter((e) => !e.partial).map((e) => e.provider))];
const plannedOn = (day) => state.data.providers.filter((p) => planned[p.id]?.day === day);
/** 从今天到 day（含）至少重置一次的概率，三家一行。 */
const chances = (day) => state.data.providers
  .map((p) => `${esc(p.name)} <b>${lib.pct(lib.chanceWithin(forecasts[p.id], day - state.today + 1, planned[p.id]?.day))}</b>`).join(' · ');

function renderKeys() {
  $('#keys').innerHTML = state.data.providers
    .map((p) => `<span><i class="sw" style="--c:${p.color}"></i>${esc(p.name)}</span>`)
    .join('') + `<span><i class="sw" style="--c:var(--rose)"></i>今天</span><span><i class="sw sw-likely"></i>官方预告（约 ${lib.pct(lib.ANNOUNCED_P)} 当天兑现）</span>`;
}

/** 这个月一共几天有重置，按家数。 */
function renderTally(cells) {
  const days = cells.filter((c) => c.inMonth && c.day <= state.today).map((c) => c.day);
  const counts = state.data.providers
    .map((p) => [p, days.filter((d) => paintedOn(d).includes(p.id)).length])
    .filter(([, n]) => n);
  const parts = counts.map(([p, n]) => `${esc(p.name)} <b>${n}</b> 天`);
  const past = parts.length ? `这个月重置过：${parts.join(' · ')}` : (days.length ? '这个月还没有重置' : '');
  $('#tally').innerHTML = `${past ? `<span>${past}</span>` : ''}<span>未来 ${SOON} 天会重置：${chances(state.today + SOON - 1)}</span>`;
}

function monthBounds() {
  const first = Math.min(...state.data.providers.map((p) => lib.toDay(p.since)));
  const [fy, fm] = lib.fromDay(first).split('-').map(Number);
  const [ly, lm] = lib.fromDay(state.today + HORIZON - 1).split('-').map(Number);
  return { min: fy * 12 + fm - 1, max: ly * 12 + lm - 1 };
}

function renderCalendar(animate = false) {
  const { y, m } = state.month;
  $('#month .m').textContent = `${m}月`;
  $('#month .y').textContent = String(y);
  const idx = y * 12 + m - 1;
  const b = monthBounds();
  $('#prev').disabled = idx <= b.min;
  $('#next').disabled = idx >= b.max;

  const grid = lib.monthGrid(y, m);
  const head = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
    .map((w, i) => `<div class="cal-wd${i >= 5 ? ' we' : ''}" role="columnheader">${w}</div>`).join('');
  renderTally(grid);
  const cells = grid.map(({ day, inMonth }) => {
    const painted = paintedOn(day).map((id) => providerOf[id]);
    const plans = plannedOn(day);
    const cls = ['cal-day', inMonth ? '' : 'out', day === state.today ? 'today' : '', day === state.selected ? 'selected' : '', painted.length ? 'painted' : ''].filter(Boolean).join(' ');
    const label = [
      fmtDay(day),
      ...painted.map((p) => `${p.name} 重置`),
      ...plans.map((p) => `${p.name} 官方预告重置`),
    ].join('，');
    const fills = painted.length
      ? `<span class="fills" style="--split:${lib.diagonalSplit(painted.map((p) => p.color))}"></span>`
      : '';
    const marks = plans.length
      ? `<span class="likely">${plans.map((p) => `<span class="mark" style="--c:${p.color}">${lib.pct(lib.ANNOUNCED_P)}</span>`).join('')}</span>`
      : '';
    return `<button type="button" role="gridcell" class="${cls}" data-day="${day}" aria-label="${esc(label)}" ${day === state.selected ? 'aria-selected="true"' : ''}>
      ${fills}<span class="num">${Number(lib.fromDay(day).slice(8))}</span>${marks}
    </button>`;
  }).join('');
  $('#cal').innerHTML = head + cells;
  if (animate) {
    $('#cal').classList.remove('turn');
    void $('#cal').offsetWidth; // 重新触发动画
    $('#cal').classList.add('turn');
  }
  renderDetail();
}

function renderDetail() {
  const day = state.selected;
  const evs = eventsByDay.get(day) ?? [];
  let html = `<h3>${esc(fmtDay(day))}${day === state.today ? ' · 今天' : ''}</h3>`;
  if (evs.length) {
    html += '<ul>' + evs.map((e) => {
      const p = providerOf[e.provider];
      const extra = e.partial ? '（只发给部分人）' : '';
      return `<li><i class="sw" style="--c:${p.color}"></i><div><b>${esc(p.name)}</b> ${esc(e.reason)}
        <div class="meta">${esc(lib.formatBJ(e.time).slice(11))} · ${KIND[e.kind]}${extra} · <a href="${esc(e.source)}" rel="noopener" target="_blank">原帖</a></div></div></li>`;
    }).join('') + '</ul>';
  } else if (day < state.today) {
    html += '<p>这天没有重置。</p>';
  }
  for (const p of plannedOn(day)) {
    html += `<p class="chance"><b>${esc(p.name)}</b> 官方预告这天重置 · <a href="${esc(planned[p.id].source)}" rel="noopener" target="_blank">原帖</a></p>`;
  }
  if (day > state.today && day < state.today + HORIZON) {
    html += `<p class="chance">今天到这天之间会重置：${chances(day)}</p>`;
  }
  $('#detail').innerHTML = html;
}

function shiftMonth(n) {
  const idx = state.month.y * 12 + state.month.m - 1 + n;
  const b = monthBounds();
  if (idx < b.min || idx > b.max) return;
  state.month = { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
  renderCalendar(true);
}

function bind() {
  $('#prev').addEventListener('click', () => shiftMonth(-1));
  $('#next').addEventListener('click', () => shiftMonth(1));
  $('#today').addEventListener('click', () => {
    const [y, m] = lib.fromDay(state.today).split('-').map(Number);
    state.month = { y, m };
    state.selected = state.today;
    renderCalendar(true);
  });
  // 手机上左右滑动翻月
  let touch = null;
  $('#cal').addEventListener('touchstart', (ev) => {
    touch = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
  }, { passive: true });
  $('#cal').addEventListener('touchend', (ev) => {
    if (!touch) return;
    const dx = ev.changedTouches[0].clientX - touch.x;
    const dy = ev.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftMonth(dx < 0 ? 1 : -1);
  });
  // 键盘：PageUp / PageDown 翻月
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'PageUp') shiftMonth(-1);
    if (ev.key === 'PageDown') shiftMonth(1);
  });
  $('#cal').addEventListener('click', (ev) => {
    const cell = ev.target.closest('[data-day]');
    if (!cell) return;
    state.selected = Number(cell.dataset.day);
    renderCalendar();
    $(`[data-day="${state.selected}"]`)?.focus();
  });
}

async function main() {
  try {
    prepare(await load());
  } catch (err) {
    $('#cal').innerHTML = `<p class="error">数据加载失败：${esc(err.message)}</p>`;
    return;
  }
  const checked = freshness(state.data);
  const stale = state.today - lib.toDay(checked);
  $('#updated').textContent = `。最后检查：${checked}${stale >= 3 ? `（已经 ${stale} 天没更新，可能漏了最近的重置）` : ''}`;
  renderKeys();
  renderCalendar();
  bind();
  try {
    await loadPlanned();
    if (planned.codex) renderCalendar();
  } catch (err) {
    console.warn('官方预告没读到：', err);
    $('#updated').textContent += '。官方预告这次没读到';
  }
}

main();
