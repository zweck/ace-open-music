// workers/lyric-worker.js: Runs Qwen 3.5 0.8B (Q4_K_M) in our existing ace_lm.wasm WebGPU engine
// to write structured, singable ACE Music lyrics 100% locally in the browser.
import createAceLm from '../wasm/ace_lm.js';

let cancelled = false;

globalThis.__aceCancelled = () => cancelled;
globalThis.__aceLmLoadProgress = (frac) => {
  self.postMessage({ type: 'load_progress', progress: frac });
};
globalThis.__aceLmProgress = (count, limit) => {
  self.postMessage({ type: 'token_progress', count, limit });
};

function allocStr(M, str) {
  const n = M.lengthBytesUTF8(str) + 1;
  const ptr = Number(M._malloc(n));
  M.stringToUTF8(str, ptr, n);
  return ptr;
}

function readStr(M, ptr) {
  return M.UTF8ToString(Number(ptr));
}

function buildLyricPrompt({ title, caption, topic, duration }) {
  const dur = Math.max(15, Math.min(180, Number(duration) || 30));
  let structure;
  let maxTokens;
  if (dur <= 40) {
    structure = '[Verse 1] (4 lines), [Chorus] (4 lines), [Outro] (2 lines)';
    maxTokens = 160;
  } else if (dur <= 85) {
    structure = '[Verse 1] (4 lines), [Pre-Chorus] (2 lines), [Chorus] (4 lines), [Verse 2] (4 lines), [Chorus] (4 lines), [Outro] (2 lines)';
    maxTokens = 260;
  } else {
    structure = '[Verse 1] (4 lines), [Pre-Chorus] (2 lines), [Chorus] (4 lines), [Verse 2] (4 lines), [Chorus] (4 lines), [Bridge] (4 lines), [Final Chorus] (4 lines), [Outro] (2 lines)';
    maxTokens = 360;
  }

  const sys =
    'You are a hit songwriter writing lyrics for ACE Music. ' +
    'Output ONLY singable song lyrics using square-bracket section tags like [Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Bridge], [Outro]. ' +
    'Write vivid, rhythmic, rhyming lines of even length. Never output commentary, markdown bold, quotes, or explanations.';

  const userLines = [
    `Write original lyrics for a ${dur}-second song.`,
    `Structure: ${structure}.`,
  ];
  if (title) userLines.push(`Title: ${title}`);
  if (caption) userLines.push(`Style & mood: ${caption}`);
  if (topic) userLines.push(`Theme / story to sing about: ${topic}`);

  const prompt =
    `<|im_start|>system\n${sys}<|im_end|>\n` +
    `<|im_start|>user\n${userLines.join('\n')}<|im_end|>\n` +
    `<|im_start|>assistant\n<think>\n\n</think>\n\n[Verse 1]\n`;

  return { prompt, maxTokens };
}

function cleanLyrics(raw) {
  let s = '[Verse 1]\n' + String(raw || '');
  s = s.replace(/<\|im_end\|>[\s\S]*$/g, '');
  s = s.replace(/<\|endoftext\|>[\s\S]*$/g, '');
  s = s.replace(/<\/?think>/g, '');
  // Strip accidental markdown bolding around section headers like **[Chorus]**
  s = s.replace(/\*\*(\[[^\]]+\])\*\*/g, '$1');
  // Collapse excessive blank lines
  s = s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.type === 'cancel') {
    cancelled = true;
    return;
  }
  if (msg.type !== 'write') return;

  cancelled = false;
  let M = null;

  try {
    self.postMessage({ type: 'status', message: 'Loading Qwen 3.5 0.8B onto WebGPU…' });

    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('ace-music-v1-flash');
    const fh = await dir.getFileHandle('qwen3.5-0.8b-Q4_K_M.gguf');
    const file = await fh.getFile();

    M = await createAceLm({
      locateFile: (p) => new URL(`../wasm/${p}?v=6`, import.meta.url).href,
      print: (s) => self.postMessage({ type: 'log', text: `[Lyrics] ${s}` }),
      printErr: (s) => self.postMessage({ type: 'log', text: `[Lyrics] ${s}` }),
    });

    M.FS.mkdir('/models');
    M.FS.mount(M.WORKERFS, { files: [file] }, '/models');

    const pathPtr = allocStr(M, '/models/qwen3.5-0.8b-Q4_K_M.gguf');
    const initResPtr = await M._lm_init(BigInt(pathPtr), 1024, 0);
    M._free(pathPtr);

    const info = JSON.parse(readStr(M, initResPtr));
    if (!info.ok) throw new Error(info.error || 'Qwen 3.5 0.8B init failed');

    if (cancelled) throw new Error('Cancelled');

    const { prompt, maxTokens } = buildLyricPrompt(msg);
    const pPtr = allocStr(M, prompt);
    const tokIds = JSON.parse(readStr(M, M._lm_tokenize(BigInt(pPtr))));
    M._free(pPtr);

    const stops = [info.eos, info.im_end].filter((x) => x >= 0);
    self.postMessage({ type: 'status', message: 'Writing lyrics with Qwen 3.5 0.8B…' });

    const reqStr = JSON.stringify({
      ids: tokIds,
      seed: msg.seed || Math.floor(Math.random() * 2 ** 31),
      limit: maxTokens,
      temperature: 0.85,
      top_k: 40,
      top_p: 0.92,
      penalty: 1.12,
      window: 64,
      allow_first: -1,
      allow_last: -1,
      block_first: -1,
      block_last: -1,
      stops,
      stop_text: '<|im_end|>',
      is_music: false,
    });

    const reqPtr = allocStr(M, reqStr);
    const resPtr = await M._lm_sample_stage(BigInt(reqPtr));
    M._free(reqPtr);

    const res = JSON.parse(readStr(M, resPtr));
    if (!res.ok) throw new Error(res.error || 'Lyric generation failed');
    if (cancelled) throw new Error('Cancelled');

    const lyrics = cleanLyrics(res.text);
    await M._lm_free();
    self.postMessage({ type: 'done', lyrics });
  } catch (err) {
    try { if (M) await M._lm_free(); } catch {}
    self.postMessage({ type: 'error', error: String(err?.message || err) });
  }
};
