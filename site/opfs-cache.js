// opfs-cache.js: Streams quantized ACE Music GGUF weights into browser OPFS with integrity checks.

export const DEFAULT_MODEL_BASE =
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

export function getModelBaseUrl() {
  const qs = new URLSearchParams(location.search);
  const custom = qs.get('models');
  if (custom) return custom.replace(/\/+$/, '');
  return DEFAULT_MODEL_BASE;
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
      files[m.key] = { exists: false, size: 0, ok: false };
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

export async function ensureAllModels(onProgress, signal) {
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
  const dir = await getModelsDir();
  const base = getModelBaseUrl();
  const state = await inspectCache();

  let priorDone = 0;
  for (const m of MODEL_FILES) {
    if (state.files[m.key]?.ok) priorDone += m.size;
  }

  for (const m of MODEL_FILES) {
    if (state.files[m.key]?.ok) {
      onProgress?.({
        file: m,
        fileDone: m.size,
        fileTotal: m.size,
        totalDone: priorDone,
        totalSize: TOTAL_MODEL_BYTES,
        speedBps: 0,
        status: 'cached',
      });
      continue;
    }

    const url = `${base}/${m.name}`;
    const res = await fetch(url, { signal, mode: 'cors' });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${m.name} (HTTP ${res.status})`);
    }
    const expected = Number(res.headers.get('content-length')) || m.size;
    const fh = await dir.getFileHandle(m.name, { create: true });
    const writable = await fh.createWritable();

    const reader = res.body.getReader();
    let fileDone = 0;
    const t0 = performance.now();
    let lastEmit = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        await writable.write(value);
        fileDone += value.byteLength;

        const now = performance.now();
        if (now - lastEmit > 120 || fileDone >= expected) {
          lastEmit = now;
          const elapsed = Math.max(0.05, (now - t0) / 1000);
          onProgress?.({
            file: m,
            fileDone,
            fileTotal: expected,
            totalDone: priorDone + fileDone,
            totalSize: TOTAL_MODEL_BYTES,
            speedBps: fileDone / elapsed,
            status: 'downloading',
          });
        }
      }
      await writable.close();
    } catch (err) {
      try { await writable.abort(); } catch {}
      try { await dir.removeEntry(m.name); } catch {}
      throw err;
    }

    const verify = await (await dir.getFileHandle(m.name)).getFile();
    if (verify.size !== m.size) {
      try { await dir.removeEntry(m.name); } catch {}
      throw new Error(`Size mismatch for ${m.name}: got ${verify.size}, expected ${m.size}`);
    }
    priorDone += m.size;
  }
}
