// 精选里来自 GitHub 开源项目的提示词：名单在 data/picks.json，每条的 from 写明仓库和文件。
// 这些文件原本是给 Claude Code 之类的工具用的“技能”，清理后可以直接粘贴到任何聊天窗口。

const REPOS = [
  { key: 'mattpocock', repo: 'mattpocock/skills', name: 'mattpocock/skills', license: 'MIT', stars: 358495 },
  { key: 'superpowers', repo: 'obra/superpowers', name: 'Superpowers', license: 'MIT', stars: 344456 },
  { key: 'fabric', repo: 'danielmiessler/Fabric', name: 'Fabric', license: 'MIT', stars: 45034 },
  { key: 'pmskills', repo: 'phuryn/pm-skills', name: 'pm-skills', license: 'MIT', stars: 29019 },
  { key: 'humanizer', repo: 'op7418/Humanizer-zh', name: 'Humanizer-zh', license: 'MIT', stars: 25728 },
  { key: 'yao', repo: 'yaojingang/yao-open-prompts', name: 'yao-open-prompts', license: 'CC BY 4.0', stars: 3018 },
];
export const STARS_DATE = '2026-12-27';

/**
 * 把项目文件清理成可以直接粘贴的提示词：去掉文件头、延伸阅读链接、包裹标签，
 * `$ARGUMENTS` 换成可以填的 {{input}}。各条特有的改动写在 picks.json 的 edit 里。
 */
export function cleanFile(raw, { input } = {}) {
  let s = raw.replaceAll('\r\n', '\n').replace(/^---\n[\s\S]*?\n---\n/, '');
  // yao-open-prompts：正文在“## Prompt”下面的代码块里
  s = /^## Prompt\s*\n(`{3,})\w*\n([\s\S]*?)\n\1[ \t]*$/m.exec(s)?.[2] ?? s;
  // 有的里面还包着一层：几行小标题，然后又是一个代码块
  s = /^(?:#{2,} .*\n|\n)*(`{3,})\w*\n([\s\S]*)\n\1\s*(?:---\s*)?$/.exec(s)?.[2] ?? s;
  s = s.split(/^#+ Further Reading/m)[0].replace(/^<\/?(?:what-to-do|supporting-info)>$/gm, '');
  if (input) s = s.replaceAll('$ARGUMENTS', `{{${input}}}`);
  return s.replace(/\n{3,}/g, '\n\n').trim().replace(/\n+---$/, '');
}

/** 按 [[原文, 改成]] 改动；原文找不到就报错，免得悄悄失效 */
export function applyEdits(text, edits = []) {
  return edits.reduce((s, [from, to]) => {
    if (!s.includes(from)) throw new Error(`要改的原文不见了：${from.slice(0, 60)}`);
    return s.split(from).join(to);
  }, text);
}

export const librarySources = (picks) => REPOS.map(({ key, repo, name, license, stars }) => {
  const mine = picks.filter((p) => p.from?.startsWith(`${repo}/`)).map((p) => ({ ...p, path: p.from.slice(repo.length + 1) }));
  const url = `https://github.com/${repo}`;
  return {
    key, name, license, home: url, repo: url,
    signal: `项目 GitHub 星标 ${(stars / 10000).toFixed(1)} 万（${STARS_DATE}）`,
    library: true,
    fetch: (get) => get.repo(repo, mine.map((p) => `/${p.path}`)),
    parse: (files) => mine.map((p) => {
      const raw = files.get(p.path);
      if (!raw) throw new Error(`${p.from} 不见了`);
      const parts = p.path.split('/');
      return {
        id: p.id,
        title: parts.at(-1).replace(/\.md$/, '').replace(/^(SKILL|system)$/, parts.at(-2) ?? name),
        zh: p.zh,
        text: cleanFile(raw, p),
        cat: p.cat,
        author: null,
        url: `${url}/blob/HEAD/${p.path}`,
        date: null,
        metrics: { stars },
      };
    }),
  };
});
