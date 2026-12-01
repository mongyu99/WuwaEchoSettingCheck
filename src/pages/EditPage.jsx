import { useEffect, useState } from 'react'
import EchoPanel from '../components/EchoPanel'
import { getEchoCost } from '../utils/ocr'
import ConfirmDialog from '../components/ConfirmDialog'
import './EditPage.css'

function hasIncompleteStat(echoes) {
  return echoes.some((echo) => echo.subStats.some((s) => !s.label || !s.valueText))
}

// 메인 스탯이나 코스트를 못 읽은 에코(몇 번째인지). 그대로 넘기면 저장할 때 빠져 버려서, 먼저 채우게 안내합니다.
const missingMainNumbers = (echoes) =>
  echoes.map((echo, i) => (!echo.mainStats?.[0]?.label || !getEchoCost(echo) ? i + 1 : null)).filter(Boolean)

export default function EditPage({ echoes, onUpdateSubStats, onUpdateMainStats, onUpdateCost, onReplaceOne, onReRecognize, replacingId, onProceedToStats, onGoToCharacters }) {
  const [highlightIncomplete, setHighlightIncomplete] = useState(false)
  const [fewEchoesOpen, setFewEchoesOpen] = useState(false)
  // 오른쪽 아래 알림. 누를 때마다 숫자를 바꿔서, 이미 떠 있어도 다시 4초를 셉니다.
  const [toastKey, setToastKey] = useState(0)
  const [toastText, setToastText] = useState('')

  useEffect(() => {
    if (!toastKey) return
    const timer = setTimeout(() => setToastKey(0), 4000)
    return () => clearTimeout(timer)
  }, [toastKey])

  const handleProceedClick = () => {
    const missingMain = missingMainNumbers(echoes)
    if (missingMain.length > 0) {
      setHighlightIncomplete(true)
      setToastText(`에코 ${missingMain.join(', ')}의 코스트·메인 스탯을 읽지 못했어요. 빨간색 테두리로 표시된 칸을 직접 골라 주세요.`)
      setToastKey(Date.now())
      return
    }
    const totalCost = echoes.reduce((sum, e) => sum + (Number(getEchoCost(e)) || 0), 0)
    if (totalCost > 12) {
      setToastText(`코스트 합계가 ${totalCost}이에요(최대 12). 잘못 읽힌 에코의 코스트를 고쳐 주세요.`)
      setToastKey(Date.now())
      return
    }
    if (hasIncompleteStat(echoes)) {
      setHighlightIncomplete(true)
      setToastText('스탯명이나 수치를 고르지 않은 서브 스탯이 있어요. 빨간색 테두리로 표시된 칸을 채워주세요.')
      setToastKey(Date.now())
      return
    }
    setHighlightIncomplete(false)
    if (echoes.length < 5) {
      setFewEchoesOpen(true)
      return
    }
    onProceedToStats()
  }

  return (
    <section className="edit-page">
      <header className="edit-page__head">
        <div className="edit-page__head-top">
          <span className="uploader__eyebrow">수정</span>
          <button className="capture-page__back capture-page__back--nav" onClick={onGoToCharacters}>
            ← 캐릭터 선택으로
          </button>
        </div>
        <h2>인식된 스탯을 확인·수정하세요</h2>
      </header>

      <div className="echo-list">
        {echoes.map((echo, idx) => (
          <div className="echo-row" key={echo.id}>
            <label
              className={`echo-row__thumb-wrap ${replacingId === echo.id ? 'echo-row__thumb-wrap--busy' : ''}`}
              onDrop={(e) => {
                e.preventDefault()
                const file = e.dataTransfer.files?.[0]
                if (file) onReplaceOne(echo.id, file)
              }}
              onDragOver={(e) => e.preventDefault()}
            >
              {echo.previewUrl ? (
                <img className="echo-row__thumb" src={echo.previewUrl} alt={`에코 ${idx + 1} 스캔 영역`} />
              ) : (
                <div className="echo-row__thumb echo-row__thumb--empty">사진 없음</div>
              )}
              <span className="echo-row__replace">
                {replacingId === echo.id ? '교체 중…' : '사진 교체 (클릭 또는 드래그)'}
              </span>
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={replacingId !== null}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) onReplaceOne(echo.id, file)
                  e.target.value = ''
                }}
              />
              {echo.crops && (
                <button
                  type="button"
                  className="btn btn--ghost echo-row__recognize"
                  disabled={replacingId !== null}
                  onClick={(e) => {
                    // label 안이라 막지 않으면 파일 선택 창이 함께 열립니다.
                    e.preventDefault()
                    onReRecognize(echo.id)
                  }}
                >
                  재인식
                </button>
              )}
            </label>
            <EchoPanel
              echo={echo}
              index={idx}
              onUpdateSubStats={onUpdateSubStats}
              onUpdateMainStats={onUpdateMainStats}
              onUpdateCost={onUpdateCost}
              costLimitLeft={12 - echoes.reduce((sum, e) => sum + (e.id === echo.id ? 0 : Number(getEchoCost(e)) || 0), 0)}
              highlightIncomplete={highlightIncomplete}
            />
          </div>
        ))}
      </div>

      {echoes.length > 0 && (
        <div className="edit-page__actions">
          <button className="btn btn--primary" onClick={handleProceedClick}>
            점수 통계 보기 →
          </button>
        </div>
      )}
      <ConfirmDialog
        open={fewEchoesOpen}
        message="에코가 5개 이하입니다. 완료하시겠습니까?"
        confirmLabel="확인"
        cancelLabel="취소"
        onConfirm={() => { setFewEchoesOpen(false); onProceedToStats() }}
        onCancel={() => setFewEchoesOpen(false)}
      />
      {toastKey > 0 && (
        <div className="edit-page__toast" role="alert" key={toastKey} onClick={() => setToastKey(0)}>
          {toastText}
        </div>
      )}
    </section>
  )
}
