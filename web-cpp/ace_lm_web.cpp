// ace_lm_web.cpp: Emscripten WASM + WebGPU language-model worker for ACE Music V1 Flash
#include "llama.h"
#include "ggml-backend.h"
#include "nlohmann/json.hpp"

#include <emscripten.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>
#include <vector>

using json = nlohmann::json;

struct WebLmEngine {
    llama_model *            model   = nullptr;
    llama_context *          context = nullptr;
    const llama_vocab *      vocab   = nullptr;
    int                      n_vocab = 0;
    int                      n_batch = 512;
    std::vector<llama_token> decoded;
    bool                     exact = true;
};

static WebLmEngine g_eng;
static std::string g_reply;

static void web_llama_log(enum ggml_log_level level, const char * text, void * user_data) {
    (void) user_data;
    if (level >= GGML_LOG_LEVEL_WARN) {
        fputs(text, stderr);
    }
}

static llama_token find_special_token(const llama_vocab * vocab, const char * text) {
    std::vector<llama_token> buf(16);
    int n = llama_tokenize(vocab, text, (int32_t) strlen(text), buf.data(), (int32_t) buf.size(), false, true);
    if (n == 1) {
        return buf[0];
    }
    return -1;
}

static const float * decode_prompt(WebLmEngine & e, const std::vector<llama_token> & ids) {
    size_t shared = 0;
    if (e.exact) {
        while (shared < e.decoded.size() && shared < ids.size() && e.decoded[shared] == ids[shared]) {
            shared++;
        }
    }
    if (!e.exact || shared < e.decoded.size() || shared == ids.size()) {
        llama_memory_clear(llama_get_memory(e.context), true);
        e.decoded.clear();
        shared = 0;
    }
    for (size_t start = shared; start < ids.size(); start += (size_t) e.n_batch) {
        const size_t count = std::min(ids.size() - start, (size_t) e.n_batch);
        llama_batch  batch = llama_batch_init((int) count, 0, 1);
        for (size_t i = 0; i < count; i++) {
            batch.token[i]     = ids[start + i];
            batch.pos[i]       = (llama_pos) (start + i);
            batch.n_seq_id[i]  = 1;
            batch.seq_id[i][0] = 0;
            batch.logits[i]    = (start + i + 1 == ids.size());
        }
        batch.n_tokens = (int) count;
        if (llama_decode(e.context, batch) != 0) {
            llama_batch_free(batch);
            return nullptr;
        }
        llama_batch_free(batch);
    }
    e.decoded = ids;
    e.exact   = true;
    return llama_get_logits_ith(e.context, -1);
}

struct Choice {
    llama_token token;
    double      p;
};

static void compute_distribution(const WebLmEngine &            e,
                                 const float *                  logits,
                                 const std::vector<llama_token> & stage,
                                 int                            top_k_in,
                                 double                         temperature,
                                 double                         top_p,
                                 double                         penalty,
                                 int                            window,
                                 llama_token                    allow_first,
                                 llama_token                    allow_last,
                                 llama_token                    block_first,
                                 llama_token                    block_last,
                                 const std::vector<llama_token> & stops,
                                 std::vector<Choice> &          out) {
    std::vector<std::pair<llama_token, float>> penalized;
    if (window > 0 && penalty != 1.0) {
        const size_t from = stage.size() > (size_t) window ? stage.size() - (size_t) window : 0;
        for (size_t i = from; i < stage.size(); i++) {
            const llama_token id = stage[i];
            if (std::find_if(penalized.begin(), penalized.end(), [&](auto & entry) { return entry.first == id; }) ==
                penalized.end()) {
                const double factor = std::pow(penalty, (double) std::count(stage.begin() + (ptrdiff_t) from, stage.end(), id));
                penalized.emplace_back(id, (float) (logits[id] < 0 ? logits[id] * factor : logits[id] / factor));
            }
        }
    }

    const int top_k = top_k_in > 0 ? top_k_in : e.n_vocab;
    std::vector<std::pair<float, llama_token>> heap;
    heap.reserve((size_t) top_k + 1);
    auto offer = [&](llama_token id) {
        if (id < 0 || id >= e.n_vocab) return;
        float value = logits[id];
        if ((int) heap.size() == top_k && value <= heap.front().first) {
            return;
        }
        for (auto & entry : penalized) {
            if (entry.first == id) {
                value = entry.second;
            }
        }
        if ((int) heap.size() < top_k) {
            heap.emplace_back(value, id);
            std::push_heap(heap.begin(), heap.end(), std::greater<>());
        } else if (value > heap.front().first) {
            std::pop_heap(heap.begin(), heap.end(), std::greater<>());
            heap.back() = { value, id };
            std::push_heap(heap.begin(), heap.end(), std::greater<>());
        }
    };

    if (allow_first >= 0) {
        for (llama_token id = allow_first; id <= allow_last; id++) {
            offer(id);
        }
        for (llama_token id : stops) {
            offer(id);
        }
    } else {
        const llama_token blocked = block_first >= 0 ? block_first : e.n_vocab;
        for (llama_token id = 0; id < blocked; id++) {
            offer(id);
        }
        for (llama_token id = block_first >= 0 ? block_last + 1 : e.n_vocab; id < e.n_vocab; id++) {
            offer(id);
        }
    }

    std::sort(heap.begin(), heap.end(), std::greater<>());
    out.clear();
    double total = 0;
    for (auto & entry : heap) {
        out.push_back({ entry.second, std::exp(((double) entry.first - heap[0].first) / temperature) });
        total += out.back().p;
    }
    double kept = 0;
    size_t size = 0;
    while (size < out.size() && kept < top_p * total) {
        kept += out[size++].p;
    }
    out.resize(size);
    for (auto & c : out) {
        c.p /= kept;
    }
}

