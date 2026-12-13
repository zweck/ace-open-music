#pragma once
// weight_ctx_web.h: zero-mmap streamed weight loader for WebAssembly + WebGPU

#include "ggml-backend.h"
#include "ggml.h"

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <unistd.h>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

struct WeightCtx {
    struct ggml_context * ctx    = NULL;
    ggml_backend_buffer_t buffer = NULL;

    struct PendingCopy {
        struct ggml_tensor * tensor;
        const void *         src;         // non-null for in-memory staging
        int                  fd;          // >=0 for streamed pread() from GGUF file
        size_t               file_offset; // byte offset in fd
        size_t               nbytes;
        size_t               offset;      // byte offset into dst tensor
    };

    std::vector<PendingCopy>              pending;
    std::vector<std::unique_ptr<float[]>> staging;
};

static bool pread_exact(int fd, void * dst, size_t nbytes, size_t offset) {
    uint8_t * p = (uint8_t *) dst;
    size_t done = 0;
    while (done < nbytes) {
        ssize_t r = pread(fd, p + done, nbytes - done, (off_t) (offset + done));
        if (r <= 0) {
            return false;
        }
        done += (size_t) r;
    }
    return true;
}

static void wctx_init(WeightCtx * wctx, int n_tensors) {
    size_t                  ctx_size = (size_t) n_tensors * ggml_tensor_overhead() + 4096;
    struct ggml_init_params params   = { ctx_size, NULL, true };
    wctx->ctx                        = ggml_init(params);
    wctx->buffer                     = NULL;
    wctx->pending.clear();
    wctx->pending.reserve((size_t) n_tensors);
}

static bool wctx_alloc(WeightCtx * wctx, ggml_backend_t backend) {
    wctx->buffer = ggml_backend_alloc_ctx_tensors(wctx->ctx, backend);
    if (!wctx->buffer) {
        fprintf(stderr, "[WeightCtx] FATAL: failed to allocate backend buffer\n");
        return false;
    }
    ggml_backend_buffer_set_usage(wctx->buffer, GGML_BACKEND_BUFFER_USAGE_WEIGHTS);

    size_t total_bytes = 0;
    for (const auto & pc : wctx->pending) {
        total_bytes += pc.nbytes;
    }

    std::vector<uint8_t> scratch;
    size_t done_bytes = 0;
    size_t idx = 0;
    for (auto & pc : wctx->pending) {
        if (pc.src) {
            ggml_backend_tensor_set(pc.tensor, pc.src, pc.offset, pc.nbytes);
        } else {
            if (scratch.size() < pc.nbytes) {
                scratch.resize(pc.nbytes);
            }
            if (!pread_exact(pc.fd, scratch.data(), pc.nbytes, pc.file_offset)) {
                fprintf(stderr, "[WeightCtx] FATAL: pread failed at offset %zu (%zu bytes)\n",
                        pc.file_offset, pc.nbytes);
                return false;
            }
            ggml_backend_tensor_set(pc.tensor, scratch.data(), pc.offset, pc.nbytes);
        }
        done_bytes += pc.nbytes;
        idx++;
#ifdef __EMSCRIPTEN__
        if (idx % 20 == 0 || done_bytes == total_bytes) {
            double frac = total_bytes > 0 ? (double) done_bytes / (double) total_bytes : 1.0;
            EM_ASM({
                if (typeof globalThis.__aceAudioLoadProgress === 'function') {
                    globalThis.__aceAudioLoadProgress($0);
                }
            }, frac);
        }
#endif
    }
    fprintf(stderr, "[WeightCtx] Loaded %zu tensors, %.1f MB into backend\n", wctx->pending.size(),
            (float) total_bytes / (1024 * 1024));
    wctx->pending.clear();
    wctx->staging.clear();
    return true;
}

static void wctx_free(WeightCtx * wctx) {
    if (wctx->buffer) {
        ggml_backend_buffer_free(wctx->buffer);
    }
    if (wctx->ctx) {
        ggml_free(wctx->ctx);
    }
    wctx->buffer = NULL;
    wctx->ctx    = NULL;
}
