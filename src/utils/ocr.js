import { createWorker } from 'tesseract.js'
import { STAT_WEIGHTS } from './scoreCalculator'
import { MAIN_STAT_BONUS_NAMES } from '../config/mainStatBonusNames'
import { SUB_STAT_OPTIONS, SUB_STAT_NAMES, formatSubStatValue } from '../config/subStatOptions'

/**
 * 두 문자열 사이의 편집 거리(레벤슈타인 거리)를 계산합니다. OCR로 심하게 깨진 라벨을
 * 알려진 후보 목록과 근접 비교해서 보정하는 데 씁니다.
 */
function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) dp[i][0] = i
  for (let j = 0; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1])
    }
  }
  return dp[a.length][b.length]
}

/** label과 가장 가까운 후보를 찾되, 후보 길이에 비해 너무 많이 다르면 매칭하지 않습니다. */
export function closestMatch(label, candidates) {
  const stripped = label.replace(/\s+/g, '')
  let best = null
  let bestDist = Infinity
  for (const cand of candidates) {
    const candStripped = cand.replace(/\s+/g, '')
    const dist = levenshtein(stripped, candStripped)
    const threshold = Math.max(2, Math.ceil(candStripped.length * 0.4))
    if (dist <= threshold && dist < bestDist) {
      bestDist = dist
      best = cand
    }
  }
  return best
}

/**
 * 메인 스탯은 항상 2줄입니다: 첫 줄은 코스트 보너스(15가지 중 하나), 둘째 줄은 실제
 * 주스탯인데 코스트 3 메아리 기준으로는 공격력 아니면 HP뿐입니다. 이 규칙을 이용해 OCR로
 * 깨진 라벨을 보정합니다.
 */
export function normalizeMainStats(mainStats) {
  return mainStats.map((s, idx) => {
    if (idx === 0) {
      const matched = closestMatch(s.label, MAIN_STAT_BONUS_NAMES)
      return matched ? { ...s, label: matched } : s
    }
    if (idx === 1) {
      const isAttack = closestMatch(s.label, ['공격력']) !== null
      return { ...s, label: isAttack ? '공격력' : 'HP' }
    }
    return s
  })
}

/**
 * 이름이 깨져 못 읽은 줄(예: "크리티컬"이 "He A2|EIY"로 읽힘)을 수치로 추정합니다.
 * % 옵션은 단계값이 옵션마다 거의 겹치지 않아서, 수치가 딱 맞는 옵션이 하나뿐이면 그 옵션입니다.
 * 크리티컬 8.1%는 방어력% 8.1%와 겹치는데, 실제로 깨지는 건 거의 항상 "크리티컬" 글자라(샘플 기준) 크리티컬로 봅니다.
 * 고정 수치(HP·공격력·방어력)는 서로 많이 겹쳐서 추정하지 않습니다.
 */
function guessLabelFromValue(valueText, used) {
  if (!valueText.includes('%')) return ''
  const value = parseFloat(valueText)
  if (Number.isNaN(value)) return ''
  const candidates = SUB_STAT_NAMES.filter(
    (n) => n.endsWith('%') && !used.has(n) && SUB_STAT_OPTIONS[n].some((v) => Math.abs(v - value) < 0.05),
  )
  if (candidates.length === 1) return candidates[0]
  if (candidates.includes('크리티컬%')) return '크리티컬%'
  return ''
}

const DAMAGE_BONUS_LABELS = ['일반 공격 피해 보너스%', '강공격 피해 보너스%', '공명 스킬 피해 보너스%', '공명 해방 피해 보너스%']

/**
 * 부옵션은 이제 자유 입력이 아니라 정해진 목록에서 클릭으로 고르는 방식입니다. OCR로 읽은
 * 라벨/값을 카탈로그(SUB_STAT_OPTIONS)에서 가장 가까운 조합으로 스냅합니다. 확신이 안 서면
 * (매칭 실패) 빈 값으로 두어 사용자가 드롭다운에서 직접 고르게 합니다.
 */
