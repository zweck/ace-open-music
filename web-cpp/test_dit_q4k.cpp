// test_dit_q4k.cpp: quick native verification that dit-Q4_K.gguf + audio-decoder-f16.gguf + pread() produces finite, clean audio
#include "audio-decoder.h"
#include "dit-generate.h"
#include <cmath>
#include <cstdio>

int main() {
    Dit dit = {};
    dit_load(&dit, "/mnt/data/acemusic-web-models/dit-Q4_K.gguf", nullptr);
    int32_t prompt_ids[] = { 2, 100, 200, 300, 400 };
    int32_t lyric_ids[]  = { 2, 500, 600 };
    auto p = dit_encode_text(&dit, dit.prompt, dit.prompt_embed, prompt_ids, 5);
    auto l = dit_encode_text(&dit, dit.lyric, dit.lyric_embed, lyric_ids, 3);
    int bad_p = 0, bad_l = 0;
    for (float v : p) if (!std::isfinite(v)) bad_p++;
    for (float v : l) if (!std::isfinite(v)) bad_l++;
    printf("Encoded prompt=%zu (bad=%d) lyric=%zu (bad=%d)\n", p.size(), bad_p, l.size(), bad_l);

    DitRequest req;
    req.music_tokens.assign(64, 1234); // ~2.5s smoke test
    req.prompt = p;
    req.lyric  = l;
    req.seed   = 42;
    req.redo   = 0;
    req.steps  = 4;
    req.sampler = "ab3";
    req.full_context = false;
    auto lat = dit_generate(&dit, req);
    int bad_lat = 0;
    float mx_lat = 0;
    for (float v : lat) {
        if (!std::isfinite(v)) bad_lat++;
        else mx_lat = std::max(mx_lat, std::fabs(v));
    }
    printf("DiT latent=%zu (bad=%d, max=%.3f)\n", lat.size(), bad_lat, mx_lat);
    dit_free(&dit);

    AudioDecoder dec = {};
    audio_decoder_load(&dec, "/mnt/data/acemusic-web-models/audio-decoder-f16.gguf");
    auto pcm = audio_decoder_decode(&dec, lat.data(), 64, 0, true);
    int bad_pcm = 0;
    float mx_pcm = 0;
    for (float v : pcm) {
        if (!std::isfinite(v)) bad_pcm++;
        else mx_pcm = std::max(mx_pcm, std::fabs(v));
    }
    printf("Decoded PCM=%zu samples (%.2fs stereo, bad=%d, peak=%.3f)\n",
           pcm.size() / 2, (pcm.size() / 2) / 48000.0, bad_pcm, mx_pcm);
    audio_decoder_free(&dec);
    return (bad_p || bad_l || bad_lat || bad_pcm || mx_pcm < 1e-4f) ? 1 : 0;
}
