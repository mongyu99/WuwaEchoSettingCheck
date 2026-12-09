import { describe, expect, it } from 'vitest'
import { isCorrected, snapshotOf } from './ocrReport'

const echo = (sub = '6.3%') => ({
  cost: '4',
  mainStats: [{ id: 'm1', label: '크리티컬', valueText: '22%' }],
  subStats: [{ id: 's1', label: '크리티컬', valueText: sub, raw: 'OCR 원문' }],
})

describe('snapshotOf', () => {
  it('코스트와 옵션 이름·수치만 남긴다', () => {
    expect(snapshotOf(echo())).toEqual({
      cost: '4',
      mainStats: [{ label: '크리티컬', valueText: '22%' }],
      subStats: [{ label: '크리티컬', valueText: '6.3%' }],
    })
  })
})

describe('isCorrected', () => {
  it('인식 직후와 같으면 false, 고쳤으면 true', () => {
    const recognized = { ...echo(), ocr: snapshotOf(echo()) }
    expect(isCorrected(recognized)).toBe(false)
    expect(isCorrected({ ...echo('8.1%'), ocr: recognized.ocr })).toBe(true)
  })
  it('인식 기록이 없으면(예전 데이터) false', () => {
    expect(isCorrected(echo())).toBe(false)
  })
})