export function snapSubStatsToCatalog(subStats) {
  const matchLabel = (s) => {
    const isPercent = s.valueText.includes('%')
    let base = s.label.replace(/%/g, '').trim()
    // 하트 아이콘 + "HP"가 "10", "@110"처럼 숫자로 읽히는 경우가 반복돼서(가방 샘플) HP로 봅니다.
    if (/^[^가-힣A-Za-z]*[1lI|][0oO]$/.test(base.replace(/\s+/g, ''))) base = 'HP'
    const pool = SUB_STAT_NAMES.filter((n) => n.endsWith('%') === isPercent)
    const poolBase = pool.map((n) => n.replace(/%$/, ''))
    const matchedBase = closestMatch(base, poolBase)
    if (!matchedBase) return { label: '', dist: Infinity }
    return { label: pool[poolBase.indexOf(matchedBase)], dist: levenshtein(base.replace(/\s+/g, ''), matchedBase.replace(/\s+/g, '')) }
  }
  const matches = subStats.map(matchLabel)
  // 한 에코에 같은 서브 옵션은 두 번 나오지 않습니다. 두 줄이 같은 옵션으로 읽히면(예: 깨진 "AZ 피해 보너스"가 강공격으로)
  // 글자가 더 가까운 줄만 그 옵션으로 두고, 나머지 줄은 아래에서 다시 정합니다.
  // 글자 거리가 같으면 수치가 그 옵션에 실제로 있는 값인 줄(예: "공격력 50" > "공격력 0")을, 그것도 같으면 위 줄을 남깁니다.
  const validValue = (i) => {
    const v = parseFloat(subStats[i].valueText)
    return (SUB_STAT_OPTIONS[matches[i].label] ?? []).some((o) => Math.abs(o - v) < 0.05) ? 0 : 1
  }
  const rank = (i) => [matches[i].dist, validValue(i), i]
  const before = (j, i) => {
    const [a, b] = [rank(j), rank(i)]
    return a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]
  }
  const labels = matches.map(({ label }, i) => (label && matches.some((m, j) => j !== i && m.label === label && before(j, i)) ? '' : label))
  // "○○ 피해 보너스"인데 앞 글자가 깨져 못 읽은 줄: 피해 보너스 4종 중 아직 안 나온 것이 하나뿐이면 그걸로 봅니다.
  // (공명 해방은 줄 배경이 밝게 강조될 때 "AZ", "sat"처럼 자주 깨집니다.) 앞에 "공명"이 읽혔으면 공명 스킬/해방으로 좁힙니다.
  for (let i = 0; i < subStats.length; i++) {
    if (labels[i]) continue
    const text = `${subStats[i].raw ?? ''} ${subStats[i].label}`.replace(/\s+/g, '')
    if (!/피해보너?|해보너스/.test(text) || !subStats[i].valueText.includes('%')) continue
    let candidates = DAMAGE_BONUS_LABELS.filter((l) => !labels.includes(l))
    if (candidates.length > 1 && /공명|명/.test(text)) candidates = candidates.filter((l) => l.startsWith('공명'))
    if (candidates.length === 1) labels[i] = candidates[0]
  }
  // 이미 읽힌 옵션은 아래 수치 기반 추정 후보에서 뺍니다.
  const used = new Set(labels.filter(Boolean))
  return subStats.map((s, i) => {
    const label = labels[i] || guessLabelFromValue(s.valueText, used)

    if (!label) {
      return { ...s, label: '', valueText: '' }
    }

    let rawNum = parseFloat(s.valueText)
    const options = SUB_STAT_OPTIONS[label]
    // 앞자리 "1"이 빠지는 경우가 있어서(11.6% → "1.6%") 그대로는 없는 값인데 앞에 1을 붙이면 딱 맞는 값이면 그걸로 봅니다.
    // (예전엔 가장 가까운 6.4%로 맞춰 버렸음)
    if (!Number.isNaN(rawNum) && !options.some((v) => Math.abs(v - rawNum) < 1e-9)) {
      const withOne = parseFloat(`1${String(s.valueText).replace(/[^0-9.]/g, '')}`)
      if (options.some((v) => Math.abs(v - withOne) < 1e-9)) rawNum = withOne
    }
    let nearest = options[0]
    if (!Number.isNaN(rawNum)) {
      let bestDiff = Math.abs(options[0] - rawNum)
      for (const v of options) {
        const diff = Math.abs(v - rawNum)
        if (diff < bestDiff) {
          bestDiff = diff
          nearest = v
        }
      }
    }

    return { ...s, label, valueText: formatSubStatValue(label, nearest) }
  })
}

