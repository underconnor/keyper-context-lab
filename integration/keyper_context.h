#ifndef KEYPER_CONTEXT_H
#define KEYPER_CONTEXT_H

#include <stdbool.h>
#include <stdint.h>

#define KP_CONTEXT_WINDOW 32
typedef struct {
    uint64_t generation, sequence, newest_us;
    uint64_t stamps[KP_CONTEXT_WINDOW];
    unsigned char actions[KP_CONTEXT_WINDOW];
    unsigned count;
} KpTimingState;

typedef enum { KP_REJECTED, KP_BUFFERED, KP_WINDOW } KpPushResult;
typedef enum { KP_OBSERVE, KP_TIMING_NOTICE, KP_CONTEXT_NOTICE, KP_COMBINED_NOTICE } KpNotice;

typedef struct {
    bool timing_available, recent_arrival, chord_near, shell_start_near, association_unique;
    double timing_score;
} KpContextEvidence;

/* Call on the owner worker with a separate state per device generation. */
KpPushResult kp_timing_push(KpTimingState *state, uint64_t generation, uint64_t sequence,
                            uint64_t stamp_us, unsigned action, float output[64]);
KpNotice kp_decide(KpContextEvidence evidence, double threshold);

#endif
