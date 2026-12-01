import { SUB_STAT_OPTIONS, SUB_STAT_NAMES, formatSubStatValue } from '../config/subStatOptions'
import { MAIN_STAT_VALUES, applyCostToMainStats } from '../config/echoMainStats'
import { getEchoCost } from '../utils/ocr'
import './EchoPanel.css'

const ECHO_COSTS = ['1', '3', '4']

export default function EchoPanel({
  echo,
  index,
  onUpdateSubStats,
  onUpdateMainStats,
  highlightIncomplete,
  validLabels,
  suggestedStats,
  blinkLabel,
  blinkValue,
  blinkToken,
  onRetake,
  onUpdateCost,
  costLimitLeft,
}) {
  const cost = getEchoCost(echo)
  const mainOptions = Object.keys(MAIN_STAT_VALUES[cost] ?? {})
  const updateMainLabel = (label) => {
    onUpdateMainStats(echo.id, applyCostToMainStats(echo.mainStats, cost, label))
  }

  const updateSubLabel = (id, label) => {
    onUpdateSubStats(
      echo.id,
      echo.subStats.map((s) => (s.id === id ? { ...s, label, valueText: '' } : s)),
    )
  }
  const updateSubValue = (id, valueText) => {
    onUpdateSubStats(echo.id, echo.subStats.map((s) => (s.id === id ? { ...s, valueText } : s)))
  }
  const removeSub = (id) => {
    onUpdateSubStats(echo.id, echo.subStats.filter((s) => s.id !== id))
  }
  const addSub = () => {
    if (echo.subStats.length >= 5) return
    onUpdateSubStats(echo.id, [...echo.subStats, { id: `stat-${Date.now()}`, label: '', valueText: '' }])
  }

  return (
    <article className="echo-panel">
      <header className="echo-panel__header">
        <span className="echo-panel__badge">에코 {index + 1}</span>
        {onUpdateCost ? (
          <select
            className={`echo-panel__cost echo-panel__cost-select ${highlightIncomplete && !getEchoCost(echo) ? 'echo-panel__sub-row--incomplete' : ''}`}
            aria-label="에코 코스트"
            value={getEchoCost(echo) ?? ''}
            onChange={(e) => onUpdateCost(echo.id, e.target.value)}
          >
            <option value="" disabled hidden>COST 선택</option>
            {ECHO_COSTS.map((cost) => (
              // 합계 12를 넘는 코스트도 고를 수 있게 둡니다(다른 에코 코스트가 잘못 읽혔으면 이 칸부터 못 고쳐서). 넘으면 완료할 때 안내합니다.
              <option key={cost} value={cost}>
                COST {cost}
                {Number(cost) > costLimitLeft ? ' (합계 초과)' : ''}
              </option>
            ))}
          </select>
        ) : (
          getEchoCost(echo) && <span className="echo-panel__cost">COST {getEchoCost(echo)}</span>
        )}
        {onRetake && (
          <button type="button" className="btn btn--ghost echo-panel__retake" onClick={onRetake}>
            재촬영
          </button>
        )}
      </header>

      {echo.failed && <p className="echo-panel__failed">이 사진은 인식에 실패했어요. 값을 직접 선택해주세요.</p>}

      <section className="echo-panel__block echo-panel__block--main">
        <h3>메인 스탯</h3>
        <ul>
          {mainOptions.length === 0 && <li className="echo-panel__empty">코스트를 먼저 선택해 주세요.</li>}
          {mainOptions.length > 0 && (
            <>
              <li className="echo-panel__main-row">
                <select
                  className={highlightIncomplete && !echo.mainStats[0]?.label ? 'echo-panel__sub-row--incomplete' : ''}
                  value={echo.mainStats[0]?.label ?? ''}
                  onChange={(e) => updateMainLabel(e.target.value)}
                >
                  <option value="" disabled hidden>스탯 선택</option>
                  {mainOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <input type="text" value={echo.mainStats[0]?.valueText ?? ''} readOnly tabIndex={-1} aria-label="메인 스탯 수치" />
              </li>
              <li className="echo-panel__main-row">
                <input type="text" className="echo-panel__fixed-label" value={echo.mainStats[1]?.label ?? ''} readOnly tabIndex={-1} aria-label="고정 스탯" />
                <input type="text" value={echo.mainStats[1]?.valueText ?? ''} readOnly tabIndex={-1} aria-label="고정 스탯 수치" />
              </li>
            </>
          )}
        </ul>
      </section>

      <section className="echo-panel__block echo-panel__block--sub">
        <h3>서브 스탯 <span className="echo-panel__count">{echo.subStats.length}/5</span></h3>
        <ul>
          {echo.subStats.length === 0 && <li className="echo-panel__empty">서브 스탯 없음</li>}
          {echo.subStats.map((s) => {
            const usedLabels = echo.subStats.map((o) => o.label).filter(Boolean)
            const options = SUB_STAT_NAMES.filter((name) => name === s.label || !usedLabels.includes(name))
            const labelIncomplete = highlightIncomplete && !s.label
            const valueIncomplete = highlightIncomplete && !!s.label && !s.valueText
            const isValidOption = s.label && validLabels?.includes(s.label)
            const isFlatValid = isValidOption && s.valueText && !s.valueText.includes('%')
            // 계산기가 추천한 "그 당시 상태"(라벨+수치)와 지금이 여전히 같을 때만 하늘색으로 표시합니다.
            // 라벨이든 수치든 사용자가 바꾸면 더 이상 추천 대상이 아니므로 자동으로 색이 풀립니다.
            const isSuggested =
              s.label && s.valueText && suggestedStats?.some((sug) => sug.label === s.label && sug.value === s.valueText)
            // 계산기 추천을 클릭한 직후, 그 자리를 잠깐 깜빡여서 어디로 이동했는지 알려줍니다. 같은
            // 자리가 다시 깜빡여도 재생되도록 key에 blinkToken을 섞어 그 순간 다시 마운트시킵니다.
            const isBlinking = blinkLabel && s.label === blinkLabel && s.valueText === blinkValue
            return (
              <li
                key={isBlinking ? `${s.id}-blink-${blinkToken}` : s.id}
                className={`echo-panel__sub-row ${s.highlighted ? 'echo-panel__sub-row--highlight' : ''} ${isValidOption ? (isFlatValid ? 'echo-panel__sub-row--valid-flat' : 'echo-panel__sub-row--valid') : ''} ${isSuggested ? 'echo-panel__sub-row--suggested' : ''} ${isBlinking ? 'echo-panel__sub-row--blink' : ''}`}
              >
                <select
                  className={labelIncomplete ? 'echo-panel__sub-row--incomplete' : ''}
                  value={s.label}
                  onChange={(e) => updateSubLabel(s.id, e.target.value)}
                >
                  {/* 새로 추가된 자리에서만 보이는 안내용 자리표시자로, 한 번 스탯을 고르면 다시
                      선택할 수 없도록 목록에서 빼둡니다(disabled+hidden). */}
                  <option value="" disabled hidden>스탯 선택</option>
                  {options.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <select
                  className={valueIncomplete ? 'echo-panel__sub-row--incomplete' : ''}
                  value={s.valueText}
                  onChange={(e) => updateSubValue(s.id, e.target.value)}
                  disabled={!s.label}
                >
                  <option value="">수치</option>
                  {s.label && SUB_STAT_OPTIONS[s.label].map((num) => {
                    const text = formatSubStatValue(s.label, num)
                    return <option key={text} value={text}>{text}</option>
                  })}
                </select>
                <button onClick={() => removeSub(s.id)} aria-label="서브 스탯 삭제">×</button>
              </li>
            )
          })}
        </ul>
        {echo.subStats.length < 5 && (
          <button className="echo-panel__add" onClick={addSub}>+ 서브 스탯 추가</button>
        )}
      </section>
    </article>
  )
}
