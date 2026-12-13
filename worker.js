// worker.js: Cloudflare Worker serving static assets + same-origin streaming Range proxy for Hugging Face GGUFs
const HF_BASE = 'https://huggingface.co/pjhauser/ace-music-v1-flash-webgpu-gguf/resolve/main';
const ALLOWED_FILES = new Set([
  'lm-Q4_K_M.gguf',
  'dit-Q4_K.gguf',
  'audio-decoder-f16.gguf',
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Same-origin streaming proxy for quantized GGUF weights (eliminates cross-origin CDN redirect / CORS issues)
    if (url.pathname.startsWith('/models/')) {
      const filename = url.pathname.slice('/models/'.length);
      if (!ALLOWED_FILES.has(filename)) {
        return new Response('Not found', { status: 404 });
      }
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Range',
          },
        });
      }

      const upstreamHeaders = new Headers();
      const range = request.headers.get('Range');
      if (range) upstreamHeaders.set('Range', range);

      const upstream = await fetch(`${HF_BASE}/${filename}`, {
        method: request.method,
        headers: upstreamHeaders,
        redirect: 'follow',
      });

      const respHeaders = new Headers();
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
        const v = upstream.headers.get(h);
        if (v) respHeaders.set(h, v);
      }
      if (!respHeaders.has('content-type')) {
        respHeaders.set('content-type', 'application/octet-stream');
      }
      respHeaders.set('accept-ranges', 'bytes');
      respHeaders.set('cache-control', 'public, max-age=86400');
      respHeaders.set('access-control-allow-origin', '*');

      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers: respHeaders,
      });
    }

    // Serve static app assets
    return env.ASSETS.fetch(request);
  },
};
