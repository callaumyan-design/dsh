(() => {
  'use strict';

  const API_ENDPOINT = '/api/translate';
  const STORAGE_ACCESS_CODE_KEY = 'fanyi_access_code';
  const DEBOUNCE_MS = 600;
  const REQUEST_TIMEOUT_MS = 15000;
  const OCR_MAX_IMAGE_EDGE = 2000;
  const TESSERACT_VERSION = '5.1.1';
  const TESSERACT_WORKER_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`;
  const TESSERACT_CORE_DIR = `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESSERACT_VERSION}`;

  // DOM 引用
  const sourceInput = document.getElementById('source-input');
  const clearBtn = document.getElementById('clear-btn');
  const cameraInput = document.getElementById('camera-input');
  const cameraBtn = document.getElementById('camera-btn');
  const ocrStatus = document.getElementById('ocr-status');
  const ocrStatusText = document.getElementById('ocr-status-text');
  const ocrProgressFill = document.getElementById('ocr-progress-fill');
  const outputScroll = document.getElementById('output-scroll');
  const translationOutput = document.getElementById('translation-output');
  const outputError = document.getElementById('output-error');
  const errorMessage = document.getElementById('error-message');
  const retryBtn = document.getElementById('retry-btn');
  const toastEl = document.getElementById('toast');
  const authOverlay = document.getElementById('auth-overlay');
  const authForm = document.getElementById('auth-form');
  const accessCodeInput = document.getElementById('access-code-input');
  const authError = document.getElementById('auth-error');
  const authSubmitBtn = document.getElementById('auth-submit-btn');

  // 运行状态
  let debounceTimer = null;
  let activeAbortController = null;
  let activeRequestId = 0;
  let isComposing = false;
  let currentTranslation = '';
  let lastCompletedSource = '';
  let hasOutputError = false;
  let pendingRetryAfterAuth = false;
  let toastTimer = null;

  // OCR 状态
  let ocrWorker = null;
  let ocrWorkerPromise = null;
  let ocrBusy = false;

  // =========================================================================
  // 1. 布局断点同步（读取 CSS 变量 --layout-breakpoint，不触发重新请求或失焦）
  // =========================================================================
  function initLayoutBreakpoint() {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue('--layout-breakpoint')
      .trim();
    const breakpoint = raw || '560px';
    const mql = window.matchMedia(`(min-width: ${breakpoint})`);

    const applyLayout = (matches) => {
      document.documentElement.dataset.layout = matches ? 'split' : 'stack';
    };

    applyLayout(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', (e) => applyLayout(e.matches));
    } else if (typeof mql.addListener === 'function') {
      mql.addListener((e) => applyLayout(e.matches));
    }
  }

  // =========================================================================
  // 2. visualViewport 键盘与折叠切换适配（保证输入区与译文区始终可见）
  // =========================================================================
  function initVisualViewport() {
    let rafId = 0;

    const syncViewport = () => {
      rafId = 0;
      const vv = window.visualViewport;
      if (vv) {
        const height = Math.max(0, Math.round(vv.height));
        const offsetTop = Math.max(0, Math.round(vv.offsetTop));
        const offsetLeft = Math.max(0, Math.round(vv.offsetLeft));

        // 仅在软键盘弹出或发生视口偏移时由 JS 锁定 visualViewport 尺寸；
        // 平时交回 CSS 100%，避免折叠/展开瞬间残留旧屏幕像素高度导致分界线偏移
        const keyboardOpen = window.innerHeight - vv.height > 100;
        document.documentElement.classList.toggle('keyboard-open', keyboardOpen);

        if (keyboardOpen || offsetTop > 0 || offsetLeft > 0) {
          document.documentElement.style.setProperty('--vvh', `${height}px`);
          document.documentElement.style.setProperty('--vv-top', `${offsetTop}px`);
          document.documentElement.style.setProperty('--vv-left', `${offsetLeft}px`);
        } else {
          document.documentElement.style.removeProperty('--vvh');
          document.documentElement.style.removeProperty('--vv-top');
          document.documentElement.style.removeProperty('--vv-left');
        }
      } else {
        document.documentElement.classList.remove('keyboard-open');
        document.documentElement.style.removeProperty('--vvh');
        document.documentElement.style.removeProperty('--vv-top');
        document.documentElement.style.removeProperty('--vv-left');
      }

      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const scheduleSync = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(syncViewport);
      }
    };

    syncViewport();

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scheduleSync);
      window.visualViewport.addEventListener('scroll', scheduleSync);
    }
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('orientationchange', () => {
      scheduleSync();
      window.setTimeout(scheduleSync, 150);
    });
    window.addEventListener('focusin', () => {
      scheduleSync();
      window.setTimeout(scheduleSync, 180);
    });
    window.addEventListener('focusout', () => {
      window.setTimeout(scheduleSync, 120);
    });
  }

  // =========================================================================
  // 3. 通用 UI 辅助函数
  // =========================================================================
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 1500);
  }

  function updateClearButton() {
    clearBtn.disabled = sourceInput.value.length === 0;
  }

  function setTranslationText(text, { loading = false } = {}) {
    currentTranslation = text;
    hasOutputError = false;
    outputError.hidden = true;
    translationOutput.hidden = false;
    translationOutput.textContent = text;
    translationOutput.dataset.hasText = text.length > 0 ? 'true' : 'false';
    translationOutput.dataset.loading = loading ? 'true' : 'false';
  }

  function showOutputError(message) {
    currentTranslation = '';
    hasOutputError = true;
    translationOutput.textContent = '';
    translationOutput.dataset.hasText = 'false';
    translationOutput.dataset.loading = 'false';
    translationOutput.hidden = true;
    errorMessage.textContent = message;
    outputError.hidden = false;
  }

  function clearOutput() {
    currentTranslation = '';
    lastCompletedSource = '';
    hasOutputError = false;
    outputError.hidden = true;
    translationOutput.hidden = false;
    translationOutput.textContent = '';
    translationOutput.dataset.hasText = 'false';
    translationOutput.dataset.loading = 'false';
  }

  /**
   * 与服务端保持一致的语种判断：汉字占非空白字符一半及以上时译为英文，否则译为中文。
   */
  function detectTargetLangCode(text) {
    const nonWhitespace = text.replace(/\s+/g, '');
    const totalChars = Array.from(nonWhitespace).length;
    if (totalChars === 0) return 'zh-CN';
    const hanMatches = nonWhitespace.match(/\p{Script=Han}/gu);
    const hanCount = hanMatches ? hanMatches.length : 0;
    return hanCount > 0 && hanCount * 2 >= totalChars ? 'en' : 'zh-CN';
  }

  // =========================================================================
  // 4. 访问口令管理（localStorage + 后端 401 重新要求输入）
  // =========================================================================
  function getAccessCode() {
    try {
      return (window.localStorage.getItem(STORAGE_ACCESS_CODE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function setAccessCode(code) {
    try {
      window.localStorage.setItem(STORAGE_ACCESS_CODE_KEY, code);
    } catch {
      // 忽略无痕模式或存储受限异常
    }
  }

  function clearAccessCode() {
    try {
      window.localStorage.removeItem(STORAGE_ACCESS_CODE_KEY);
    } catch {
      // 忽略异常
    }
  }

  function openAuthOverlay(message = '') {
    authOverlay.hidden = false;
    if (message) {
      authError.textContent = message;
      authError.hidden = false;
    } else {
      authError.textContent = '';
      authError.hidden = true;
    }
    accessCodeInput.value = '';
    window.setTimeout(() => accessCodeInput.focus(), 50);
  }

  function closeAuthOverlay() {
    authOverlay.hidden = true;
    authError.textContent = '';
    authError.hidden = true;
  }

  async function verifyAccessCodeOnServer(code) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(API_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Access-Code': code,
        },
        body: JSON.stringify({ verifyOnly: true }),
        signal: controller.signal,
        cache: 'no-store',
      });
      return response;
    } finally {
      window.clearTimeout(timer);
    }
  }

  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = accessCodeInput.value.trim();
    if (!code) {
      authError.textContent = '请输入口令';
      authError.hidden = false;
      accessCodeInput.focus();
      return;
    }

    authSubmitBtn.disabled = true;
    authError.hidden = true;

    try {
      const response = await verifyAccessCodeOnServer(code);
      if (response.status === 204 || response.ok) {
        setAccessCode(code);
        closeAuthOverlay();
        if (pendingRetryAfterAuth && sourceInput.value.trim()) {
          pendingRetryAfterAuth = false;
          translateNow({ force: true });
        } else {
          pendingRetryAfterAuth = false;
          sourceInput.focus();
        }
        return;
      }

      if (response.status === 401) {
        authError.textContent = '口令错误，请重新输入';
        authError.hidden = false;
        accessCodeInput.select();
        return;
      }

      let serverMsg = '服务异常，请稍后重试';
      try {
        const data = await response.json();
        if (data?.message) serverMsg = data.message;
      } catch {
        // 使用默认文案
      }
      authError.textContent = serverMsg;
      authError.hidden = false;
    } catch {
      authError.textContent = '无法连接服务，请检查网络';
      authError.hidden = false;
    } finally {
      authSubmitBtn.disabled = false;
    }
  });

  // =========================================================================
  // 5. 流式翻译请求（0.6 秒防抖、回车立即翻译、15 秒超时与重试）
  // =========================================================================
  function cancelActiveTranslation() {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    activeRequestId += 1;
  }

  function scheduleTranslate() {
    window.clearTimeout(debounceTimer);
    const text = sourceInput.value;

    if (!text.trim()) {
      cancelActiveTranslation();
      clearOutput();
      return;
    }

    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      translateNow({ force: false });
    }, DEBOUNCE_MS);
  }

  async function translateNow({ force = false } = {}) {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;

    const text = sourceInput.value;
    if (!text.trim()) {
      cancelActiveTranslation();
      clearOutput();
      return;
    }

    if (!force && text === lastCompletedSource && !hasOutputError) {
      return;
    }

    const accessCode = getAccessCode();
    if (!accessCode) {
      pendingRetryAfterAuth = true;
      openAuthOverlay();
      return;
    }

    if (activeAbortController) {
      activeAbortController.abort();
    }

    const requestId = ++activeRequestId;
    const controller = new AbortController();
    activeAbortController = controller;

    let timedOut = false;
    let watchdogId = null;
    const resetWatchdog = () => {
      window.clearTimeout(watchdogId);
      watchdogId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    };

    translationOutput.lang = detectTargetLangCode(text);
    setTranslationText('', { loading: true });
    resetWatchdog();

    try {
      const response = await fetch(API_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Access-Code': accessCode,
        },
        body: JSON.stringify({ text }),
        signal: controller.signal,
        cache: 'no-store',
      });

      if (requestId !== activeRequestId) return;

      if (response.status === 401) {
        clearAccessCode();
        clearOutput();
        pendingRetryAfterAuth = true;
        openAuthOverlay('口令已失效，请重新输入');
        return;
      }

      if (!response.ok || !response.body) {
        let message = '翻译失败，请重试';
        try {
          const errData = await response.json();
          if (errData?.message) message = errData.message;
        } catch {
          // 忽略 JSON 解析失败
        }
        showOutputError(message);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let assembled = '';
      let streamDone = false;

      while (!streamDone) {
        const { value, done } = await reader.read();
        if (requestId !== activeRequestId) {
          reader.cancel().catch(() => {});
          return;
        }
        if (done) break;

        resetWatchdog();
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || !line.startsWith('data:')) continue;

          const payload = line.slice(5).trim();
          if (!payload) continue;
          if (payload === '[DONE]') {
            streamDone = true;
            break;
          }

          let parsed;
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }

          const delta = parsed?.choices?.[0]?.delta;
          if (typeof delta?.content === 'string' && delta.content.length > 0) {
            assembled += delta.content;
            setTranslationText(assembled, { loading: false });
          }
        }
      }

      // 冲刷可能残留的最后一行 UTF-8 与 SSE 数据
      const tail = (buffer + decoder.decode()).trim();
      if (tail.startsWith('data:')) {
        const payload = tail.slice(5).trim();
        if (payload && payload !== '[DONE]') {
          try {
            const parsed = JSON.parse(payload);
            const content = parsed?.choices?.[0]?.delta?.content;
            if (typeof content === 'string' && content.length > 0) {
              assembled += content;
            }
          } catch {
            // 忽略尾部不完整片段
          }
        }
      }

      if (requestId !== activeRequestId) return;

      if (!assembled) {
        showOutputError('未收到译文，请重试');
        return;
      }

      setTranslationText(assembled, { loading: false });
      lastCompletedSource = text;
    } catch (err) {
      if (requestId !== activeRequestId) return;
      if (timedOut) {
        showOutputError('响应超时，请重试');
      } else if (err && err.name === 'AbortError') {
        // 被新的输入或清空主动取消，不提示错误
      } else {
        showOutputError('网络异常，请重试');
      }
    } finally {
      window.clearTimeout(watchdogId);
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  // =========================================================================
  // 6. 输入框、清空与重试事件
  // =========================================================================
  sourceInput.addEventListener('compositionstart', () => {
    isComposing = true;
  });

  sourceInput.addEventListener('compositionend', () => {
    isComposing = false;
    updateClearButton();
    scheduleTranslate();
  });

  sourceInput.addEventListener('input', () => {
    updateClearButton();
    if (!isComposing) {
      scheduleTranslate();
    }
  });

  sourceInput.addEventListener('keydown', (e) => {
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.isComposing &&
      !isComposing &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      translateNow({ force: true });
    }
  });

  clearBtn.addEventListener('click', () => {
    sourceInput.value = '';
    updateClearButton();
    cancelActiveTranslation();
    clearOutput();
    sourceInput.focus();
  });

  retryBtn.addEventListener('click', () => {
    translateNow({ force: true });
  });

  // =========================================================================
  // 7. 点击译文复制（保留文字选择能力，拖动选词时不误触发）
  // =========================================================================
  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // 降级到 execCommand
      }
    }

    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.top = '0';
    helper.style.left = '-9999px';
    document.body.appendChild(helper);
    helper.select();
    helper.setSelectionRange(0, text.length);

    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(helper);
    return ok;
  }

  outputScroll.addEventListener('click', async (e) => {
    if (!currentTranslation || hasOutputError) return;
    if (e.target && e.target.closest('button')) return;

    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) {
      return;
    }

    const copied = await copyText(currentTranslation);
    if (copied) {
      showToast('已复制');
    } else {
      showToast('复制失败');
    }
  });

  // =========================================================================
  // 8. 拍照 / 相册本地 OCR（Tesseract.js chi_sim+eng，图片不上传、不保存）
  // =========================================================================
  function setOcrProgress(visible, label = '', ratio = 0) {
    ocrStatus.hidden = !visible;
    if (!visible) {
      ocrStatusText.textContent = '';
      ocrProgressFill.style.width = '0%';
      return;
    }
    const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    ocrStatusText.textContent = percent > 0 ? `${label} ${percent}%` : label;
    ocrProgressFill.style.width = `${percent}%`;
  }

  function setOcrBusy(busy) {
    ocrBusy = busy;
    cameraInput.disabled = busy;
    cameraBtn.classList.toggle('is-disabled', busy);
    cameraBtn.setAttribute('aria-disabled', busy ? 'true' : 'false');
  }

  function formatOcrStatus(status) {
    switch (status) {
      case 'loading tesseract core':
        return '加载识别引擎';
      case 'initializing tesseract':
        return '初始化引擎';
      case 'loading language traineddata':
        return '加载语言数据';
      case 'initializing api':
        return '准备识别';
      case 'recognizing text':
        return '识别文字中';
      default:
        return '处理图片中';
    }
  }

  /**
   * 仅在浏览器内存中缩放过大的相机照片（例如 12MP/48MP），防止 iOS WASM 内存溢出，
   * 且不上传、不落盘保存。
   */
  async function prepareImageLocally(file) {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      try {
        const { width, height } = bitmap;
        const longest = Math.max(width, height);
        if (longest <= OCR_MAX_IMAGE_EDGE) {
          return file;
        }
        const scale = OCR_MAX_IMAGE_EDGE / longest;
        const targetW = Math.max(1, Math.round(width * scale));
        const targetH = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
        return blob || file;
      } finally {
        bitmap.close();
      }
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
        el.src = objectUrl;
      });
      const longest = Math.max(img.naturalWidth, img.naturalHeight);
      if (longest <= OCR_MAX_IMAGE_EDGE) {
        return file;
      }
      const scale = OCR_MAX_IMAGE_EDGE / longest;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      return blob || file;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function cleanOcrText(rawText) {
    return rawText
      .replace(/\r\n/g, '\n')
      // 去除 Tesseract 在相邻汉字间插入的多余空格，保留换行与英文词间空格
      .replace(/([\p{Script=Han}])[ \t]+(?=[\p{Script=Han}])/gu, '$1')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function notifySwCacheTesseract() {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CACHE_TESSERACT_LANGS' });
    }
  }

  async function getOcrWorker() {
    if (ocrWorker) return ocrWorker;
    if (ocrWorkerPromise) return ocrWorkerPromise;

    if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
      throw new Error('TESSERACT_UNAVAILABLE');
    }

    // 触发 Service Worker 在后台持久化缓存中英语言包
    notifySwCacheTesseract();

    // 显式捕获 worker errorHandler，避免 Tesseract.js 在语言包网络失败时 Promise 永久挂起
    ocrWorkerPromise = new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        ocrWorker = null;
        ocrWorkerPromise = null;
        reject(err instanceof Error ? err : new Error(String(err || 'OCR_INIT_ERROR')));
      };

      window.Tesseract.createWorker('chi_sim+eng', 1, {
        workerPath: TESSERACT_WORKER_URL,
        corePath: TESSERACT_CORE_DIR,
        cacheMethod: 'write',
        logger: (info) => {
          if (!ocrBusy || !info) return;
          const label = formatOcrStatus(info.status);
          const progress = typeof info.progress === 'number' ? info.progress : 0;
          setOcrProgress(true, label, progress);
        },
        errorHandler: (err) => {
          fail(err);
        },
      })
        .then((worker) => {
          if (settled) {
            worker.terminate().catch(() => {});
            return;
          }
          settled = true;
          ocrWorker = worker;
          resolve(worker);
        })
        .catch(fail);
    });

    return ocrWorkerPromise;
  }

  async function handleImageFile(file) {
    if (!file || ocrBusy) return;

    setOcrBusy(true);
    setOcrProgress(true, '准备识别', 0.05);

    try {
      const preparedImage = await prepareImageLocally(file);
      const worker = await getOcrWorker();
      const result = await worker.recognize(preparedImage);
      const text = cleanOcrText(result?.data?.text || '');

      if (!text) {
        showToast('未识别到文字');
        return;
      }

      sourceInput.value = text;
      updateClearButton();
      // 填入输入框后沿用停止输入 0.6 秒自动翻译规则，期间可直接修改
      scheduleTranslate();
    } catch {
      if (ocrWorker) {
        ocrWorker.terminate().catch(() => {});
        ocrWorker = null;
        ocrWorkerPromise = null;
      }
      showToast('文字识别失败，请重试');
    } finally {
      cameraInput.value = '';
      setOcrBusy(false);
      setOcrProgress(false);
    }
  }

  cameraInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      handleImageFile(file);
    }
  });

  cameraBtn.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !ocrBusy) {
      e.preventDefault();
      cameraInput.click();
    }
  });

  // =========================================================================
  // 9. Service Worker 注册与启动初始化
  // =========================================================================
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // 本地非 HTTPS 环境或受限上下文忽略注册失败
      });
    });
  }

  function init() {
    initLayoutBreakpoint();
    initVisualViewport();
    updateClearButton();
    registerServiceWorker();

    if (!getAccessCode()) {
      openAuthOverlay();
    } else {
      sourceInput.focus({ preventScroll: true });
    }
  }

  init();
})();
