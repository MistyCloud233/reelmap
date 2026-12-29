#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
void *jj_load_tokenizer(const char *path);
int32_t jj_encode(void *encoder, const char *characters, int32_t *output, int32_t maximum);
void jj_release_tokenizer(void *encoder);
#ifdef __cplusplus
}
#endif