/**
 * 알려진 스탯명(STAT_WEIGHTS)의 공백을 제거한 형태 -> 정식 표기 매핑.
 * OCR마다 띄어쓰기가 들쭉날쭉("공명효율" vs "공명 효율")한 걸 정식 표기로 맞춥니다.
 */
const CANONICAL_LABELS = Object.keys(STAT_WEIGHTS).reduce((acc, key) => {
  acc[key.replace(/\s+/g, '')] = key
  return acc
}, {})

function normalizeLabelSpacing(label) {
  const stripped = label.replace(/\s+/g, '')
  return CANONICAL_LABELS[stripped] ?? label
}

/**
 * 한글/영어/숫자와 최소한의 기호(%, ., -, /, 공백)만 남기고
 * 아이콘이 잘못 인식되어 섞여 들어온 특수문자를 전부 제거합니다.
 */
function sanitizeText(str) {
  return str
    .replace(/[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ%.\-/\s]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

const NUMERIC_TOKEN = /^[+-]?\d+(?:\.\d+)?%?$/
const SINGLE_LATIN_LETTER = /^[A-Za-z]$/
const HAS_ALNUM_OR_HANGUL = /[0-9A-Za-z가-힣]/

/**
 * 한 줄을 토큰 단위로 나눠, 아이콘이 문자로 잘못 인식된 흔적(낱개 영문자, 의미 없는
 * 기호 조각 등)을 제거합니다. 예: "-. 공격력" -> "공격력", "HP i" -> "HP"
 */
function cleanLine(line) {
  const tokens = sanitizeText(line).split(' ').filter(Boolean)
  const kept = tokens.filter((tok) => {
    if (NUMERIC_TOKEN.test(tok)) return true
    if (SINGLE_LATIN_LETTER.test(tok)) return false
    if (!HAS_ALNUM_OR_HANGUL.test(tok)) return false
    return true
  })
  return kept.join(' ')
}

/**
 * OCR이 라벨과 수치를 서로 다른 줄로 쪼개 인식했을 때(예: "HP" 다음 줄에 "112"만
 * 단독으로 잡히는 경우), 숫자만 있는 줄을 바로 앞의 라벨 줄에 붙여 하나의 스탯으로
 * 합칩니다.
 */
function mergeOrphanValues(lines) {
  const merged = []
  for (const line of lines) {
    const isNumericOnly = NUMERIC_TOKEN.test(line)
    const prev = merged[merged.length - 1]
    if (isNumericOnly && prev && !/\d/.test(prev)) {
      merged[merged.length - 1] = `${prev} ${line}`
      continue
    }
    merged.push(line)
  }
  return merged
}

const STAT_LINE_PATTERN = /^(.+?)\s+([+-]?\d+(?:\.\d+)?)\s*(%?)$/

/**
 * 이 게임의 서브/메인 스탯은 규칙이 명확합니다: %가 붙는 값은 항상 소수점 한 자리까지
 * 표기됩니다(예: 7.1%). 반대로 소수점이 있는 값은 예외 없이 % 값입니다. 이 규칙을 이용해
 * OCR이 소수점이나 %를 놓친 경우를 보정합니다.
 * - 소수점이 찍혀 있으면(예: "12.6") %가 안 읽혔어도 무조건 % 값으로 처리
 * - %는 읽혔는데 소수점이 없으면(예: "71%") 마지막 한 자리를 소수점으로 보정 (71 -> 7.1)
 *
 * 값은 숫자+플래그가 아니라 화면/입력창에 그대로 넣는 문자열(valueText)로 반환합니다.
 * 사용자가 "%"를 직접 붙이거나 지울 수 있어야 하기 때문입니다.
 */
function parseSingleStat(cleanText, id) {
  const match = cleanText.match(STAT_LINE_PATTERN)
  if (match) {
    const [, rawLabel, rawValue, percentSign] = match
    const hasDecimalPoint = rawValue.includes('.')
    let value = parseFloat(rawValue)
    let isPercent = percentSign === '%'

    if (hasDecimalPoint) {
      isPercent = true
    } else if (isPercent && value >= 10) {
      value = value / 10
    }

    return {
      id,
      label: normalizeLabelSpacing(rawLabel.trim()),
      valueText: isPercent ? `${value}%` : `${value}`,
      raw: cleanText,
    }
  }
  return { id, label: normalizeLabelSpacing(cleanText), valueText: '', raw: cleanText }
}

/**
 * 크롭된 이미지(Blob 또는 dataURL)에서 텍스트와 줄 단위 위치 정보를 추출합니다.
 * @param {string|Blob} image - 인식할 이미지
 * @param {(progress: number) => void} onProgress - 0~1 진행률 콜백
 * @returns {Promise<{text: string, lines: {text: string, bbox: object}[]}>}
 */
export async function recognizeRegion(image, onProgress) {
  const worker = await createWorker('kor+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) {
        onProgress(m.progress)
      }
    },
  })

  try {
    const { data } = await worker.recognize(image)
    const lines = (data.lines ?? []).map((l) => ({ text: l.text, bbox: l.bbox }))
    return { text: data.text, lines }
  } finally {
    await worker.terminate()
  }
}

