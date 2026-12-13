// opfs-cache.js: Resumable OPFS model cache via same-origin Worker proxy (/models/*) with Hugging Face fallback.

export const HF_FALLBACK_BASE =
  'https://huggingface.co/pjhauser/ace-music-v1-flash-webgpu-gguf/resolve/main';

export const MODEL_FILES = [
  {
    key: 'lm',
    name: 'lm-Q4_K_M.gguf',
    label: 'Music Language Model (Qwen 3.5 · Q4_K_M)',
    size: 1547020160,
  },
  {
    key: 'dit',
    name: 'dit-Q4_K.gguf',
    label: 'Flow Diffusion Transformer (Flash DiT · Q4_K)',
    size: 2020739872,
  },
  {
    key: 'decoder',
    name: 'audio-decoder-f16.gguf',
    label: '48 kHz Stereo Audio Decoder (F16)',
    size: 362271648,
  },
];

export const TOTAL_MODEL_BYTES = MODEL_FILES.reduce((a, m) => a + m.size, 0);

// Optional on-demand local lyric writer (Qwen 3.5 0.8B · Q4_K_M, ~508 MiB)
export const LYRIC_MODEL_FILE = {
  key: 'lyric',
  name: 'qwen3.5-0.8b-Q4_K_M.gguf',
  label: 'Lyric Writer (Qwen 3.5 0.8B · Q4_K_M)',
  size: 532517120,
};

export function getPrimaryModelBase() {
  const qs = new URLSearchParams(location.search);
  const custom = qs.get('models');
  if (custom) return custom.replace(/\/+$/, '');
  // Same-origin Cloudflare Worker proxy eliminates CORS/redirect failures
  return `${location.origin}/models`;
}

async function getModelsDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('ace-music-v1-flash', { create: true });
}

export async function inspectCache() {
  if (!navigator.storage?.getDirectory) {
    return { supported: false, cachedBytes: 0, ready: false, files: {} };
  }
  const dir = await getModelsDir();
  const files = {};
  let cachedBytes = 0;
  let allReady = true;

  for (const m of MODEL_FILES) {
    try {
      const fh = await dir.getFileHandle(m.name);
      const file = await fh.getFile();
      const ok = file.size === m.size;
      files[m.key] = { exists: true, size: file.size, ok };
      if (ok) cachedBytes += file.size;
      else allReady = false;
    } catch {
      // Also count partial bytes from resumable .part files for UI display
      let partSize = 0;
      try {
        const pf = await (await dir.getFileHandle(`${m.name}.part`)).getFile();
        partSize = Math.min(pf.size, m.size);
      } catch {}
      files[m.key] = { exists: false, size: partSize, ok: false };
      cachedBytes += partSize;
      allReady = false;
    }
  }
  return { supported: true, cachedBytes, ready: allReady, files };
}

export async function clearCache() {
  const root = await navigator.storage.getDirectory();
  try {
    await root.removeEntry('ace-music-v1-flash', { recursive: true });
  } catch {}
}

export async function inspectLyricModel() {
  if (!navigator.storage?.getDirectory) {
    return { supported: false, cached: false, bytes: 0, total: LYRIC_MODEL_FILE.size };
  }
  const dir = await getModelsDir();
  try {
    const fh = await dir.getFileHandle(LYRIC_MODEL_FILE.name);
    const file = await fh.getFile();
    if (file.size === LYRIC_MODEL_FILE.size) {
      return { supported: true, cached: true, bytes: file.size, total: LYRIC_MODEL_FILE.size };
    }
  } catch {}
  let partSize = 0;
  try {
    const pf = await (await dir.getFileHandle(`${LYRIC_MODEL_FILE.name}.part`)).getFile();
    partSize = Math.min(pf.size, LYRIC_MODEL_FILE.size);
  } catch {}
  return { supported: true, cached: false, bytes: partSize, total: LYRIC_MODEL_FILE.size };
}

function downloadFilesViaWorker(files, totalSize, onProgress, signal) {
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker('./workers/download-worker.js', { type: 'module' });

    const onAbort = () => {
      worker.postMessage({ type: 'cancel' });
    };
    if (signal) {
      if (signal.aborted) {
        worker.terminate();
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'progress') {
        onProgress?.(m);
      } else if (m.type === 'done') {
        signal?.removeEventListener('abort', onAbort);
        worker.terminate();
        resolve();
      } else if (m.type === 'error') {
        signal?.removeEventListener('abort', onAbort);
        worker.terminate();
        if (m.aborted) reject(new DOMException('Aborted', 'AbortError'));
        else reject(new Error(m.error));
      }
    };

    worker.onerror = (err) => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      reject(new Error(err.message || 'Download worker failed'));
    };

    worker.postMessage({
      type: 'download',
      files,
      primaryBase: getPrimaryModelBase(),
      fallbackBase: HF_FALLBACK_BASE,
      totalSize,
    });
  });
}

export function ensureAllModels(onProgress, signal) {
  return downloadFilesViaWorker(MODEL_FILES, TOTAL_MODEL_BYTES, onProgress, signal);
}

export function ensureLyricModel(onProgress, signal) {
  return downloadFilesViaWorker([LYRIC_MODEL_FILE], LYRIC_MODEL_FILE.size, onProgress, signal);
}
