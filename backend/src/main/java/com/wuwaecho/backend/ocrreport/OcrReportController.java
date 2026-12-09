package com.wuwaecho.backend.ocrreport;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

/**
 * 에코 인식(OCR) 오류 신고를 받습니다. 사용자가 동의하고 보낸 것만 들어오며, 로그인은 필요 없습니다.
 * 받은 신고는 운영 DB에만 쌓이고, local-seed/pull-ocr-reports.sh로 내려받아 봅니다.
 * 지금은 꺼 둔 상태입니다. app.ocr-report.enabled=true(OCR_REPORT_ENABLED)일 때만 주소가 열립니다.
 */
@RestController
@ConditionalOnProperty(name = "app.ocr-report.enabled", havingValue = "true")
@RequestMapping("/api/ocr-reports")
@RequiredArgsConstructor
public class OcrReportController {

    static final Set<String> SOURCES = Set.of("build", "live");
    static final Set<String> IMAGE_KEYS = Set.of("cost", "mainStat", "subStat");
    /** 칸 사진 한 장 최대 크기(디코딩 후). 브라우저가 webp로 줄여 보내서 보통 수십 KB입니다. */
    static final int MAX_IMAGE_BYTES = 300 * 1024;
    /** 인식 결과·고친 값 JSON 하나의 최대 길이(옵션 7줄 정도라 1KB 안팎). */
    static final int MAX_JSON_CHARS = 8 * 1024;

    private final JdbcClient jdbc;
    private final OcrReportRateLimiter rateLimiter;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Boolean> create(@RequestBody OcrReportRequest body, HttpServletRequest request) {
        if (body == null || !SOURCES.contains(body.source())) {
            throw bad("source가 올바르지 않습니다.");
        }
        String recognized = json(body.recognized(), "recognized");
        String corrected = json(body.corrected(), "corrected");
        Map<String, String> images = body.images() == null ? Map.of() : body.images();
        if (!IMAGE_KEYS.containsAll(images.keySet())) {
            throw bad("알 수 없는 사진 종류가 있습니다.");
        }
        byte[] cost = image(images.get("cost"));
        byte[] main = image(images.get("mainStat"));
        byte[] sub = image(images.get("subStat"));

        switch (rateLimiter.tryAcquire(clientIp(request))) {
            case LIMITED -> throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "오늘은 더 보낼 수 없어요.");
            case UNAVAILABLE -> throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "잠시 후 다시 보내 주세요.");
            case OK -> { }
        }

        jdbc.sql("INSERT INTO ocr_reports (source, recognized, corrected, cost_image, main_image, sub_image)"
                        + " VALUES (:source, CAST(:recognized AS jsonb), CAST(:corrected AS jsonb), :cost, :main, :sub)")
                .param("source", body.source())
                .param("recognized", recognized)
                .param("corrected", corrected)
                .param("cost", cost)
                .param("main", main)
                .param("sub", sub)
                .update();
        return Map.of("ok", true);
    }

    /** nginx가 진짜 사용자 IP(Cloudflare의 CF-Connecting-IP를 확인한 값)를 X-Real-IP로 넘겨 줍니다. */
    static String clientIp(HttpServletRequest request) {
        String real = request.getHeader("X-Real-IP");
        return real != null && !real.isBlank() ? real.trim() : request.getRemoteAddr();
    }

    private static String json(JsonNode node, String name) {
        if (node == null || !node.isObject()) {
            throw bad(name + "가 없습니다.");
        }
        String text = node.toString();
        if (text.length() > MAX_JSON_CHARS) {
            throw bad(name + "가 너무 깁니다.");
        }
        return text;
    }

    /** data URL을 바이트로 풉니다. png·webp·jpeg만 받고, 파일 머리(매직 바이트)로 한 번 더 확인합니다. */
    static byte[] image(String dataUrl) {
        if (dataUrl == null) {
            return null;
        }
        int comma = dataUrl.indexOf(',');
        if (!dataUrl.startsWith("data:image/") || comma < 0 || !dataUrl.substring(0, comma).endsWith(";base64")) {
            throw bad("사진 형식이 올바르지 않습니다.");
        }
        // base64는 원본보다 4/3배 길어서, 풀기 전에 길이로 먼저 거릅니다.
        if ((long) (dataUrl.length() - comma - 1) * 3 / 4 > MAX_IMAGE_BYTES) {
            throw bad("사진이 너무 큽니다.");
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(dataUrl.substring(comma + 1));
        } catch (IllegalArgumentException e) {
            throw bad("사진 형식이 올바르지 않습니다.");
        }
        if (bytes.length > MAX_IMAGE_BYTES || !(isPng(bytes) || isWebp(bytes) || isJpeg(bytes))) {
            throw bad("사진 형식이 올바르지 않습니다.");
        }
        return bytes;
    }

    private static boolean isPng(byte[] b) {
        return b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G';
    }

    private static boolean isWebp(byte[] b) {
        return b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P';
    }

    private static boolean isJpeg(byte[] b) {
        return b.length > 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff;
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
