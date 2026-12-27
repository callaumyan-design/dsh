import { MAX_COUNT, draw, normalize } from './rng.js';
import { sound } from './sound.js';

const MACHINES = [
  { id: 'dice', name: '骰子', verb: '掷', load: () => import('./machines/dice.js'), icon: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>' },
  { id: 'sticks', name: '签筒', verb: '求签', load: () => import('./machines/sticks.js'), icon: '<path d="M7 11h10l-.8 10H7.8z"/><path d="M9.5 11 7.5 3.5M12 11V2.5M14.5 11l2-7.5"/>' },
  { id: 'stars', name: '星群', verb: '观星', load: () => import('./machines/stars.js'), icon: '<path d="M10.5 4c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/><path d="M19 4v3M17.5 5.5h3M18.5 17.5v3M17 19h3"/>' },
  { id: 'ink', name: '水墨', verb: '落墨', load: () => import('./machines/ink.js'), icon: '<path d="M12 3c3.2 3.9 4.8 6.6 4.8 8.8a4.8 4.8 0 0 1-9.6 0C7.2 9.6 8.8 6.9 12 3z"/><path d="M4 18.5c2.5-1.3 5-1.3 8 0s5.5 1.3 8 0"/>' },
  { id: 'flips', name: '翻点', verb: '翻', load: () => import('./machines/flips.js'), icon: '<g fill="currentColor" stroke="none"><circle cx="6" cy="6" r="2.5"/><circle cx="12" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/></g><g stroke-width="1.3"><circle cx="12" cy="6" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="12" r="2"/><circle cx="12" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></g>' },
  { id: 'balls', name: '摇号', verb: '开摇', load: () => import('./machines/balls.js'), icon: '<circle cx="12" cy="10" r="7.5"/><path d="M7.5 20.5h9M9 17l-1 3.5M15 17l1 3.5"/><circle cx="9.5" cy="12.5" r="1.9"/><circle cx="14" cy="13" r="1.9"/><circle cx="12" cy="8.5" r="1.9"/>' },
];
const PRESETS = [[1, 6], [1, 10], [1, 20], [1, 100], [1, 1000], [0, 9999]];

const $ = (id) => document.getElementById(id);
const root = document.documentElement, stage = $('stage');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('chance:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('chance:' + k, JSON.stringify(v)); } catch { /* 存不了就只在这次有效 */ } },
};

let wish = store.get('spec', {});   // 用户填的原样；输到一半时个数可能暂时超出范围，先记着
let spec = normalize(wish);         // 整理后真正生效的
let log = store.get('log', []);
if (!Array.isArray(log)) log = [];
let last = null;      // 最近一次：{ values, spec }
let busy = null;      // 正在演的那一次
let hurry = false;    // 跳过剩下的动画
let opening = false;  // 正在演的是打开页面时自动的那次
let again = false;    // 开场没演完就按了：马上正式抽一次
let eager = false;    // 还没载入完就按了：载入完马上抽
let began = 0;
let motion = store.get('motion', true) !== false;
let trouble = '';     // 用不了 3D 的原因：gl 没有 WebGL，load 没加载成功
let meta = null, machine = null;
const made = {};

// —— 渲染器：六台机器共用一个 ——
let renderer = null, THREE = null;
const fonts = [['900 20px Song', '第签'], ['20px Brush', '偶'], ['800 20px Bodoni', '1'], ['700 20px Outfit', '1'], ['900 20px Archivo', '1']];
async function boot() {
  const wait = Promise.all(fonts.map(([f, s]) => document.fonts.load(f, s).catch(() => {})));
  const engine = import('./stage.js').then((m) => m.THREE, (e) => { console.error(e); trouble = 'load'; });
  await Promise.race([wait, new Promise((r) => setTimeout(r, 4000))]);
  THREE = await engine;
  if (!THREE) return;
  // 有的显卡只肯给低配的画布，退一步再试一次
  for (const more of [{ antialias: true, powerPreference: 'high-performance' }, { antialias: false }]) {
    try { renderer = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, ...more }); break; } catch { trouble = 'gl'; }
  }
  if (renderer) {
    trouble = '';
    renderer.debug.onShaderError = (gl, program) => { console.error('着色器不兼容', gl.getProgramInfoLog(program)); broken = true; };
    renderer.setClearColor(0, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // 手机切到后台可能收走显存，回来时重开一遍最省事（结果和设置都存着）
    $('gl').addEventListener('webglcontextlost', (e) => e.preventDefault());
    $('gl').addEventListener('webglcontextrestored', () => location.reload());
  }
}

