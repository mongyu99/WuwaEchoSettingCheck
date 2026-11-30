// 사이클을 주소(#c=…)에 담아 공유합니다. 서버에 저장하지 않고, 받은 사람 브라우저가 주소에서 바로 풀어 씁니다.
// 짧게 만들기: ① 키 이름을 한 글자로(평타→a, E→e …) ② 캐릭터 교체는 캐릭터 목록 번호 한 자리로
// ③ deflate 압축 ④ 주소에 넣을 수 있는 글자(base64url)로 바꿈. #(해시) 뒤라 서버로 안 가서 길이 제한·로그 걱정이 없습니다.
const VERSION = 1
const KEY_CODES = { 평타: 'a', 평꾹: 'b', E: 'e', Q: 'q', R: 'r', T: 't', Space: 's', Shift: 'h', 점프: 'j', 회피: 'd' }
const CODE_KEYS = Object.fromEntries(Object.entries(KEY_CODES).map(([k, v]) => [v, k]))
const MAX_IDS = 10 // 캐릭터 번호를 숫자 한 자리(0~9)로 씁니다.

export const SHARE_PARAM = 'c'

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream))
  return new Uint8Array(await out.arrayBuffer())
}

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const fromBase64Url = (text) => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0))
}

/** 사이클 → 주소에 넣을 짧은 문자열. */
export async function encodeCycle(cycle) {
  const team = (cycle.team ?? []).filter(Boolean)
  // 파티 + (파티에서 빠졌지만 사이클에 남아 있는) 캐릭터
  const ids = [...new Set([...team, ...cycle.steps.filter((s) => s.type === 'char').map((s) => s.id)])].slice(0, MAX_IDS)
  const steps = cycle.steps
    .map((s) => (s.type === 'char' ? String(ids.indexOf(s.id)) : KEY_CODES[s.key]))
    .filter((code) => code && code !== '-1')
    .join('')
  const payload = JSON.stringify([VERSION, cycle.title ?? '', ids, team.length, steps, cycle.memo ?? ''])
  return toBase64Url(await pipe(new TextEncoder().encode(payload), new CompressionStream('deflate-raw')))
}

/** 주소 문자열 → 사이클(새 id). 잘못된 문자열이면 에러를 던집니다. */
export async function decodeCycle(text) {
  const json = new TextDecoder().decode(await pipe(fromBase64Url(text), new DecompressionStream('deflate-raw')))
  const [version, title, ids, teamLength, steps, memo] = JSON.parse(json)
  if (version !== VERSION || !Array.isArray(ids) || typeof steps !== 'string') throw new Error('지원하지 않는 링크예요.')
  return {
    id: `cycle_${Date.now()}`,
    title: String(title).slice(0, 40),
    team: ids.slice(0, teamLength),
    steps: [...steps]
      .map((code) => (/\d/.test(code) ? (ids[Number(code)] ? { type: 'char', id: ids[Number(code)] } : null) : CODE_KEYS[code] ? { type: 'key', key: CODE_KEYS[code] } : null))
      .filter(Boolean),
    memo: String(memo ?? '').slice(0, 1000),
    updatedAt: Date.now(),
  }
}

/** 이 사이클을 여는 전체 주소. */
export const shareUrl = async (cycle) => `${window.location.origin}/cycle#${SHARE_PARAM}=${await encodeCycle(cycle)}`

/** 지금 주소의 #c= 값(없으면 null). */
export const sharedFromHash = (hash = window.location.hash) => new URLSearchParams(hash.replace(/^#/, '')).get(SHARE_PARAM)
