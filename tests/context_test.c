#include <assert.h>
#include <math.h>
#include <stdio.h>
#include "keyper_context.h"

int main(void) {
    KpTimingState first = {0}, second = {0};
    float a[64], b[64];
    for (unsigned i = 0; i < 32; ++i) {
        KpPushResult expected = i == 31 ? KP_WINDOW : KP_BUFFERED;
        assert(kp_timing_push(&first, 11, i + 1, 1000u * i, i % 2, a) == expected);
        assert(kp_timing_push(&second, 43, i + 1, 7000u * i, 1 - i % 2, b) == expected);
    }
    assert(a[0] == 0 && b[0] == 0 && a[1] != b[1] && a[2] != b[2]);
    assert(first.count == 16 && second.count == 16);
    assert(kp_timing_push(&first, 12, 1, 60000, 1, a) == KP_BUFFERED && first.count == 1);
    assert(second.count == 16);
    assert(kp_timing_push(&second, 43, 34, 230000, 1, b) == KP_REJECTED && second.count == 0);
    assert(kp_timing_push(&first, 12, 2, 3100001, 0, a) == KP_BUFFERED && first.count == 1);
    KpContextEvidence evidence = {0};
    evidence.shell_start_near = true;
    evidence.association_unique = true;
    assert(kp_decide(evidence, .5) == KP_OBSERVE);
    evidence.chord_near = true;
    evidence.recent_arrival = true;
    evidence.association_unique = false;
    assert(kp_decide(evidence, .5) == KP_CONTEXT_NOTICE);
    evidence.association_unique = true;
    assert(kp_decide(evidence, .5) == KP_COMBINED_NOTICE);
    evidence = (KpContextEvidence){.timing_available=true, .timing_score=.7};
    assert(kp_decide(evidence, .5) == KP_TIMING_NOTICE);
    evidence.timing_score = NAN;
    assert(kp_decide(evidence, .5) == KP_OBSERVE);
    puts("Per-device buffers, reconnect, gaps, sequence rejection and context checks passed.");
    return 0;
}