/** 연속으로 인식할 때 쓰는 세션입니다. 워커를 매번 새로 띄우지 않아 훨씬 빠릅니다. */
export function createOcrSession() {
  const workerPromise = createWorker('kor+eng', 1)
  return {
    async recognize(image) {
      const worker = await workerPromise
      const { data } = await worker.recognize(image)
      return { text: data.text, lines: (data.lines ?? []).map((l) => ({ text: l.text, bbox: l.bbox })) }
    },
    /** 숫자·소수점·%만 읽습니다(수치 칸이 글자로 깨져 읽혔을 때 다시 읽는 용도). 끝나면 원래대로 돌려 둡니다. */
    async recognizeDigits(image) {
      const worker = await workerPromise
      await worker.setParameters({ tessedit_char_whitelist: '0123456789.%' })
      try {
        const { data } = await worker.recognize(image)
        return { text: data.text, lines: (data.lines ?? []).map((l) => ({ text: l.text, bbox: l.bbox })) }
      } finally {
        await worker.setParameters({ tessedit_char_whitelist: '' })
      }
    },
    async terminate() {
      const worker = await workerPromise
      await worker.terminate()
    },
  }
}

/**
 * OCR 작업자(worker) 여러 개를 두고 동시에 읽습니다. 한 화면에서 여러 영역(서브·메인·이름)을 읽을 때
 * 하나씩 차례로 읽는 것보다 빠릅니다. 쉬는 작업자에게 먼저 일을 줍니다.
 */
export function createOcrPool(size = 3) {
  const sessions = Array.from({ length: size }, () => createOcrSession())
  const idle = [...sessions]
  const waiting = []
  const acquire = () => (idle.length ? Promise.resolve(idle.pop()) : new Promise((resolve) => waiting.push(resolve)))
  const release = (session) => (waiting.length ? waiting.shift()(session) : idle.push(session))
  return {
    async recognize(image) {
      const session = await acquire()
      try {
        return await session.recognize(image)
      } finally {
        release(session)
      }
    },
    terminate: () => Promise.all(sessions.map((s) => s.terminate())),
  }
}

/** 기존 호출부와의 호환을 위한 텍스트 전용 버전 */
export async function extractText(image, onProgress) {
  const { text } = await recognizeRegion(image, onProgress)
  return text
}

/**
 * OCR 원문(텍스트만)에서 "스탯명 + 수치" 패턴을 파싱합니다. 메인 스탯처럼
 * 줄 위치(bbox)가 필요 없는 경우에 사용합니다. %가 붙어있으면 isPercent: true로
 * 표시되어 화면에도 %가 그대로 유지됩니다.
 */
// 에코 코스트는 1/3/4 셋 중 하나뿐입니다. 코스트 배지 주변 아이콘이 잡음으로 잡혀 엉뚱한
// 숫자가 먼저 매치되는 경우가 있어서, 여러 숫자가 잡히면 실제 코스트 값과 일치하는 걸
// 우선합니다.
const VALID_ECHO_COSTS = ['1', '3', '4']

