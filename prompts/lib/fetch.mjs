// 取原始数据：GitHub 仓库用“只下载指定文件”的浅克隆，网站直接下载。
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export function makeGetter({ timeout = 120000 } = {}) {
  let queue = Promise.resolve(); // 克隆一个一个来，不给 GitHub 添堵

  async function clone(name, patterns) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'prompts-'));
    try {
      const env = { ...process.env, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0' };
      await run('git', ['clone', '-q', '--depth=1', '--filter=blob:none', '--no-checkout', `https://github.com/${name}`, 'repo'], { cwd: dir, env, timeout });
      const cwd = path.join(dir, 'repo');
      await run('git', ['sparse-checkout', 'set', '--no-cone', ...patterns], { cwd, env, timeout });
      await run('git', ['checkout', '-q'], { cwd, env, timeout });
      const files = new Map();
      for (const f of await readdir(cwd, { recursive: true, withFileTypes: true })) {
        const full = path.join(f.parentPath, f.name);
        const rel = path.relative(cwd, full).split(path.sep).join('/');
        if (f.isFile() && !rel.startsWith('.git/')) files.set(rel, await readFile(full, 'utf8'));
      }
      if (!files.size) throw new Error(`${name} 里没有找到 ${patterns.join(', ')}`);
      return files;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  return {
    repo(name, patterns) {
      const job = queue.then(() => clone(name, patterns));
      queue = job.catch(() => {});
      return job;
    },
    async text(url) {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'prompt-radar' } });
      if (!res.ok) throw new Error(`${url} 返回 ${res.status}`);
      return res.text();
    },
  };
}
