package com.wuwaecho.backend.ocrreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class OcrReportRateLimiterTest {

    @SuppressWarnings("unchecked")
    private final ValueOperations<String, String> ops = mock(ValueOperations.class);
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final OcrReportRateLimiter limiter = new OcrReportRateLimiter(
            redis, Clock.fixed(Instant.parse("2026-12-09T00:00:00Z"), ZoneId.of("UTC")));

    {
        when(redis.opsForValue()).thenReturn(ops);
    }

    @Test
    @DisplayName("한 사람 하루 20건, 전체 하루 500건까지 받는다")
    void limitsPerClientAndGlobal() {
        when(ops.increment(startsWith("ocr-report:client:"))).thenReturn((long) OcrReportRateLimiter.PER_CLIENT_DAILY);
        when(ops.increment("ocr-report:all:2026-12-09")).thenReturn(10L);
        assertThat(limiter.tryAcquire("1.2.3.4")).isEqualTo(OcrReportRateLimiter.Result.OK);

        when(ops.increment(startsWith("ocr-report:client:"))).thenReturn(OcrReportRateLimiter.PER_CLIENT_DAILY + 1L);
        assertThat(limiter.tryAcquire("1.2.3.4")).isEqualTo(OcrReportRateLimiter.Result.LIMITED);

        when(ops.increment(startsWith("ocr-report:client:"))).thenReturn(1L);
        when(ops.increment("ocr-report:all:2026-12-09")).thenReturn(OcrReportRateLimiter.GLOBAL_DAILY + 1L);
        assertThat(limiter.tryAcquire("5.6.7.8")).isEqualTo(OcrReportRateLimiter.Result.LIMITED);
    }

    @Test
    @DisplayName("IP를 그대로 키에 넣지 않는다(해시)")
    void hashesClientIp() {
        when(ops.increment(anyString())).thenAnswer(inv -> {
            assertThat((String) inv.getArgument(0)).doesNotContain("1.2.3.4");
            return 1L;
        });
        assertThat(limiter.tryAcquire("1.2.3.4")).isEqualTo(OcrReportRateLimiter.Result.OK);
    }

    @Test
    @DisplayName("Redis에 닿지 않으면 받지 않는다")
    void refusesWhenRedisDown() {
        when(ops.increment(anyString())).thenThrow(new RedisConnectionFailureException("down"));
        assertThat(limiter.tryAcquire("1.2.3.4")).isEqualTo(OcrReportRateLimiter.Result.UNAVAILABLE);
    }
}