let dirty = true, resizing = 0, broken = false;
let quality = 1, slow = 0;   // 平均每帧用时，太慢就降清晰度
function viewport() {
  const w = innerWidth, h = innerHeight;
  // 水墨每个像素算得多，总像素限制得紧一些；画得慢的设备再降一档
  const budget = (meta?.id === 'ink' ? 3.2e6 : 6e6) * quality;
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.max(0.75, Math.sqrt(budget / (w * h))));
  const bottom = Math.round(h - $('result').getBoundingClientRect().top), top = Math.round(document.querySelector('header').getBoundingClientRect().bottom);
  return { w, h, dpr, top, bottom: Math.min(bottom, h * 0.5) };
}
function fit() {
  const v = viewport();
  root.style.setProperty('--deck-top', Math.round(innerHeight - document.querySelector('.deck').getBoundingClientRect().top + 10) + 'px');
  root.style.setProperty('--foot', v.bottom + 'px');
  if (renderer) { renderer.setPixelRatio(v.dpr); renderer.setSize(v.w, v.h, false); }
  machine?.resize(v);
  dirty = true;
}
addEventListener('resize', () => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(fit); });

let before = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  if (!machine) return;
  if (busy) slow = slow * 0.95 + dt * 0.05;
  try {
    machine.update(dt, now / 1000);
    if (machine.idle && !dirty) return;
    dirty = false;
    machine.render();
    if (broken && !machine.flat) throw new Error('3D 画不出来');
  } catch (e) { degrade(e); }
}

// —— 换机器 ——
async function make(m) {
  if (made[m.id]) return made[m.id];
  if (renderer) {
    try { return (made[m.id] = (await m.load()).default({ renderer, sound, small: Math.min(innerWidth, innerHeight) < 560 })); } catch (e) { console.error(e); trouble = 'load'; }
  }
  return (made[m.id] = await flat(m));
}
/** 不用 3D 的版本；连它也起不来就只剩一个大数字 */
async function flat(m) {
  try { return Object.assign((await import('./machines/flat.js')).default({ id: m.id, stage, sound }), { flat: true }); } catch (e) {
    console.error(e);
    return (made.plain ??= Object.assign((await import('./machines/plain.js')).default({ stage }), { flat: true }));
  }
}
/** 3D 版演到一半出错：这台换成平面版，别的机器不受影响 */
let falling = false;
async function degrade(e) {
  if (falling || !machine || machine.flat) return;
  falling = true;
  console.error(e);
  broken = false;
  trouble ||= 'gl';
  const bad = machine, m = meta, next = await flat(m);
  made[m.id] = next;
  if (machine === bad) {
    machine = next;
    fit();
    const show = playing ?? last;
    if (show) machine.show(showable(show), show.spec);
    bad.skip();
    explain();
  }
  falling = false;
}
function explain() {
  stage.classList.toggle('is-flat', !!machine.flat);
  const text = !machine.flat ? '' : trouble === 'load' ? '3D 部分没加载成功，现在演的是简化版。' : '浏览器没有开启 3D 加速，现在演的是简化版。想看 3D 版，请在浏览器设置里打开“使用硬件加速”，再重启浏览器。';
  $('notice').hidden = !text || store.get('told') === trouble;
  $('notice').firstElementChild.textContent = text;
  $('reload').hidden = trouble !== 'load';
}
let changing = null;
async function choose(id, from) {
  const m = MACHINES.find((x) => x.id === id) ?? MACHINES[0];
  if (m === meta || changing) return;
  changing = m;
  if (busy) { hurry = true; machine.skip(); await busy; }
  const wipe = $('wipe'), first = !meta;
  if (!first && !calm.matches) {
    // 新机器的底色从被点的按钮处铺开
    const r = (from ?? document.querySelector(`.tab[data-id="${m.id}"] i`)).getBoundingClientRect();
    const at = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    wipe.style.background = getComputedStyle(document.querySelector(`.tab[data-id="${m.id}"]`)).getPropertyValue('--ground');
    wipe.style.visibility = 'visible';
    wipe.style.opacity = 1;
    const go = wipe.animate([{ clipPath: `circle(0 at ${at})` }, { clipPath: `circle(150vmax at ${at})` }], { duration: 620, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' });
    setTimeout(() => paint(m), 260);
    await go.finished.catch(() => {});
  } else paint(m);
  const next = await make(m);
  meta = m;
  machine = next;
  explain();
  try {
    fit();
    if (last) machine.show(showable(last), last.spec);
  } catch (e) { await degrade(e); }
  dirty = true;
  store.set('machine', m.id);
  if (location.hash.slice(1) !== m.id) history.replaceState(null, '', '#' + m.id);
  changing = null;
  if (!first) {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await wipe.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm.matches ? 1 : 380 }).finished.catch(() => {});
    wipe.getAnimations().forEach((a) => a.cancel());
    wipe.style.visibility = 'hidden';
  }
}
function paint(m) {
  root.dataset.machine = m.id;
  if (meta) $('go').textContent = m.verb;
  for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-current', t.dataset.id === m.id);
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--ground').trim();
}
/** 能一起演的（骰子）给全部，其余给最后一个 */
const showable = ({ values, spec: s }) => (machine.batch?.(values.length, s) ? values : values.slice(-1));

