package com.wuwaecho.backend.ocrreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Base64;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class OcrReportControllerTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0};

    private final JdbcClient jdbc = mock(JdbcClient.class, RETURNS_DEEP_STUBS);
    private final OcrReportRateLimiter limiter = mock(OcrReportRateLimiter.class);
    private final OcrReportController controller = new OcrReportController(jdbc, limiter);

    private static JsonNode stats(String label) {
        return MAPPER.readTree("{\"cost\":\"4\",\"subStats\":[{\"label\":\"" + label + "\",\"valueText\":\"6.3%\"}]}");
    }

    private static String dataUrl(String type, byte[] bytes) {
        return "data:image/" + type + ";base64," + Base64.getEncoder().encodeToString(bytes);
    }

    private static OcrReportRequest request(String source, Map<String, String> images) {
        return new OcrReportRequest(source, stats("크리티컬"), stats("크리티컬 피해"), images);
    }

    private static HttpStatus statusOf(Runnable call) {
        try {
            call.run();
        } catch (ResponseStatusException e) {
            return HttpStatus.valueOf(e.getStatusCode().value());
        }
        return null;
    }

    @Test
    @DisplayName("올바른 신고는 횟수를 확인한 뒤 저장한다")
    void savesValidReport() {
        when(limiter.tryAcquire(anyString())).thenReturn(OcrReportRateLimiter.Result.OK);
        MockHttpServletRequest http = new MockHttpServletRequest();
        http.addHeader("X-Real-IP", "1.2.3.4");

        Map<String, Boolean> result = controller.create(request("build", Map.of("subStat", dataUrl("png", PNG))), http);

        assertThat(result).containsEntry("ok", true);
        verify(limiter).tryAcquire("1.2.3.4");
        verify(jdbc).sql(anyString());
    }

    @Test
    @DisplayName("하루 횟수를 넘으면 429, 횟수를 셀 수 없으면 503을 돌려주고 저장하지 않는다")
    void refusesWhenLimited() {
        MockHttpServletRequest http = new MockHttpServletRequest();
        when(limiter.tryAcquire(anyString())).thenReturn(OcrReportRateLimiter.Result.LIMITED);
        assertThat(statusOf(() -> controller.create(request("build", Map.of()), http))).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        when(limiter.tryAcquire(anyString())).thenReturn(OcrReportRateLimiter.Result.UNAVAILABLE);
        assertThat(statusOf(() -> controller.create(request("build", Map.of()), http))).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        verify(jdbc, never()).sql(anyString());
    }

    @Test
    @DisplayName("모르는 화면·사진 종류, 사진이 아닌 파일, 너무 큰 사진은 400으로 거절한다")
    void rejectsBadInput() {
        MockHttpServletRequest http = new MockHttpServletRequest();
        assertThat(statusOf(() -> controller.create(request("admin", Map.of()), http))).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(statusOf(() -> controller.create(request("build", Map.of("face", dataUrl("png", PNG))), http))).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(statusOf(() -> controller.create(request("build", Map.of("subStat", dataUrl("png", "hello world".getBytes()))), http))).isEqualTo(HttpStatus.BAD_REQUEST);
        byte[] big = new byte[OcrReportController.MAX_IMAGE_BYTES + 10];
        System.arraycopy(PNG, 0, big, 0, PNG.length);
        assertThat(statusOf(() -> controller.create(request("build", Map.of("subStat", dataUrl("png", big))), http))).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(statusOf(() -> controller.create(new OcrReportRequest("build", null, stats("x"), Map.of()), http))).isEqualTo(HttpStatus.BAD_REQUEST);
        verify(limiter, never()).tryAcquire(anyString());
    }

    @Test
    @DisplayName("data URL이 아니면 거절하고, png·webp·jpeg 머리는 받아들인다")
    void decodesOnlyImageDataUrls() {
        assertThatThrownBy(() -> OcrReportController.image("http://example.com/a.png")).isInstanceOf(ResponseStatusException.class);
        assertThat(OcrReportController.image(dataUrl("png", PNG))).isEqualTo(PNG);
        byte[] webp = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 0};
        assertThat(OcrReportController.image(dataUrl("webp", webp))).isEqualTo(webp);
        assertThat(OcrReportController.image(null)).isNull();
    }

    @Test
    @DisplayName("X-Real-IP가 없으면 연결한 주소를 쓴다")
    void fallsBackToRemoteAddr() {
        MockHttpServletRequest http = new MockHttpServletRequest();
        http.setRemoteAddr("9.9.9.9");
        assertThat(OcrReportController.clientIp(http)).isEqualTo("9.9.9.9");
    }
}
