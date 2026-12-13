# AOM — ACE Open Music

A free, 100% client-side AI music studio running **ACE Music V1 Flash** (Apache 2.0) locally in the browser via **WASM64 + WebGPU** (`llama.cpp` / `ggml-webgpu`).

- **Zero server, zero signup, zero API cost** — songs render privately on your own GPU.
- **Spotify-style local library** — generated songs (48 kHz stereo WAV), favorites, cover art, lyrics, and custom playlists persist locally in IndexedDB.
- **Async background render queue** — queue multiple songs while listening to your library and browsing playlists.
- **One-time OPFS model cache** — 3.66 GB quantized 4-bit GGUF weights hosted on [Hugging Face (`pjhauser/ace-music-v1-flash-webgpu-gguf`)](https://huggingface.co/pjhauser/ace-music-v1-flash-webgpu-gguf) and cached locally for offline use.

## Live Demo
- **https://aom.fngnhc84m6.workers.dev**

## Architecture
- `site/` — Static web app deployed to Cloudflare Workers Static Assets
  - `wasm/ace_lm.{js,wasm}` — Looped Qwen 3.5 music LM (`llama.cpp` + `ggml-webgpu` + JSPI)
  - `wasm/ace_audio.{js,wasm}` — Flash DiT (`Q4_K`) + 48 kHz Stereo Audio Decoder (`F16`) with zero-`mmap` streamed `pread()` GGUF loading
  - `workers/lm-worker.js` & `workers/audio-worker.js` — Staged Web Workers (LM terminates before DiT loads, DiT frees VRAM before Decoder loads)
  - `opfs-cache.js` — Streaming Hugging Face → OPFS weight downloader & verifier
  - `library-db.js` — IndexedDB store for tracks, WAV audio blobs, playlists, and procedural cover art
- `web-cpp/` — C++ Emscripten WebGPU wrappers & `dit_quantize.cpp` matrix quantizer

## Deploy to Cloudflare
```bash
npx wrangler deploy
```

## License
Apache-2.0 (building on [ACE-Music-V1-Flash](https://github.com/ACE-Music/ACE-Music-V1-Flash) and [llama.cpp](https://github.com/ggml-org/llama.cpp)).
