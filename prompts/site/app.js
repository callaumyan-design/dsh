import { IN_CHINESE, VIEWS, evidence, fillVars, findVars, matches, needsChinese, parseBackup, safeUrl, withUnit } from './lib.js';

const $ = (id) => document.getElementById(id);
const PAGE = 40;
const CATS = ['写作', '编程', '学习', '工作', '生活', '图片', '视频', '技能'];
const HINTS = {
  picks: '每条都通读过原文，写明为什么值得用。由 AI 挑选，是主观判断，没有逐条实测。',
  tested: '有人拿原提示词换模型重新生成过，判定能复现、得分不低于 70（goodcase.ai 的复测，多数只跑过一次）。目前只有视频和图片类有这种数据。除了写明理由的，其余是自动挑的，没有逐条读过。',
  recent: '近 90 天在 X 上互动最多的，目前都是视频。自动挑选，没有逐条读过。热门不等于好用。',
  saved: '收藏的和自己添加的，只保存在这个浏览器里，换设备前先复制备份。',
};
const VERDICTS = { reproduced: '能复现', degraded: '效果变差', failed: '失败' };

/** 建元素：文字一律用 textContent，来源里的内容不会被当成网页代码 */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.includes('-') ? node.setAttribute(k, v) : (node[k] = v);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), message.length > 12 ? 4000 : 1800);
}
async function copy(text, done = '已复制') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = el('textarea', { value: text });
    ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    if (!ok) return toast('复制失败，请手动选中文字复制');
  }
  toast(done);
}

// ---------- 收藏（连正文一起存，这样来源里撤下的也还在） ----------
const KEY = 'prompts:saved';
let saved = new Map();
function loadSaved() {
  try {
    saved = new Map(parseBackup(JSON.stringify({ saved: JSON.parse(localStorage.getItem(KEY) ?? '[]') })).map((e) => [e.id, e]));
  } catch { /* 读不了就当没有 */ }
}
function storeSaved() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...saved.values()]));
    return true;
  } catch {
    toast('浏览器不让保存，关掉页面后会丢失');
    return false;
  }
}

// ---------- 数据 ----------
let entries = [];
let now = Date.now();
const texts = new Map();
let textsReady;
const state = { view: 'picks', cat: '', q: '', shown: PAGE };

async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}
async function fullText(e) {
  if (e.text) return e;
  await textsReady;
  const t = texts.get(e.id);
  if (!t) throw new Error('没有正文');
  return { ...e, ...t };
}
function pool() {
  if (state.view === 'saved') return [...saved.values()].reverse();
  const { has, sort } = VIEWS[state.view];
  const list = entries.filter((e) => has(e, now));
  return sort ? list.sort(sort) : list;
}

// ---------- 列表 ----------
function tagsOf(e) {
  return [
    ...evidence(e).map((x) => el('span', { className: `tag tag-${x.kind}` }, x.label)),
    el('span', {}, e.cat),
    e.mine ? el('span', {}, '自己添加') : null,
    e.author ? el('span', {}, e.author) : null,
    e.date ? el('span', {}, e.date) : null,
  ].filter(Boolean);
}
function row(e) {
  const star = el('button', { type: 'button', className: 'star', 'aria-pressed': String(saved.has(e.id)), 'aria-label': `收藏：${e.zh ?? e.title}` }, saved.has(e.id) ? '★' : '☆');
  star.onclick = () => toggleSave(e);
  const copyBtn = el('button', { type: 'button', 'aria-label': `复制：${e.zh ?? e.title}` }, '复制');
  copyBtn.onclick = async () => {
    try {
      const full = await fullText(e);
      // 有要填的地方就先打开，免得复制出去一堆占位符
      if (findVars(full.text, e.fill).length) return openDetail(e);
      await copy((needsChinese(e, full.text) ? IN_CHINESE : '') + full.text, e.use ? `已复制。${e.use}` : '已复制');
    } catch { toast('正文没有加载出来，请刷新重试'); }
  };
  const title = el('button', { type: 'button', className: 'open' }, e.zh ?? e.title);
  title.onclick = () => openDetail(e);
  return el('li', {}, el('div', {}, title, el('p', { className: e.why ? 'preview reason' : 'preview' }, e.why ?? e.preview), el('div', { className: 'tags' }, ...tagsOf(e))), el('div', { className: 'actions' }, copyBtn, star));
}
function render() {
  const inView = pool().filter((e) => matches(e, state.q, e.text ?? texts.get(e.id)?.text));
  const list = inView.filter((e) => !state.cat || e.cat === state.cat);
  for (const b of $('views').children) b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
  $('cats').replaceChildren(...['', ...CATS].filter((c) => !c || c === state.cat || inView.some((e) => e.cat === c)).map((c) => {
    const n = c ? inView.filter((e) => e.cat === c).length : inView.length;
    const b = el('button', { type: 'button', 'aria-pressed': String(state.cat === c) }, `${c || '全部分类'} ${n}`);
    b.onclick = () => { state.cat = c; state.shown = PAGE; render(); };
    return b;
  }));
  $('hint').textContent = HINTS[state.view];
  $('mine-tools').hidden = state.view !== 'saved';
  $('count').textContent = list.length ? `${list.length} 条` : state.view === 'saved' && !saved.size ? '还没有收藏。点 ☆ 收藏，或者把在别处看到的提示词添加进来。' : '没有符合条件的，换个词或分类试试。';
  $('list').replaceChildren(...list.slice(0, state.shown).map(row));
  $('more').hidden = list.length <= state.shown;
}
async function toggleSave(e) {
  if (saved.has(e.id)) {
    const old = saved.get(e.id);
    // 自己写的删了就没了，先问一句
    if (old.mine && !(await confirmDelete())) return;
    saved.delete(e.id);
    if (storeSaved()) toast(old.mine ? '已删除' : '已取消收藏');
    if (old.mine) $('detail').close();
  } else {
    try { saved.set(e.id, await fullText(e)); } catch { return toast('正文没有加载出来，请刷新重试'); }
    if (storeSaved()) toast('已收藏');
  }
  render();
  if ($('detail').open) showSave();
}
let armed = 0;
/** 不用系统弹窗：3 秒内再点一次才算确认 */
async function confirmDelete() {
  if (Date.now() - armed < 3000) { armed = 0; return true; }
  armed = Date.now();
  toast('这是你自己添加的，再点一次删除');
  return false;
}

