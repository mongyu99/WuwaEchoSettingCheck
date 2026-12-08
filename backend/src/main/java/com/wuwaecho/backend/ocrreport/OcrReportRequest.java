package com.wuwaecho.backend.ocrreport;

import java.util.Map;
import tools.jackson.databind.JsonNode;

/**
 * 인식 오류 신고 한 건.
 *
 * @param source     어느 화면에서 보냈는지(build: 캐릭터 빌드 체크)
 * @param recognized 인식기가 읽은 값(코스트·메인·서브 옵션)
 * @param corrected  사용자가 고친 값(같은 모양)
 * @param images     잘라 낸 칸 사진. 키는 cost·mainStat·subStat, 값은 data URL(data:image/webp;base64,...)
 */
public record OcrReportRequest(String source, JsonNode recognized, JsonNode corrected, Map<String, String> images) {
}
