import { getEchoCost } from './ocr'

/**
 * 인식 오류 신고. 수정 화면에서 사용자가 인식 결과를 고쳤을 때, 동의를 받고
 * 잘라 둔 칸 사진(코스트·메인·서브)과 "인식된 값 / 고친 값"을 서버로 보냅니다.
 * 계정·캐릭터 같은 다른 정보는 넣지 않습니다.
 */

/** 신고 버튼을 보일지. 서버(app.ocr-report.enabled)를 켤 때 같이 true로 바꿉니다. */
export const OCR_REPORT_ENABLED = false

/** 비교·전송에 쓰는 에코 옵션 요약(코스트·메인·서브의 이름과 수치만). */
export function snapshotOf(echo) {
  const pick = (stats) => (stats ?? []).map((s) => ({ label: s.label ?? '', valueText: s.valueText ?? '' }))
  return { cost: String(getEchoCost(echo) ?? ''), mainStats: pick(echo.mainStats), subStats: pick(echo.subStats) }
}

/** 인식 직후 값과 지금 값이 다르면(사용자가 고쳤으면) true. */
export function isCorrected(echo) {
  return !!echo?.ocr && JSON.stringify(snapshotOf(echo)) !== JSON.stringify(echo.ocr)
}

/** 칸 사진(PNG Blob)을 webp data URL로 줄입니다(브라우저가 webp를 못 만들면 PNG 그대로). */
async function toDataUrl(blob) {
  const bmp = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d').drawImage(bmp, 0, 0)
  bmp.close?.()
  return canvas.toDataURL('image/webp', 0.9)
}

const IMAGE_KEYS = ['cost', 'mainStat', 'subStat']

/** 서버로 보낼 신고 내용을 만듭니다. */
export async function buildOcrReport(echo, source = 'build') {
  const images = {}
  for (const key of IMAGE_KEYS) {
    if (echo.crops?.[key]) images[key] = await toDataUrl(echo.crops[key])
  }
  return { source, recognized: echo.ocr, corrected: snapshotOf(echo), images }
}
