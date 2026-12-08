package com.wuwaecho.backend.ocrreport;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HexFormat;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * 신고는 로그인 없이 받는 첫 쓰기 API라, 하루 횟수를 Redis로 셉니다.
 * <ul>
 *   <li>한 사람(IP)당 하루 {@value #PER_CLIENT_DAILY}건, 사이트 전체 하루 {@value #GLOBAL_DAILY}건까지.</li>
 *   <li>IP는 그대로 두지 않고 SHA-256 해시로만 키를 만들고, 키는 하루 뒤 사라집니다.</li>
 *   <li>Redis에 닿지 않으면 셀 수 없으니 받지 않습니다(막지 못한 채 DB에 쌓이는 것보다 안전).</li>
 * </ul>
 */
@Component
public class OcrReportRateLimiter {

    static final int PER_CLIENT_DAILY = 20;
    static final int GLOBAL_DAILY = 500;
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final StringRedisTemplate redis;
    private final Clock clock;

    @Autowired
    public OcrReportRateLimiter(StringRedisTemplate redis) {
        this(redis, Clock.system(KST));
    }

    /** 테스트에서 날짜를 고정할 때 씁니다. */
    OcrReportRateLimiter(StringRedisTemplate redis, Clock clock) {
        this.redis = redis;
        this.clock = clock;
    }

    public enum Result { OK, LIMITED, UNAVAILABLE }

    public Result tryAcquire(String clientIp) {
        String day = LocalDate.now(clock.withZone(KST)).toString();
        try {
            String mineKey = "ocr-report:client:" + sha256(clientIp) + ":" + day;
            String allKey = "ocr-report:all:" + day;
            Long mine = redis.opsForValue().increment(mineKey);
            redis.expire(mineKey, Duration.ofDays(1));
            Long all = redis.opsForValue().increment(allKey);
            redis.expire(allKey, Duration.ofDays(1));
            if (mine == null || all == null) {
                return Result.UNAVAILABLE;
            }
            return mine > PER_CLIENT_DAILY || all > GLOBAL_DAILY ? Result.LIMITED : Result.OK;
        } catch (RuntimeException e) {
            return Result.UNAVAILABLE;
        }
    }

    private static String sha256(String value) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(String.valueOf(value).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
