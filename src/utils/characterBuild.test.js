import { beforeAll, describe, expect, it } from 'vitest'
import { catalog } from '../config/catalog'
import { buildForCharacter } from './characterBuild'

const hero = { id: 'hero', name: '테스트', element: '기류' }
let n = 0
const echo = (cost, setId, mainLabel, subs, echoId = null) => ({
  key: `e${n++}`,
  cost,
  setId,
  echoId,
  main: { label: mainLabel, valueText: '1' },
  subStats: subs.map(([label, valueText]) => ({ label, valueText })),
})
const good = [['크리티컬%', '10.5%'], ['크리티컬 피해%', '21%']]
const ok = [['크리티컬%', '6.3%']]

beforeAll(() => {
  catalog.validOptions.hero = ['크리티컬%', '크리티컬 피해%', '공격력%', '기류 피해 보너스%']
  catalog.characterEchoSets.hero = { combos: [[{ setId: 'wind', pieceCount: 5 }]] }
  catalog.echoSetMainEchoes.wind = ['boss']
  catalog.mainEchoes.boss = { name: '보스', cost: 4 }
})

describe('캐릭터 추천 조합', () => {
  it('메인 에코를 고정하고 세트를 맞춰 점수가 가장 높은 5개를 고른다', () => {
    const items = [
      echo(4, 'wind', '크리티컬', ok, 'boss'),
      echo(4, 'wind', '크리티컬', good), // 점수는 더 높지만 메인 에코가 아님
      echo(3, 'wind', '기류 피해 보너스', good),
      echo(3, 'wind', '기류 피해 보너스', ok),
      echo(3, 'fire', '기류 피해 보너스', good), // 세트가 달라 빠져야 함(4-3-3-1-1이면 세트 5개를 못 맞춤)
      echo(1, 'wind', '공격력', good),
      echo(1, 'wind', '공격력', ok),
      echo(1, 'wind', '공격력', ok),
    ]
    const build = buildForCharacter(hero, items)
    expect(build.mainMissing).toBe(false)
    expect(build.setsMet).toBe(true)
    expect(build.picks[0].item.echoId).toBe('boss')
    expect(build.picks).toHaveLength(5)
    expect(build.picks.every((p) => p.item.setId === 'wind')).toBe(true)
  })

  it('메인 에코가 가방에 없으면 일반 에코로 채우고 없다고 알려 준다', () => {
    const items = [echo(4, 'wind', '크리티컬', good), echo(3, 'wind', '기류 피해 보너스', good), echo(3, 'wind', '기류 피해 보너스', ok), echo(1, 'wind', '공격력', ok), echo(1, 'wind', '공격력', ok)]
    const build = buildForCharacter(hero, items)
    expect(build.mainMissing).toBe(true)
    expect(build.mainEchoId).toBe('boss')
    expect(build.picks).toHaveLength(5)
  })

  it('속성이 다른 피해 보너스 메인은 쓰지 않는다', () => {
    const build = buildForCharacter(hero, [echo(3, 'wind', '용융 피해 보너스', good)])
    expect(build).toBeNull()
  })
})

describe('세트 직접 고르기', () => {
  it('먼저 고른 세트의 에코를 점수보다 우선해서 쓴다', () => {
    const items = [
      echo(4, 'fire', '크리티컬', good),
      echo(4, 'wind', '크리티컬', ok),
      echo(3, 'fire', '기류 피해 보너스', good),
      echo(3, 'wind', '기류 피해 보너스', ok),
    ]
    const build = buildForCharacter(hero, items, { setIds: ['wind', 'fire'] })
    const sets = build.picks.filter((p) => p.item).map((p) => p.item.setId)
    expect(sets.filter((s) => s === 'wind')).toHaveLength(2)
  })
})

describe('목표 스탯', () => {
  // 점수는 높지만 크리 피해가 없는 3코(critAtk)와, 점수는 낮지만 크리 피해가 붙은 3코(cd)
  const critAtk = [['크리티컬%', '10.5%'], ['공격력%', '11.6%']]
  const cd = [['크리티컬 피해%', '12.6%']]
  const bag = () => [
    echo(4, 'wind', '크리티컬', good, 'boss'), // 크리 피해 21%
    echo(3, 'wind', '기류 피해 보너스', critAtk),
    echo(3, 'wind', '기류 피해 보너스', critAtk),
    echo(3, 'wind', '기류 피해 보너스', cd),
    echo(3, 'wind', '기류 피해 보너스', cd),
    echo(1, 'wind', '공격력', ok),
    echo(1, 'wind', '공격력', ok),
  ]
  const cdOf = (build) => build.picks.reduce((sum, p) => sum + (p.item?.subStats ?? []).filter((s) => s.label === '크리티컬 피해%').reduce((a, s) => a + parseFloat(s.valueText), 0), 0)

  it('목표가 없으면 점수가 높은 에코를 고른다', () => {
    const build = buildForCharacter(hero, bag())
    expect(cdOf(build)).toBeCloseTo(21)
    expect(build.goal).toBeUndefined()
  })

  it('목표 크리 피해를 넘기려고 점수가 낮아도 크리 피해 에코를 쓴다', () => {
    const build = buildForCharacter(hero, bag(), { targets: { '크리티컬 피해': 40 } })
    expect(build.meets).toBe(true)
    expect(cdOf(build)).toBeCloseTo(46.2)
    expect(build.goal).toEqual([{ label: '크리티컬 피해', target: 40, value: expect.closeTo(46.2, 5) }])
    expect(build.setsMet).toBe(true)
  })

  it('목표를 넘을 수 없으면 가장 가까운 조합과 모자란 수치를 준다', () => {
    const build = buildForCharacter(hero, bag(), { targets: { '크리티컬 피해': 500 } })
    expect(build.meets).toBe(false)
    expect(build.goal[0].value).toBeCloseTo(46.2)
  })

  it('캐릭터 기본 스탯과 무기까지 더한 최종 수치로 본다', () => {
    const loadout = { baseStats: { critDmg: 150 }, weapon: { subStat: { category: '크리티컬 피해', value: 30 } }, weaponRank: 1, weaponBonusesAt: () => [] }
    const build = buildForCharacter(hero, bag(), { targets: { '크리티컬 피해': 220 }, loadout })
    // 150 + 30 + 에코 21 = 201 → 크리 피해 에코 2개(+25.2)를 써야 226.2로 넘음
    expect(build.meets).toBe(true)
    expect(build.goal[0].value).toBeCloseTo(226.2)
  })

  it('가방이 커도 금방 계산한다', () => {
    const labels = ['크리티컬%', '크리티컬 피해%', '공격력%', '기류 피해 보너스%', 'HP%', '방어력%']
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const big = []
    for (let i = 0; i < 400; i++) {
      const cost = [4, 3, 3, 1, 1][i % 5]
      const subs = labels
        .filter(() => rand() < 0.5)
        .slice(0, 5)
        .map((l) => [l, `${(6 + rand() * 15).toFixed(1)}%`])
      big.push(echo(cost, rand() < 0.6 ? 'wind' : 'fire', cost === 4 ? '크리티컬' : cost === 3 ? '기류 피해 보너스' : '공격력', subs, cost === 4 && i % 7 === 0 ? 'boss' : null))
    }
    const start = performance.now()
    const build = buildForCharacter(hero, big, { targets: { '크리티컬': 60, '크리티컬 피해': 90, '공명 효율': 10 } })
    expect(build).not.toBeNull()
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
