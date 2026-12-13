// ace_audio_web.cpp: Emscripten WASM + WebGPU DiT & Audio Decoder worker for ACE Music V1 Flash
#include "audio-decoder.h"
#include "dit-generate.h"
#include "nlohmann/json.hpp"

#include <emscripten.h>

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

using json = nlohmann::json;

static Dit                g_dit = {};
static bool               g_dit_loaded = false;
static AudioDecoder       g_dec = {};
static bool               g_dec_loaded = false;

static std::vector<float> g_prompt_enc;
static std::vector<float> g_lyric_enc;
static std::vector<float> g_last_latent;
static std::vector<float> g_last_pcm;
static std::string        g_reply;

extern "C" {

EMSCRIPTEN_KEEPALIVE
const char * dit_web_load(const char * dit_path) {
    try {
        if (g_dit_loaded) {
            dit_free(&g_dit);
            g_dit = {};
            g_dit_loaded = false;
        }
        dit_load(&g_dit, dit_path, nullptr);
        g_dit_loaded = true;
        g_reply = json({
            {"ok", true},
            {"backend", ggml_backend_name(g_dit.backends.backend)},
            {"has_gpu", g_dit.backends.has_gpu},
        }).dump();
    } catch (const std::exception & ex) {
        g_reply = json({{"ok", false}, {"error", ex.what()}}).dump();
    }
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
const char * dit_web_encode(int is_lyric, const int32_t * ids, int n_ids) {
    try {
        if (!g_dit_loaded) {
            g_reply = json({{"ok", false}, {"error", "DiT not loaded"}}).dump();
            return g_reply.c_str();
        }
        if (is_lyric) {
            g_lyric_enc = dit_encode_text(&g_dit, g_dit.lyric, g_dit.lyric_embed, ids, n_ids);
        } else {
            g_prompt_enc = dit_encode_text(&g_dit, g_dit.prompt, g_dit.prompt_embed, ids, n_ids);
        }
        g_reply = json({{"ok", true}, {"tokens", n_ids}}).dump();
    } catch (const std::exception & ex) {
        g_reply = json({{"ok", false}, {"error", ex.what()}}).dump();
    }
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
float * dit_web_generate(const int32_t * tokens,
                         int             n_tokens,
                         const float *   ref_latent,
                         int             n_ref_frames,
                         uint32_t        seed_lo,
                         uint32_t        seed_hi,
                         int             redo,
                         int             steps,
                         int             full_context,
                         int *           out_floats) {
    if (!g_dit_loaded) {
        if (out_floats) *out_floats = 0;
        return nullptr;
    }
    DitRequest req;
    req.music_tokens.assign(tokens, tokens + n_tokens);
    req.prompt = g_prompt_enc;
    req.lyric  = g_lyric_enc;
    if (ref_latent && n_ref_frames > 0) {
        req.reference.assign(ref_latent, ref_latent + (size_t) n_ref_frames * 128);
    }
    req.seed         = ((uint64_t) seed_hi << 32) | (uint64_t) seed_lo;
    req.redo         = redo;
    req.steps        = steps;
    req.sampler      = "ab3";
    req.full_context = (full_context != 0);

    g_last_latent = dit_generate(&g_dit, req);
    if (out_floats) {
        *out_floats = (int) g_last_latent.size();
    }
    return g_last_latent.data();
}

EMSCRIPTEN_KEEPALIVE
void dit_web_free() {
    if (g_dit_loaded) {
        dit_free(&g_dit);
        g_dit = {};
        g_dit_loaded = false;
    }
    g_prompt_enc.clear();
    g_prompt_enc.shrink_to_fit();
    g_lyric_enc.clear();
    g_lyric_enc.shrink_to_fit();
    g_last_latent.clear();
    g_last_latent.shrink_to_fit();
}

EMSCRIPTEN_KEEPALIVE
const char * dec_web_load(const char * decoder_path) {
    try {
        if (g_dec_loaded) {
            audio_decoder_free(&g_dec);
            g_dec = {};
            g_dec_loaded = false;
        }
        audio_decoder_load(&g_dec, decoder_path);
        g_dec_loaded = true;
        g_reply = json({
            {"ok", true},
            {"backend", ggml_backend_name(g_dec.backends.backend)},
            {"has_gpu", g_dec.backends.has_gpu},
        }).dump();
    } catch (const std::exception & ex) {
        g_reply = json({{"ok", false}, {"error", ex.what()}}).dump();
    }
    return g_reply.c_str();
}

EMSCRIPTEN_KEEPALIVE
float * dec_web_decode(const float * latent,
                       int           n_frames,
                       int           start_sample,
                       int           first_piece,
                       int *         out_floats) {
    if (!g_dec_loaded) {
        if (out_floats) *out_floats = 0;
        return nullptr;
    }
    g_last_pcm = audio_decoder_decode(&g_dec, latent, n_frames, (int64_t) start_sample, first_piece != 0);
    if (out_floats) {
        *out_floats = (int) g_last_pcm.size();
    }
    return g_last_pcm.data();
}

EMSCRIPTEN_KEEPALIVE
void dec_web_free() {
    if (g_dec_loaded) {
        audio_decoder_free(&g_dec);
        g_dec = {};
        g_dec_loaded = false;
    }
    g_last_pcm.clear();
    g_last_pcm.shrink_to_fit();
}

} // extern "C"
