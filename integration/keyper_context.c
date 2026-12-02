#include "keyper_context.h"
#include <math.h>
#include <string.h>

KpPushResult kp_timing_push(KpTimingState *state, uint64_t generation, uint64_t sequence,
                            uint64_t stamp_us, unsigned action, float output[64]) {
    if (state == NULL || output == NULL) return KP_REJECTED;
    if (state->generation != generation) *state = (KpTimingState){.generation=generation};
    if (action > 1 || sequence == 0 || (state->count &&
        (state->sequence == UINT64_MAX || sequence != state->sequence + 1 || stamp_us < state->newest_us))) {
        *state = (KpTimingState){.generation=generation};
        return KP_REJECTED;
    }
    if (state->count && stamp_us - state->newest_us > UINT64_C(3000000)) state->count = 0;
    state->sequence = sequence;
    state->newest_us = stamp_us;
    state->stamps[state->count] = stamp_us;
    state->actions[state->count++] = (unsigned char)action;
    if (state->count < KP_CONTEXT_WINDOW) return KP_BUFFERED;
    for (unsigned i = 0; i < KP_CONTEXT_WINDOW; ++i) {
        uint64_t delta = i == 0 ? 0 : state->stamps[i] - state->stamps[i - 1];
        output[2 * i] = (float)(((double)delta / 1000.0) / 100.0);
        output[2 * i + 1] = (float)state->actions[i];
    }
    state->count = 16;
    memmove(state->stamps, state->stamps + 16, 16 * sizeof(state->stamps[0]));
    memmove(state->actions, state->actions + 16, 16 * sizeof(state->actions[0]));
    return KP_WINDOW;
}

KpNotice kp_decide(KpContextEvidence evidence, double threshold) {
    bool timing = evidence.timing_available && isfinite(threshold) && threshold >= 0 && threshold <= 1 &&
                  isfinite(evidence.timing_score) && evidence.timing_score <= 1 &&
                  evidence.timing_score >= threshold;
    if (evidence.association_unique && evidence.shell_start_near && evidence.chord_near &&
        (evidence.recent_arrival || timing)) return KP_COMBINED_NOTICE;
    if (evidence.recent_arrival && evidence.chord_near) return KP_CONTEXT_NOTICE;
    return timing ? KP_TIMING_NOTICE : KP_OBSERVE;
}