static llama_token pick_choice(const std::vector<Choice> & d, double point) {
    for (auto & c : d) {
        point -= c.p;
        if (point < 0) return c.token;
    }
    return d.back().token;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE
const char * lm_init(const char * model_path, int n_ctx, int loop_depth) {
    try {
        if (g_eng.context) { llama_free(g_eng.context); g_eng.context = nullptr; }
        if (g_eng.model)   { llama_model_free(g_eng.model); g_eng.model = nullptr; }

        if (loop_depth >= 1 && loop_depth <= 3) {
            std::string ld = std::to_string(loop_depth);
            setenv("ACEMUSIC_LOOP_DEPTH", ld.c_str(), 1);
        }

        llama_log_set(web_llama_log, nullptr);
        ggml_backend_load_all();
        llama_backend_init();

        std::string devs;
        for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
            if (i > 0) devs += ",";
            devs += ggml_backend_dev_name(ggml_backend_dev_get(i));
        }

        llama_model_params mparams = llama_model_default_params();
        mparams.n_gpu_layers       = 999;
        mparams.progress_callback  = [](float progress, void *) -> bool {
            EM_ASM({
                if (typeof globalThis.__aceLmLoadProgress === 'function') {
                    globalThis.__aceLmLoadProgress($0);
                }
            }, (double) progress);
            return true;
        };

        g_eng.model = llama_model_load_from_file(model_path, mparams);
        if (!g_eng.model) {
            g_reply = json({{"ok", false}, {"error", "Failed to load LM GGUF"}, {"devices", devs}}).dump();
            return g_reply.c_str();
        }

        llama_context_params cparams = llama_context_default_params();
        cparams.n_ctx                = (uint32_t) n_ctx;
        cparams.n_batch              = (uint32_t) g_eng.n_batch;
        cparams.n_threads            = 1;
        cparams.n_threads_batch      = 1;

        g_eng.context = llama_init_from_model(g_eng.model, cparams);
        if (!g_eng.context) {
            llama_model_free(g_eng.model);
            g_eng.model = nullptr;
            g_reply = json({{"ok", false}, {"error", "Failed to create LM context"}, {"devices", devs}}).dump();
            return g_reply.c_str();
        }

        g_eng.vocab   = llama_model_get_vocab(g_eng.model);
        g_eng.n_vocab = llama_vocab_n_tokens(g_eng.vocab);
        g_eng.decoded.clear();
        g_eng.exact = true;

        llama_token first_music = find_special_token(g_eng.vocab, "<|00000|>");
        llama_token last_music  = find_special_token(g_eng.vocab, "<|32767|>");
        llama_token im_end      = find_special_token(g_eng.vocab, "<|im_end|>");
        llama_token think_end   = find_special_token(g_eng.vocab, "</think>");
        llama_token eos         = llama_vocab_eos(g_eng.vocab);

        g_reply = json({
            {"ok", true},
            {"devices", devs},
            {"n_vocab", g_eng.n_vocab},
            {"first_music", first_music},
            {"last_music", last_music},
            {"eos", eos},
            {"im_end", im_end},
            {"think_end", think_end},
        }).dump();
    } catch (const std::exception & ex) {
        g_reply = json({{"ok", false}, {"error", ex.what()}}).dump();
    }
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
const char * lm_tokenize(const char * text) {
    if (!g_eng.vocab) {
        g_reply = "[]";
        return g_reply.c_str();
    }
    const int32_t len = (int32_t) strlen(text);
    int n = -llama_tokenize(g_eng.vocab, text, len, nullptr, 0, false, true);
    if (n < 0) n = 0;
    std::vector<llama_token> ids((size_t) n);
    if (n > 0) {
        n = llama_tokenize(g_eng.vocab, text, len, ids.data(), n, false, true);
        if (n < 0) n = 0;
        ids.resize((size_t) n);
    }
    g_reply = json(ids).dump();
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
const char * lm_sample_stage(const char * req_json) {
    try {
        if (!g_eng.context) {
            g_reply = json({{"ok", false}, {"error", "LM not initialized"}}).dump();
            return g_reply.c_str();
        }
        auto req = json::parse(req_json);
        std::vector<llama_token> ids = req.at("ids").get<std::vector<llama_token>>();
        uint64_t seed         = req.value("seed", (uint64_t) 42);
        int      limit        = req.value("limit", 1024);
        double   temperature  = req.value("temperature", 1.0);
        int      top_k        = req.value("top_k", 30);
        double   top_p        = req.value("top_p", 0.9);
        double   penalty      = req.value("penalty", 1.0);
        int      window       = req.value("window", 0);
        int      allow_first  = req.value("allow_first", -1);
        int      allow_last   = req.value("allow_last", -1);
        int      block_first  = req.value("block_first", -1);
        int      block_last   = req.value("block_last", -1);
        bool     is_music     = req.value("is_music", false);
        std::string stop_text = req.value("stop_text", "");
        std::vector<llama_token> stops = req.value("stops", std::vector<llama_token>{});

        // Apply ACE Music output-head range restriction so only active logits are computed
        int32_t range_first = 0, range_count = 0;
        if (allow_first >= 0) {
            llama_token low = allow_first, high = allow_last;
            for (llama_token s : stops) { low = std::min(low, s); high = std::max(high, s); }
            range_first = low;
            range_count = high - low + 1;
        } else if (block_first >= 0 && block_last == g_eng.n_vocab - 1) {
            range_count = block_first;
        }
        llama_set_output_range(g_eng.context, range_first, range_count);

        const float * logits = decode_prompt(g_eng, ids);
        if (!logits) {
            g_reply = json({{"ok", false}, {"error", "Prefill decode failed"}}).dump();
            return g_reply.c_str();
        }

        std::vector<llama_token> stage;
        std::vector<llama_token> emitted;
        std::string text_out;
        std::mt19937_64 rng(seed);
        std::uniform_real_distribution<double> uniform(0.0, 1.0);
        std::vector<Choice> choices;

        std::string reason = "length";
        llama_token stop_id = -1;

        for (int produced = 0; produced < limit; produced++) {
            int cancelled = EM_ASM_INT({
                return (typeof globalThis.__aceCancelled === 'function' && globalThis.__aceCancelled()) ? 1 : 0;
            });
            if (cancelled) {
                reason = "cancelled";
                break;
            }

            compute_distribution(g_eng, logits, stage, top_k, temperature, top_p, penalty, window,
                                 allow_first, allow_last, block_first, block_last, stops, choices);
            const llama_token token = pick_choice(choices, uniform(rng));

            if (std::find(stops.begin(), stops.end(), token) != stops.end()) {
                reason  = "stop";
                stop_id = token;
                break;
            }

            emitted.push_back(token);
            stage.push_back(token);

            if (!is_music) {
                char piece[512];
                int nb = llama_token_to_piece(g_eng.vocab, token, piece, (int) sizeof(piece), 0, true);
                if (nb > 0) {
                    text_out.append(piece, (size_t) nb);
                }
                if (!stop_text.empty() && text_out.find(stop_text) != std::string::npos) {
                    reason = "stop";
                    break;
                }
                EM_ASM({
                    if (typeof globalThis.__aceLmProgress === 'function') {
                        globalThis.__aceLmProgress($0, $1, 0);
                    }
                }, produced + 1, limit);
            } else if ((produced + 1) % 10 == 0 || produced == 0 || produced + 1 == limit) {
                EM_ASM({
                    if (typeof globalThis.__aceLmProgress === 'function') {
                        globalThis.__aceLmProgress($0, $1, 1);
                    }
                }, produced + 1, limit);
            }

            // Decode next single token
            llama_batch batch = llama_batch_init(1, 0, 1);
            batch.token[0]     = token;
            batch.pos[0]       = (llama_pos) g_eng.decoded.size();
            batch.n_seq_id[0]  = 1;
            batch.seq_id[0][0] = 0;
            batch.logits[0]    = true;
            batch.n_tokens     = 1;
            if (llama_decode(g_eng.context, batch) != 0) {
                llama_batch_free(batch);
                reason = "error";
                break;
            }
            llama_batch_free(batch);
            g_eng.decoded.push_back(token);
            logits = llama_get_logits_ith(g_eng.context, -1);
        }

        g_reply = json({
            {"ok", true},
            {"reason", reason},
            {"stop_id", stop_id},
            {"ids", emitted},
            {"text", text_out},
        }).dump();
    } catch (const std::exception & ex) {
        g_reply = json({{"ok", false}, {"error", ex.what()}}).dump();
    }
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
void lm_free() {
    if (g_eng.context) { llama_free(g_eng.context); g_eng.context = nullptr; }
    if (g_eng.model)   { llama_model_free(g_eng.model); g_eng.model = nullptr; }
    g_eng.vocab = nullptr;
    g_eng.decoded.clear();
    llama_backend_free();
}

} // extern "C"