// ---------- 详情 ----------
let current;
let vars = [];
let lang = 'text';
const values = () => Object.fromEntries([...$('d-fields').querySelectorAll('input')].map((i) => [i.dataset.name, i.value]));
const filled = () => (!$('d-zh-row').hidden && $('d-zh').checked ? IN_CHINESE : '') + fillVars(current[lang], vars, values());
function showSave() {
  const has = saved.has(current.id);
  $('d-save').textContent = current.mine ? '删除' : has ? '★ 已收藏' : '☆ 收藏';
}
function showText() {
  vars = findVars(current[lang], current.fill);
  $('d-zh-row').hidden = !needsChinese(current, current[lang]);
  const keep = values();
  $('d-fields').replaceChildren(...vars.map((v) => {
    const input = el('input', { placeholder: v.def, value: keep[v.name] ?? '', autocomplete: 'off' });
    input.dataset.name = v.name;
    input.oninput = () => { $('d-text').textContent = filled(); };
    return el('label', {}, v.label, input);
  }));
  $('d-vars').hidden = !vars.length;
  for (const b of $('d-lang').children) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  $('d-text').textContent = filled();
}
async function openDetail(e) {
  try { current = await fullText(e); } catch { return toast('正文没有加载出来，请刷新重试'); }
  lang = 'text';
  $('d-title').textContent = e.zh ?? e.title;
  $('d-sub').textContent = e.zh && e.zh !== e.title ? e.title : '';
  $('d-why').hidden = !e.why;
  $('d-why').replaceChildren(...[['为什么值得用', e.why], ['怎么用', e.use]].filter(([, t]) => t).map(([k, t]) => el('p', {}, el('b', {}, k), t)));
  $('d-tags').replaceChildren(...tagsOf(e), ...(e.metrics?.views ? [el('span', {}, withUnit(e.metrics.views, '浏览'))] : []));
  $('d-retests').replaceChildren(...(e.retests ?? []).map((t) => el('li', {}, `换 ${t.model} 重跑：${VERDICTS[t.verdict] ?? t.verdict}，${t.score} 分`)));
  const img = $('d-image');
  img.hidden = true;
  img.onload = () => { img.hidden = false; };
  img.alt = `${e.zh ?? e.title} 的效果图`;
  if (e.image) { img.loading = 'eager'; img.src = e.image; } else img.removeAttribute('src');
  $('d-lang').hidden = !current.textZh;
  $('d-fields').replaceChildren();
  showText();
  showSave();
  $('d-edit').hidden = !e.mine;
  const url = safeUrl(e.url);
  $('d-link').hidden = !url;
  if (url) { $('d-link').href = url; $('d-link').textContent = /\/\/(x|twitter)\.com\//.test(url) ? '看原帖' : '看出处'; }
  if (!$('detail').open) $('detail').showModal();
  document.querySelector('#detail .dialog-body').scrollTop = 0;
  if (!e.mine) history.replaceState(null, '', `#${e.id}`);
}

// ---------- 自己添加 ----------
let editing = null;
function openEditor(e = null) {
  editing = e;
  $('e-title').textContent = e ? '修改提示词' : '添加提示词';
  $('e-name').value = e?.title ?? '';
  $('e-text').value = e?.text ?? '';
  $('e-cat').value = e?.cat ?? '写作';
  $('e-url').value = e?.url ?? '';
  $('editor').showModal();
}
$('e-form').onsubmit = (ev) => {
  ev.preventDefault();
  const text = $('e-text').value.trim();
  const title = $('e-name').value.trim();
  if (!text || !title) return toast('标题和提示词都要填');
  const d = new Date();
  const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const entry = {
    id: editing?.id ?? `my-${Date.now().toString(36)}`, title, zh: null, text, preview: text.replace(/\s+/g, ' ').slice(0, 140),
    cat: $('e-cat').value, url: safeUrl($('e-url').value), date: editing?.date ?? today, mine: true, metrics: {},
  };
  saved.set(entry.id, entry);
  const ok = storeSaved();
  $('editor').close();
  $('detail').close();
  Object.assign(state, { view: 'saved', cat: '', q: '', shown: PAGE });
  $('q').value = '';
  render();
  if (ok) toast('已保存');
};
$('i-form').onsubmit = (ev) => {
  ev.preventDefault();
  try {
    const list = parseBackup($('i-text').value);
    for (const e of list) saved.set(e.id, e);
    const ok = storeSaved();
    $('importer').close();
    render();
    if (ok) toast(`导入了 ${list.length} 条`);
  } catch {
    $('i-error').textContent = '内容不对，请完整粘贴“复制备份”得到的内容。';
  }
};

// ---------- 事件 ----------
$('q').oninput = () => { state.q = $('q').value; state.shown = PAGE; render(); };
$('views').onclick = (ev) => {
  const { view } = ev.target.dataset;
  if (view) { Object.assign(state, { view, cat: '', shown: PAGE }); render(); }
};
$('more').onclick = () => { state.shown += PAGE; render(); };
$('add').onclick = () => openEditor();
$('export').onclick = () => (saved.size ? copy(JSON.stringify({ saved: [...saved.values()] }), `已复制 ${saved.size} 条，贴到备忘录里保存`) : toast('还没有收藏'));
$('import').onclick = () => { $('i-text').value = ''; $('i-error').textContent = ''; $('importer').showModal(); };
$('d-lang').onclick = (ev) => { if (ev.target.dataset.lang) { lang = ev.target.dataset.lang; showText(); } };
$('d-copy').onclick = () => copy(filled());
$('d-zh').onchange = () => { $('d-text').textContent = filled(); };
$('d-save').onclick = () => toggleSave(current);
$('d-edit').onclick = () => openEditor(current);
$('detail').onclose = () => { if (location.hash) history.replaceState(null, '', location.pathname + location.search); };
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (ev) => {
    // 详情点空白处关闭；带输入框的不关，免得误点丢内容
    if (ev.target.closest('[data-close]') || (ev.target === d && d.id === 'detail')) d.close();
  });
}
const openHash = () => {
  const id = decodeURIComponent(location.hash.slice(1));
  const e = entries.find((x) => x.id === id) ?? saved.get(id);
  if (e) openDetail(e);
};
addEventListener('hashchange', openHash);

