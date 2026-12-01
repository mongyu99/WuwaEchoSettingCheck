import { describe, expect, it } from 'vitest'
import { buildStatsFromLines, snapSubStatsToCatalog } from './ocr'

const read = (text) =>
  snapSubStatsToCatalog(
    buildStatsFromLines(text.split('\n').map((t) => ({ text: t })))
      .stats.filter((s) => s.valueText),
  ).filter((s) => s.label && s.valueText)

describe('이름이 깨진 서브 옵션 줄', () => {
  it('크리티컬이 깨져 읽혀도 수치로 크리티컬을 찾는다 (가방 실제 OCR 결과)', () => {
    const stats = read(
      '※※ 크리티컬 피해 13.8%\n9 HP 430\nHe A2|EIY 8.1%\nQ 공명 해방 피해 보너스 8.6%\n(@ 공명 효율 7.6%',
    )
    expect(stats.map((s) => s.label)).toEqual(['크리티컬 피해%', 'HP', '크리티컬%', '공명 해방 피해 보너스%', '공명 효율%'])
  })

  it('HP가 숫자(@110)로 읽혀도 HP로 본다 (가방 실제 OCR 결과)', () => {
    const stats = read('(@) 공명 효율 8.4%\n\\ 크리티컬 8.1%\n공격력 10.9%\n※※ 크리티컬 피해 12.6%\n@110 9.4%')
    expect(stats.map((s) => s.label)).toEqual(['공명 효율%', '크리티컬%', '공격력%', '크리티컬 피해%', 'HP%'])
    expect(read('10 430').map((s) => s.label)).toEqual(['HP'])
  })

  it('수치가 한 옵션에만 있으면 그 옵션으로 본다', () => {
    expect(read('-32|E|H 7.5%').map((s) => s.label)).toEqual(['크리티컬%'])
  })

  it('수치가 여러 옵션에 겹치면 추정하지 않는다', () => {
    expect(read('EEE 7.9%')).toEqual([])
  })

  it('고정 수치는 추정하지 않는다', () => {
    expect(read('EEE 40')).toEqual([])
  })
})

describe('수치가 깨진 줄', () => {
  it('이름 뒤에 숫자를 붙여 주면 정상으로 읽힌다 (숫자 전용 재인식 결과를 합친 모양)', () => {
    expect(read('크리티컬 6.3%\n공격력 7.9%\nHP 360').map((s) => s.label)).toEqual(['크리티컬%', '공격력%', 'HP'])
  })
})

describe('피해 보너스 줄 이름이 깨졌을 때', () => {
  it('깨진 줄이 이미 나온 옵션과 겹치면 그 옵션으로 두지 않는다 (실시간 체크 실제 OCR 결과)', () => {
    const stats = read('HP 9.4%\n방어력 12.8%\n강공격 피해 보너스 10.9%\n일반 공격 피해 보너스 9.4%\n3 AZ 피해 보너스 7.9%')
    expect(stats.map((s) => s.label)).toEqual(['HP%', '방어력%', '강공격 피해 보너스%', '일반 공격 피해 보너스%'])
  })

  it('피해 보너스 4종 중 남은 게 하나면 그걸로 본다', () => {
    const stats = read('일반 공격 피해 보너스 9.4%\n강공격 피해 보너스 8.6%\n공명 스킬 피해 보너스 7.1%\nsat 피해 보너스 7.9%\nHP 10.1%')
    expect(stats.map((s) => s.label)).toEqual(['일반 공격 피해 보너스%', '강공격 피해 보너스%', '공명 스킬 피해 보너스%', '공명 해방 피해 보너스%', 'HP%'])
    expect(stats[3].valueText).toBe('7.9%')
  })

  it('앞에 "공명"이 읽히고 공명 쪽이 하나만 남았으면 그걸로 본다', () => {
    const stats = read('공명 스킬 피해 보너스 7.1%\n공명 AZ 피해 보너스 7.9%\nHP 10.1%')
    expect(stats[1].label).toBe('공명 해방 피해 보너스%')
  })
})

describe('같은 옵션으로 두 줄이 읽혔을 때', () => {
  it('글자가 같으면 수치가 실제로 있는 값인 줄을 남긴다 (실시간 체크 실제 OCR 결과)', () => {
    const stats = read('공격력 0\n공격력 50')
    expect(stats.map((s) => [s.label, s.valueText])).toEqual([['공격력', '50']])
  })
})

describe('코스트 읽기', () => {
  it('1·3·4가 아닌 숫자는 코스트로 쓰지 않는다', async () => {
    const { parseCost } = await import('./ocr')
    expect(parseCost('COST 3')).toBe('3')
    expect(parseCost('+25')).toBeNull()
    expect(parseCost('C0ST 2')).toBeNull()
  })

  it('예전에 잘못 저장된 코스트는 없는 것으로 보고 메인 스탯으로 다시 추론한다', async () => {
    const { getEchoCost } = await import('./ocr')
    expect(getEchoCost({ cost: '25', mainStats: [] })).toBeNull()
    expect(getEchoCost({ cost: '2', mainStats: [{ label: '회절 피해 보너스', valueText: '30%' }, { label: '공격력', valueText: '100' }] })).toBe('3')
    expect(getEchoCost({ cost: '4', mainStats: [] })).toBe('4')
  })
})