// —— 抽 ——
function go() {
  if (!machine) { eager = true; return; }
  if (changing) return;
  if (busy) {
    if (opening) again = true;
    else if (performance.now() - began < 700) return;   // 双击的第二下不算“跳过”
    hurry = true;
    machine.skip();
    return;
  }
  start();
}
function start(first = false) {
  for (const p of document.querySelectorAll('[popover]:popover-open')) p.hidePopover();
  slow = 1 / 60;
  began = performance.now();
  opening = first;
  again = false;
  busy = perform().finally(() => {
    busy = playing = null;
    opening = false;
    $('go').textContent = meta.verb;
    if (again) { again = false; setTimeout(go); }
    if (slow > 1 / 32 && quality > 0.3) { quality *= 0.6; fit(); }
  });
}
let playing = null;
async function perform() {
  const values = draw(spec), s = { ...spec }, m = machine, id = meta.id;
  playing = { values, spec: s };
  // 系统要求减弱动态时，不自动演开场；自己按下去的照样演，不想看可以在设置里关掉
  hurry = !motion || (opening && calm.matches);
  $('go').textContent = opening || hurry ? meta.verb : '跳过';
  $('result').replaceChildren();
  if (values.length === 1 || m.batch?.(values.length, s)) {
    m.rate = 1;
    if (hurry) m.show(values, s); else await m.draw(values, s);
    tell(values);
  } else {
    // 一个接一个，后面的演得快一些
    for (const [i, v] of values.entries()) {
      m.rate = i ? 1.7 : 1.15;
      if (hurry) { if (i === values.length - 1) m.show([v], s); } else await m.draw([v], s);
      tell([v]);
    }
  }
  dirty = true;
  if (again) return;   // 开场被打断，那个数不算
  last = { values, spec: s };
  log = [{ t: Date.now(), m: id, r: [s.min, s.max], v: values }, ...log].slice(0, 100);
  store.set('log', log);
  listLog();
}
function tell(values) {
  for (const v of values) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = v;
    b.title = '复制';
    $('result').append(b);
  }
}
const copy = (text) => navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
$('result').addEventListener('click', async (e) => {
  if (!e.target.closest('button') || !(await copy([...$('result').children].map((b) => b.textContent).join(' ')))) return;
  $('result').classList.add('told');
  setTimeout(() => $('result').classList.remove('told'), 1200);
});
$('go').addEventListener('click', () => { sound.unlock(); go(); });

