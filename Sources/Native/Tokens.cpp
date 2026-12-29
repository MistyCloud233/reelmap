#include "Tokens.h"
#include "sentencepiece_lite.h"
#include <algorithm>
#include <fstream>
#include <memory>
#include <string>
#include <vector>

using sentencepiece::lite::SentencePieceLiteProcessor;
using sentencepiece::lite::StatusCode;

void *jj_load_tokenizer(const char *path) {
    try {
        if (!path) return nullptr;
        std::ifstream file(path, std::ios::binary | std::ios::ate);
        const auto n = file.tellg();
        if (n <= 0 || n > 64*1024*1024) return nullptr;
        auto bytes = std::make_shared<std::string>(static_cast<size_t>(n), '\0');
        file.seekg(0);
        if (!file.read(bytes->data(), n)) return nullptr;
        auto encoder = std::make_unique<SentencePieceLiteProcessor>(std::move(bytes));
        if (encoder->status() != StatusCode::kOk) return nullptr;
        return encoder.release();
    } catch (...) {
        return nullptr;
    }
}

int32_t jj_encode(void *encoder, const char *characters, int32_t *output, int32_t maximum) {
    if (!encoder || !characters || !output || maximum <= 0) return -1;
    try {
        std::vector<int> tokens;
        if (static_cast<SentencePieceLiteProcessor*>(encoder)->Encode(characters, &tokens) != StatusCode::kOk) return -1;
        const auto n = std::min(tokens.size(), static_cast<size_t>(maximum));
        std::copy_n(tokens.begin(), n, output);
        return static_cast<int32_t>(n);
    } catch (...) {
        return -1;
    }
}
void jj_release_tokenizer(void *encoder) {
    delete static_cast<SentencePieceLiteProcessor*>(encoder);
}
