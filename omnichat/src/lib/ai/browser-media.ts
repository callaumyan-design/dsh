// Where the browser keeps media it generates itself (Cloudflare Workers, providers in direct mode): uploaded to the
// server's media store when it has one, else inline in the message.
import { api, authFetch } from '../api';
import { bytesToBase64, sniffMime } from './media';
import { setMediaStore, type MediaStore } from './transport';
import type { GeneratedMedia } from '../types';

let serverStore: boolean | null = null;

const toDataUrl = (data: Uint8Array, mime: string) => `data:${mime};base64,${bytesToBase64(data)}`;

async function blobToDataUrl(blob: Blob): Promise<string> {
  const data = new Uint8Array(await blob.arrayBuffer());
  return toDataUrl(data, sniffMime(data) ?? (blob.type || 'application/octet-stream'));
}

/** A file from this server's media store, as a Blob (the request needs the session token, so <img src> can't load it). */
export async function fetchStoredMedia(url: string, signal?: AbortSignal): Promise<Blob> {
  const res = await authFetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.blob();
}

// ---------- Signed links ----------

const SIG_KEY = 'catgpt.mediaLinks';
const DAY = 86_400_000;
type Signed = Record<string, { link: string; expires: number }>;

const signedLinks: Signed = (() => {
  try {
    const all = JSON.parse(localStorage.getItem(SIG_KEY) || '{}') as Signed;
    // Drop links that expire within a day, so a page never starts loading one that dies midway.
    for (const [k, v] of Object.entries(all)) if (!v || v.expires - DAY < Date.now()) delete all[k];
    return all;
  } catch {
    return {};
  }
})();
let signing = true;
let queue: { url: string; resolve(link: string | null): void }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function persist() {
  try {
    const entries = Object.entries(signedLinks).slice(-2000);
    localStorage.setItem(SIG_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage full or unavailable */
  }
}

async function flushSigning() {
  timer = null;
  const batch = queue;
  queue = [];
  try {
    const r = await api<{ signed: Record<string, string>; expires: number }>('/api/media/sign', { body: { urls: [...new Set(batch.map((x) => x.url))] } });
    for (const [url, link] of Object.entries(r.signed)) signedLinks[url] = { link, expires: r.expires };
    persist();
    for (const x of batch) x.resolve(signedLinks[x.url]?.link ?? null);
  } catch (err) {
    // An older server (or Workers) can't sign: fall back to loading files with the session token.
    if ((err as { status?: number }).status === 404 || (err as { status?: number }).status === 501) signing = false;
    for (const x of batch) x.resolve(null);
  }
}

/**
 * A link to a stored file that works without the session token, so <img> and <video> can load it directly
 * (cached, and streamed with byte ranges). Null when the server can't sign links.
 */
export function signedMediaLink(url: string): Promise<string | null> {
  const hit = signedLinks[url];
  if (hit && hit.expires - DAY > Date.now()) return Promise.resolve(hit.link);
  if (!signing) return Promise.resolve(null);
  return new Promise((resolve) => {
    queue.push({ url, resolve });
    // Galleries ask for several at once: one request for all of them.
    timer ??= setTimeout(() => void flushSigning(), 20);
  });
}

/** Forgets a signed link that failed to load (it is signed afresh next time). */
export function forgetMediaLink(url: string) {
  if (signedLinks[url]) {
    delete signedLinks[url];
    persist();
  }
}

export const browserMediaStore: MediaStore = {
  async save(data, mime, signal) {
    if (serverStore !== false) {
      try {
        const res = await authFetch('/api/media', { method: 'POST', headers: { 'content-type': mime }, body: data as BodyInit, signal });
        if (res.ok) {
          serverStore = true;
          const j = (await res.json()) as { url: string };
          return { url: j.url };
        }
        // No media store on this deployment (Workers): keep files inline from now on.
        if (res.status === 404 || res.status === 501) serverStore = false;
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
      }
    }
    return { dataUrl: toDataUrl(data, mime) };
  },
  async download(url, signal) {
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) return null;
      const data = new Uint8Array(await res.arrayBuffer());
      return { data, mime: res.headers.get('content-type')?.split(';')[0] || 'application/octet-stream' };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return null; // usually CORS: the link is kept instead
    }
  },
  async load(m: GeneratedMedia, signal) {
    if (m.dataUrl) return m.dataUrl;
    if (!m.url) return null;
    try {
      const blob = m.url.startsWith('/api/media/') ? await fetchStoredMedia(m.url, signal) : await (await fetch(m.url, { signal })).blob();
      return await blobToDataUrl(blob);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return null;
    }
  },
};

setMediaStore(browserMediaStore);