// —— 舞台：点一下就抽，左右滑换机器 ——
let press = null;
stage.addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY }; });
stage.addEventListener('pointermove', (e) => machine?.pointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1, e.clientX, e.clientY));
stage.addEventListener('pointercancel', () => { press = null; });
stage.addEventListener('pointerup', (e) => {
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  press = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  else if (Math.hypot(dx, dy) < 12) { sound.unlock(); go(); }
});
const step = (k) => { const i = MACHINES.indexOf(meta); choose(MACHINES[(i + k + MACHINES.length) % MACHINES.length].id); };
addEventListener('keydown', (e) => {
  if (e.target.closest('input, [popover]') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if ((e.key === ' ' || e.key === 'Enter') && !e.target.closest('button, a')) { e.preventDefault(); sound.unlock(); go(); }
});

// —— 底部的机器列表 ——
$('tabs').innerHTML = MACHINES.map((m) => `<button type="button" class="tab" data-id="${m.id}"><i><svg viewBox="0 0 24 24" aria-hidden="true">${m.icon}</svg></i><span>${m.name}</span></button>`).join('');
$('tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) choose(t.dataset.id, t.querySelector('i')); });
addEventListener('hashchange', () => { const id = location.hash.slice(1); if (MACHINES.some((m) => m.id === id)) choose(id); });

// —— 设置 ——
$('presets').innerHTML = PRESETS.map(([a, b]) => `<button type="button" data-min="${a}" data-max="${b}">${a}–${b}</button>`).join('');
function setSpec(change, keepFields) {
  wish = { ...wish, ...change };
  spec = normalize(wish);
  store.set('spec', spec);
  if (!keepFields) { $('min').value = spec.min; $('max').value = spec.max; }
  $('count').textContent = spec.count;
  $('unique').checked = spec.unique;
  $('less').disabled = spec.count <= 1;
  $('more').disabled = spec.count >= (spec.unique ? Math.min(MAX_COUNT, spec.max - spec.min + 1) : MAX_COUNT);
  $('spec').innerHTML = `从<b>${spec.min}</b>到<b>${spec.max}</b>取<b>${spec.count}</b>个`;
  for (const b of $('presets').children) b.setAttribute('aria-pressed', +b.dataset.min === spec.min && +b.dataset.max === spec.max);
}
const typed = () => setSpec({ min: $('min').value, max: $('max').value }, true);
for (const id of ['min', 'max']) {
  $(id).addEventListener('input', typed);
  $(id).addEventListener('focus', (e) => e.target.select());
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { setSpec(spec); sound.unlock(); go(); } });
}
// 两个框可能正改到一半（先改大起点、还没改终点），所以关上面板时才把对调、补全后的数写回去
$('panel').addEventListener('toggle', (e) => { if (e.newState === 'closed') setSpec(spec); });
$('presets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setSpec({ min: b.dataset.min, max: b.dataset.max }); });
$('less').addEventListener('click', () => setSpec({ count: spec.count - 1 }, true));
$('more').addEventListener('click', () => setSpec({ count: spec.count + 1 }, true));
$('unique').addEventListener('change', (e) => setSpec({ unique: e.target.checked }, true));

$('motion').checked = motion;
$('motion').addEventListener('change', (e) => { motion = e.target.checked; store.set('motion', motion); });
$('reload').addEventListener('click', () => location.reload());
$('got-it').addEventListener('click', () => { store.set('told', trouble); $('notice').hidden = true; });

// —— 声音 ——
function setSound(v) {
  sound.on = v;
  store.set('sound', v);
  $('mute').setAttribute('aria-pressed', !v);
  $('mute').setAttribute('aria-label', v ? '关闭声音' : '打开声音');
}
$('mute').addEventListener('click', () => setSound(!sound.on));

// —— 历史 ——
const when = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const describe = (e) => `${MACHINES.find((m) => m.id === e.m)?.name ?? ''} · ${e.r[0]}–${e.r[1]} · ${when(e.t)}`;
function listLog() {
  const items = log.map((e) => {
    const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('small');
    b.textContent = e.v.join('  ');
    s.textContent = describe(e);
    li.append(b, s);
    return li;
  });
  if (!items.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = '还没有记录，先抽一个。'; items.push(li); }
  $('entries').replaceChildren(...items);
}
$('copy').addEventListener('click', async (e) => {
  const ok = await copy(log.map((x) => `${x.v.join(' ')}\t${describe(x)}`).join('\n'));
  e.target.textContent = ok ? '已复制' : '复制不了';
  setTimeout(() => { e.target.textContent = '复制全部'; }, 1200);
});
$('wipe-log').addEventListener('click', () => { log = []; store.set('log', log); listLog(); });

// —— 开场 ——
$('home').hidden = !/\/chance\/(index\.html)?$/.test(location.pathname);
setSpec({});
listLog();
if (store.get('sound', true) === false) setSound(false);
const wanted = [location.hash.slice(1), store.get('machine')].find((id) => MACHINES.some((m) => m.id === id)) ?? 'dice';
paint(MACHINES.find((m) => m.id === wanted));
const recent = log[0];
if (recent?.v?.length && recent.r?.length === 2) {
  last = { values: recent.v, spec: normalize({ min: recent.r[0], max: recent.r[1], count: recent.v.length }) };
  tell(recent.v);
}
requestAnimationFrame(frame);
boot().then(() => { fit(); return choose(wanted); }).then(() => {
  fit();
  $('go').textContent = meta.verb;
  $('go').removeAttribute('aria-busy');
  if (eager) go(); else if (!last) start(true);
});
