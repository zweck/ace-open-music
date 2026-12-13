// dit_quantize.cpp: quantize dit-f16.gguf linear matrices to Q4_K / Q8_0 for WebGPU deployment
#include "ggml.h"
#include "gguf.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <string>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

static enum ggml_type choose_type(const std::string & name, const ggml_tensor * t) {
    if (t->type != GGML_TYPE_F16 || ggml_n_dims(t) != 2) {
        return t->type;
    }
    const int64_t ne0 = t->ne[0];
    const int64_t ne1 = t->ne[1];
    if (name == "prompt.embed" || name == "lyric.embed") {
        return (ne0 % 32 == 0) ? GGML_TYPE_Q8_0 : t->type;
    }
    // Keep small projections & output heads crisp in Q8_0 or F16
    if (name.find("gdn.a") != std::string::npos || name.find("gdn.b") != std::string::npos) {
        return t->type;
    }
    const bool is_block_mat =
        name.find(".mlp.") != std::string::npos ||
        name.find(".attn.") != std::string::npos ||
        name.find(".gdn.") != std::string::npos;
    if (is_block_mat && ne0 % 256 == 0 && ne1 >= 64) {
        return GGML_TYPE_Q4_K;
    }
    if (ne0 % 32 == 0 && (ne0 * ne1) >= 65536) {
        return GGML_TYPE_Q8_0;
    }
    return t->type;
}

int main(int argc, char ** argv) {
    if (argc < 3) {
        fprintf(stderr, "Usage: %s <dit-f16.gguf> <dit-Q4_K.gguf>\n", argv[0]);
        return 1;
    }
    const char * in_path  = argv[1];
    const char * out_path = argv[2];

    int fd = open(in_path, O_RDONLY);
    if (fd < 0) { perror("open"); return 1; }
    struct stat sb;
    fstat(fd, &sb);
    size_t file_size = (size_t) sb.st_size;
    const uint8_t * mapped = (const uint8_t *) mmap(NULL, file_size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (mapped == MAP_FAILED) { perror("mmap"); return 1; }

    struct ggml_context * meta_in = NULL;
    struct gguf_init_params gp = { true, &meta_in };
    struct gguf_context * ctx_in = gguf_init_from_file(in_path, gp);
    if (!ctx_in) { fprintf(stderr, "Failed to read %s\n", in_path); return 1; }

    size_t data_offset = gguf_get_data_offset(ctx_in);
    int64_t n_tensors  = gguf_get_n_tensors(ctx_in);

    struct gguf_context * ctx_out = gguf_init_empty();
    gguf_set_kv(ctx_out, ctx_in);

    struct ggml_init_params mp = { (size_t) (n_tensors + 16) * ggml_tensor_overhead() + 4096, NULL, true };
    struct ggml_context * meta_out = ggml_init(mp);

    struct OutItem {
        std::string name;
        enum ggml_type dst_type;
        struct ggml_tensor * src;
        struct ggml_tensor * dst;
        size_t src_offset;
        std::vector<uint8_t> quant_buf;
    };
    std::vector<OutItem> items;
    items.reserve((size_t) n_tensors);

    size_t total_in = 0, total_out = 0;
    int n_q4k = 0, n_q8 = 0;
    std::vector<float> f32_buf;

    for (int64_t i = 0; i < n_tensors; i++) {
        const char * name = gguf_get_tensor_name(ctx_in, i);
        struct ggml_tensor * src = ggml_get_tensor(meta_in, name);
        size_t off = gguf_get_tensor_offset(ctx_in, i);
        enum ggml_type dst_type = choose_type(name, src);

        int n_dims = ggml_n_dims(src);
        struct ggml_tensor * dst = ggml_new_tensor(meta_out, dst_type, n_dims, src->ne);
        ggml_set_name(dst, name);

        OutItem item;
        item.name       = name;
        item.dst_type   = dst_type;
        item.src        = src;
        item.dst        = dst;
        item.src_offset = data_offset + off;

        total_in += ggml_nbytes(src);
        total_out += ggml_nbytes(dst);

        if (dst_type != src->type) {
            int64_t nrows = ggml_nrows(src);
            int64_t n_per_row = src->ne[0];
            size_t nel = (size_t) nrows * (size_t) n_per_row;
            f32_buf.resize(nel);
            const ggml_fp16_t * fp16 = (const ggml_fp16_t *) (mapped + item.src_offset);
            ggml_fp16_to_fp32_row(fp16, f32_buf.data(), (int64_t) nel);

            item.quant_buf.resize(ggml_nbytes(dst));
            size_t written = ggml_quantize_chunk(dst_type, f32_buf.data(), item.quant_buf.data(), 0, nrows, n_per_row, nullptr);
            if (written != item.quant_buf.size()) {
                fprintf(stderr, "Quantize size mismatch for %s: %zu vs %zu\n", name, written, item.quant_buf.size());
                return 1;
            }
            dst->data = item.quant_buf.data();
            if (dst_type == GGML_TYPE_Q4_K) n_q4k++;
            if (dst_type == GGML_TYPE_Q8_0) n_q8++;
        } else {
            dst->data = (void *) (mapped + item.src_offset);
        }

        gguf_add_tensor(ctx_out, dst);
        items.push_back(std::move(item));
    }

    printf("Quantized %lld tensors (%d Q4_K, %d Q8_0): %.1f MB -> %.1f MB\n",
           (long long) n_tensors, n_q4k, n_q8,
           total_in / 1048576.0, total_out / 1048576.0);
    fflush(stdout);

    if (!gguf_write_to_file(ctx_out, out_path, false)) {
        fprintf(stderr, "Failed to write %s\n", out_path);
        return 1;
    }

    gguf_free(ctx_out);
    ggml_free(meta_out);
    gguf_free(ctx_in);
    ggml_free(meta_in);
    munmap((void *) mapped, file_size);
    close(fd);
    printf("Wrote %s\n", out_path);
    return 0;
}