// ---------- 开始 ----------
$('e-cat').replaceChildren(...CATS.map((c) => el('option', {}, c)));
loadSaved();
try {
  // 先出列表，正文随后在后台加载
  const [index, meta] = await Promise.all([getJson('data/index.json'), getJson('data/meta.json')]);
  entries = index;
  now = Date.parse(meta.updated);
  $('summary').textContent = `${entries.filter((e) => e.why).length} 条精选，逐条读过再收。更新于 ${meta.updated}`;
  $('sources').replaceChildren(...meta.sources.filter((s) => s.count).map((s) => el('li', {},
    el('a', { href: s.home, target: '_blank', rel: 'noopener' }, s.name),
    `：${s.count} 条，${s.signal}。`,
    ...(s.repo === s.home ? [`许可证 ${s.license}`] : [el('a', { href: s.repo, target: '_blank', rel: 'noopener' }, '开源数据'), `（${s.license}）`]),
    !s.library && s.updated !== meta.updated ? `，这次没取到，用的是 ${s.updated} 的数据` : '')));
  render();
  textsReady = getJson('data/text.json').then((list) => {
    for (const t of list) texts.set(t.id, t);
    if (state.q) render();
  });
  textsReady.catch(() => toast('正文没有加载出来，请刷新重试'));
  openHash();
} catch {
  $('summary').textContent = '数据没有加载出来，请刷新重试。';
  render();
}
