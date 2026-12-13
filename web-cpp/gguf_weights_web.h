#pragma once
// gguf_weights_web.h: zero-mmap GGUF weight loader using pread() for WASM + WebGPU

#include "gguf.h"
#include "weight_ctx_web.h"

#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <string>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

struct GGUFModel {
    struct gguf_context * gguf        = NULL;
    struct ggml_context * meta        = NULL;
    int                   fd          = -1;
    size_t                file_size   = 0;
    size_t                data_offset = 0;
};

static void gf_close(GGUFModel * gf) {
    if (gf->gguf) gguf_free(gf->gguf);
    if (gf->meta) ggml_free(gf->meta);
    if (gf->fd >= 0) close(gf->fd);
    *gf = {};
    gf->fd = -1;
}

static bool gf_load(GGUFModel * gf, const char * path) {
    *gf = {};
    gf->fd = open(path, O_RDONLY);
    if (gf->fd < 0) {
        fprintf(stderr, "[GGUF] Cannot open %s\n", path);
        return false;
    }
    struct stat sb;
    fstat(gf->fd, &sb);
    gf->file_size = (size_t) sb.st_size;

    struct ggml_context *   meta   = NULL;
    struct gguf_init_params params = { true, &meta };
    gf->gguf                       = gguf_init_from_file(path, params);
    if (!gf->gguf) {
        fprintf(stderr, "[GGUF] Failed to parse %s\n", path);
        gf_close(gf);
        return false;
    }
    gf->meta        = meta;
    gf->data_offset = gguf_get_data_offset(gf->gguf);

    int64_t n = gguf_get_n_tensors(gf->gguf);
    for (int64_t i = 0; i < n; i++) {
        const char *         tname = gguf_get_tensor_name(gf->gguf, i);
        struct ggml_tensor * t     = ggml_get_tensor(gf->meta, tname);
        size_t               toff  = gguf_get_tensor_offset(gf->gguf, i);
        size_t               tsize = ggml_nbytes(t);
        if (gf->data_offset + toff + tsize > gf->file_size) {
            fprintf(stderr, "[GGUF] FATAL: '%s' truncated at tensor '%s'\n", path, tname);
            gf_close(gf);
            return false;
        }
    }
    fprintf(stderr, "[GGUF] %s: %lld tensors, %.1f MB\n", path, (long long) n, gf->file_size / 1048576.0);
    return true;
}

static size_t gf_tensor_file_offset(const GGUFModel & gf, const char * name) {
    int64_t idx = gguf_find_tensor(gf.gguf, name);
    if (idx < 0) {
        fprintf(stderr, "[GGUF] FATAL: tensor '%s' not found\n", name);
        exit(1);
    }
    return gf.data_offset + gguf_get_tensor_offset(gf.gguf, idx);
}

static struct ggml_tensor * gf_load_tensor(WeightCtx *         wctx,
                                           const GGUFModel &   gf,
                                           const std::string & name,
                                           const int64_t *     shape_override  = nullptr,
                                           int                 n_dims_override = 0) {
    int64_t idx = gguf_find_tensor(gf.gguf, name.c_str());
    if (idx < 0) {
        fprintf(stderr, "[GGUF] FATAL: tensor '%s' not found\n", name.c_str());
        exit(1);
    }
    struct ggml_tensor * src = ggml_get_tensor(gf.meta, name.c_str());
    int     n_dims;
    int64_t ne[4] = { 1, 1, 1, 1 };
    if (shape_override && n_dims_override > 0) {
        n_dims = n_dims_override;
        for (int i = 0; i < n_dims; i++) ne[i] = shape_override[i];
    } else {
        n_dims = ggml_n_dims(src);
        for (int i = 0; i < n_dims; i++) ne[i] = src->ne[i];
    }
    struct ggml_tensor * tensor = ggml_new_tensor(wctx->ctx, src->type, n_dims, ne);
    ggml_set_name(tensor, name.c_str());
    size_t foff   = gf.data_offset + gguf_get_tensor_offset(gf.gguf, idx);
    size_t nbytes = ggml_nbytes(src);
    wctx->pending.push_back({ tensor, nullptr, gf.fd, foff, nbytes, 0 });
    return tensor;
}

static struct ggml_tensor * gf_try_load_tensor(WeightCtx * wctx, const GGUFModel & gf, const std::string & name) {
    if (gguf_find_tensor(gf.gguf, name.c_str()) < 0) return nullptr;
    return gf_load_tensor(wctx, gf, name);
}

static uint32_t gf_get_u32(const GGUFModel & gf, const char * key) {
    int64_t idx = gguf_find_key(gf.gguf, key);
    return idx < 0 ? 0 : gguf_get_val_u32(gf.gguf, idx);
}

static float gf_get_f32(const GGUFModel & gf, const char * key) {
    int64_t idx = gguf_find_key(gf.gguf, key);
    return idx < 0 ? 0.0f : gguf_get_val_f32(gf.gguf, idx);
}
