import { describe, expect, it } from 'vitest'
import { decodeCycle, encodeCycle, sharedFromHash } from './cycleShare'

const cycle = {
  id: 'cycle_1',
  title: '에데치 퀵스왑',
  team: ['aemeath', 'denia', 'chisa'],
  steps: [
    { type: 'char', id: 'chisa' },
    ...['E', 'Q', 'R', '평타'].map((key) => ({ type: 'key', key })),
    { type: 'char', id: 'aemeath' },
    ...['평타', '평타', '평타', '평꾹', 'Space', 'Shift'].map((key) => ({ type: 'key', key })),
    { type: 'char', id: 'old-member' }, // 파티에서 빠졌지만 사이클에 남은 캐릭터
    { type: 'key', key: 'E' },
  ],
  memo: '해방 후 바로 교체',
  updatedAt: 1,
}

describe('사이클 공유 링크', () => {
  it('주소용 문자열로 바꿨다가 그대로 되돌린다', async () => {
    const code = await encodeCycle(cycle)
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    const back = await decodeCycle(code)
    expect(back.title).toBe(cycle.title)
    expect(back.team).toEqual(cycle.team)
    expect(back.steps).toEqual(cycle.steps)
    expect(back.memo).toBe(cycle.memo)
    expect(back.id).not.toBe(cycle.id)
  })

  it('주소가 충분히 짧다', async () => {
    const long = { ...cycle, steps: Array.from({ length: 10 }, () => cycle.steps).flat() }
    expect((await encodeCycle(long)).length).toBeLessThan(300)
  })

  it('해시에서 값을 꺼내고, 망가진 값은 에러를 낸다', async () => {
    expect(sharedFromHash('#c=abc_-')).toBe('abc_-')
    expect(sharedFromHash('')).toBeNull()
    await expect(decodeCycle('not-a-cycle')).rejects.toThrow()
  })
})