/** "COST 3" 같은 코스트 영역 원문에서 숫자만 뽑아냅니다. 못 찾으면 null. */
export function parseCost(rawText) {
  const digits = rawText.match(/\d+/g) ?? []
  // 1·3·4가 아닌 숫자(예: "+25"의 25)는 코스트로 쓰지 않습니다. 쓰면 화면에는 COST 1처럼 보이는데
  // 메인 스탯 칸이 비고, 다른 에코의 코스트 선택까지 막혔습니다. 못 찾으면 비워 두고 사용자가 고르게 합니다.
  return digits.find((d) => VALID_ECHO_COSTS.includes(d)) ?? null
}

/**
 * 코스트 배지 OCR이 3코스트에서 특히 자주 틀려서, 메인 스탯 중 "공격력"이 플랫(%아님)으로 100
 * 근처면 3코스트로 간주하는 보정입니다(3코스트 에코에서만 나오는 값이라고 확인됨). 순서(2번째
 * 줄이어야 한다는 가정)에 기대지 않고 배열 전체에서 찾아서, OCR이 줄 순서를 바꿔 읽어도 잡습니다.
 */
export function inferCostFromMainStats(mainStats) {
  const flatAtk = (mainStats ?? []).find(
    (s) => s?.label === '공격력' && s.valueText && !s.valueText.includes('%'),
  )
  if (!flatAtk) return null
  const value = parseFloat(flatAtk.valueText)
  if (!Number.isNaN(value) && Math.abs(value - 100) <= 3) return '3'
  return null
}

/**
 * echo.cost가 없거나(과거에 캡처된 데이터 등) OCR이 놓친 경우에도, 메인 스탯만 있으면 그때그때
 * 다시 추론해서 보여줍니다 — 캡처를 다시 안 해도 화면에서 바로 보정됩니다.
 */
export function getEchoCost(echo) {
  if (!echo) return null
  // 예전에 잘못 저장된 코스트(1·3·4가 아닌 값)는 없는 것으로 봅니다.
  const cost = VALID_ECHO_COSTS.includes(String(echo.cost)) ? String(echo.cost) : null
  return cost ?? inferCostFromMainStats(echo.mainStats ?? [])
}

export function parseStatLines(rawText) {
  const cleaned = rawText.split('\n').map(cleanLine).filter(Boolean)
  const merged = mergeOrphanValues(cleaned)
  return merged.map((line, idx) => parseSingleStat(line, `stat-${idx}`))
}

/**
 * Tesseract의 줄 단위 결과(lines, bbox 포함)를 받아 스탯으로 파싱하면서,
 * 하이라이트 판별에 쓸 수 있도록 파싱에 실제로 사용된 원본 줄(kept, bbox 포함)도
 * 함께 반환합니다. stats와 kept는 인덱스가 항상 1:1로 대응합니다. 라벨과 수치가
 * 서로 다른 줄로 인식된 경우 앞 줄의 bbox를 그대로 사용합니다.
 */
export function buildStatsFromLines(lineObjs) {
  const cleaned = lineObjs
    .map((l) => ({ text: cleanLine(l.text), bbox: l.bbox }))
    .filter((l) => l.text)

  const merged = []
  for (const l of cleaned) {
    const isNumericOnly = NUMERIC_TOKEN.test(l.text)
    const prev = merged[merged.length - 1]
    if (isNumericOnly && prev && !/\d/.test(prev.text)) {
      prev.text = `${prev.text} ${l.text}`
      continue
    }
    // 강조된(배경이 밝은) 줄은 수치가 먼저 읽히기도 합니다("8.6%" 다음 줄 "+ 공격력"). 이름 없는 수치 줄 바로 뒤에
    // 숫자 없는 줄이 오면 둘을 "이름 수치" 한 줄로 합칩니다.
    if (!isNumericOnly && prev?.numericOnly && !/\d/.test(l.text)) {
      prev.text = `${l.text} ${prev.text}`
      prev.numericOnly = false
      continue
    }
    if (isNumericOnly) {
      merged.push({ ...l, numericOnly: true })
      continue
    }
    merged.push({ ...l })
  }

  const stats = merged.map((l, idx) => parseSingleStat(l.text, `stat-${idx}`))
  return { stats, kept: merged }
}
