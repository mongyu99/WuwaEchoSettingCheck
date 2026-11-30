import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import CharacterPicker from '../components/CharacterPicker'
import ConfirmDialog from '../components/ConfirmDialog'
import { pipSupported, usePipWindow } from '../components/BagPipPanel'
import { CHARACTERS } from '../config/characters'
import { deleteCycle, loadCycles, newCycle, saveCycle } from '../utils/cycleStore'
import { decodeCycle, sharedFromHash, shareUrl } from '../utils/cycleShare'
import { setLeaveGuard } from '../utils/leaveGuard'
import { thumbFallback } from '../utils/thumbFallback'
import './CyclePage.css'

// 누르면 사이클 끝에 붙는 입력 버튼(게임 기본 키 기준). 캐릭터 교체는 파티 버튼으로 넣습니다.
const KEYS = ['평타', '평꾹', 'E', 'Q', 'R', 'T', 'Space', 'Shift']
// 키보드 키 이름(E, Space …)은 키캡 글꼴로 보여 줍니다. 평타·평꾹 같은 동작 이름은 그대로.
const isKeyCap = (key) => /^[A-Za-z]+$/.test(key)
const TEAM_SIZE = 3
const LEAVE_MESSAGE = '저장되지 않았어요. 나가시겠어요?'
const byId = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]))

/** 파티 순서대로 이름 첫 글자를 이어 붙인 기본 사이클 이름(에이메스·데니아·치샤 → 에데치). */
const autoTitle = (team) =>
  team
    .map((id) => byId[id]?.name?.[0])
    .filter(Boolean)
    .join('')

/**
 * 동작 목록을 보기 좋게 묶습니다.
 * - 캐릭터 교체가 나올 때마다 새 줄(구간)을 시작합니다. 긴 사이클도 캐릭터 단위로 끊어 외우기 쉽게.
 * - 같은 키가 연달아 나오면 한 칸으로 합쳐 ×N으로 보여 줍니다(평타 평타 평타 → 평타 ×3).
 * 각 칸에는 그 묶음의 마지막 동작 위치(last)를 넣어, 누르면 그 동작 하나만 지울 수 있게 합니다.
 */
function groupSteps(steps) {
  const rows = []
  let row = null
  steps.forEach((step, i) => {
    if (step.type === 'char' || !row) {
      row = { char: step.type === 'char' ? step.id : null, charIndex: step.type === 'char' ? i : null, keys: [] }
      rows.push(row)
      if (step.type === 'char') return
    }
    const prev = row.keys[row.keys.length - 1]
    if (prev && prev.key === step.key) {
      prev.count += 1
      prev.last = i
    } else {
      row.keys.push({ key: step.key, count: 1, last: i })
    }
  })
  return rows
}

/** 사이클 보기. editable이면 칸을 눌러 하나씩 지울 수 있습니다(웹 화면). PiP 창에서는 보기 전용. */
function CycleView({ steps, onRemove = null, emptyText = '아래 버튼을 누르면 순서대로 들어가요.' }) {
  const rows = useMemo(() => groupSteps(steps), [steps])
  if (rows.length === 0) return <p className="cycle__empty">{emptyText}</p>

  return (
    <ol className="cycle__rows">
      {rows.map((row, r) => {
        const c = row.char ? byId[row.char] : null
        return (
          <li key={r} className="cycle__row">
            {row.char && (
              <button
                type="button"
                className="cycle__char"
                disabled={!onRemove}
                onClick={() => onRemove?.(row.charIndex)}
                title={onRemove ? `${c?.name ?? '캐릭터'} · 눌러서 지우기` : c?.name}
              >
                {c?.image ? <img src={c.thumb ?? c.image} onError={thumbFallback(c)} alt="" /> : <span className="cycle__char-blank" />}
                <span>{c?.name ?? '캐릭터'}</span>
              </button>
            )}
            <span className="cycle__keys">
              {row.keys.map((k, i) => (
                <button
                  key={i}
                  type="button"
                  className={`cycle__key ${isKeyCap(k.key) ? 'cycle__key--short' : ''}`}
                  disabled={!onRemove}
                  onClick={() => onRemove?.(k.last)}
                  title={onRemove ? '눌러서 하나 지우기' : undefined}
                >
                  {k.key}
                  {k.count > 1 && <em>×{k.count}</em>}
                </button>
              ))}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const formatDate = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}

/** 사이클 상세보기(게시물 모양): 파티·제목 → 사이클 → 메모 → 버튼. 칸을 눌러도 아무 일도 없습니다. */
function CyclePost({ cycle, eyebrow = null, onTitleChange = null, children }) {
  const members = cycle.team.filter(Boolean).map((id) => byId[id]).filter(Boolean)
  return (
    <article className="cycle-post">
      <header className="cycle-post__head">
        {eyebrow && <span className="uploader__eyebrow">{eyebrow}</span>}
        {onTitleChange ? (
          // 공유받은 사이클: 저장하기 전에 이름을 바꿀 수 있습니다.
          <input
            className="cycle__title cycle-post__title-input"
            type="text"
            value={cycle.title}
            maxLength={40}
            placeholder="사이클 이름"
            onChange={(e) => onTitleChange(e.target.value)}
          />
        ) : (
          <h3>{cycle.title || '제목 없는 사이클'}</h3>
        )}
        <div className="cycle-post__meta">
          <span className="cycle-post__team">
            {members.map((c) => (
              <span key={c.id}>
                <img src={c.thumb ?? c.image} onError={thumbFallback(c)} alt="" />
                {c.name}
              </span>
            ))}
          </span>
          <small>
            동작 {cycle.steps.filter((s) => s.type === 'key').length}개 · {formatDate(cycle.updatedAt)}
          </small>
        </div>
      </header>
      <div className="cycle__board">
        <CycleView steps={cycle.steps} emptyText="아직 입력한 동작이 없어요. 편집에서 만들어 주세요." />
      </div>
      <p className={`cycle-post__memo ${cycle.memo ? '' : 'cycle-post__memo--empty'}`}>{cycle.memo || '메모가 없어요.'}</p>
      <div className="cycle-post__actions">{children}</div>
    </article>
  )
}

export default function CyclePage() {
  const [cycles, setCycles] = useState([])
  const [currentId, setCurrentId] = useState(null)
  const [confirm, setConfirm] = useState(null) // 'clear' | 'delete'
  const pip = usePipWindow('명체크 · 사이클', { width: 360, height: 480 })
  const [shared, setShared] = useState(null) // 공유 링크(#c=…)로 받은 사이클
  const [shareError, setShareError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false) // false: 상세보기, true: 편집
  const [pendingLeave, setPendingLeave] = useState(null) // 공유받은 사이클을 두고 다른 걸 누르면, 확인 뒤 할 일

  // 공유받은 사이클을 저장하지 않은 채로 떠나려 하면 물어봅니다.
  // 상단바·푸터 이동은 App이 leaveGuard를 보고, 새로고침·탭 닫기는 브라우저 기본 안내창(문구는 브라우저가 정함)으로.
  useEffect(() => {
    if (!shared) return
    setLeaveGuard(LEAVE_MESSAGE)
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      setLeaveGuard(null)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [shared])

  /** 공유받은 사이클이 떠 있으면 확인을 받고, 아니면 바로 합니다. */
  const leaveShared = (action) => {
    if (shared) setPendingLeave(() => action)
    else {
      if (shareError) clearShared()
      action()
    }
  }

  useEffect(() => {
    loadCycles()
      .then((rows) => {
        setCycles(rows)
        setCurrentId(rows[0]?.id ?? null)
      })
      .catch(() => {})
    // 공유 링크: 처음 열 때, 그리고 이 화면에 있는 채로 주소의 #c=… 만 바뀌었을 때(새로고침 없이) 읽습니다.
    const readHash = () => {
      const code = sharedFromHash()
      if (!code) return
      setShareError(false)
      decodeCycle(code)
        .then(setShared)
        .catch(() => {
          setShared(null)
          setShareError(true)
        })
    }
    readHash()
    window.addEventListener('hashchange', readHash)
    return () => window.removeEventListener('hashchange', readHash)
  }, [])

  /** 주소의 #c=… 를 지웁니다(새로고침해도 다시 안 뜨게). */
  const clearShared = () => {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    setShared(null)
    setShareError(false)
  }

  const saveShared = () => {
    const cycle = { ...shared, updatedAt: Date.now() }
    setCycles((list) => [cycle, ...list])
    setCurrentId(cycle.id)
    setEditing(false)
    saveCycle(cycle).catch(() => {})
    clearShared()
  }

  const copyLink = async () => {
    const url = await shareUrl(current)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // 클립보드 권한이 없으면 직접 복사할 수 있게 보여 줍니다.
      window.prompt('아래 링크를 복사해 주세요.', url)
    }
  }

  const current = cycles.find((c) => c.id === currentId) ?? null

  /** 지금 사이클을 고치고 바로 저장합니다. */
  const update = (fn) => {
    if (!current) return
    const next = { ...fn(current), updatedAt: Date.now() }
    setCycles((list) => list.map((c) => (c.id === next.id ? next : c)))
    saveCycle(next).catch(() => {})
  }

  const create = () => {
    const cycle = newCycle()
    setCycles((list) => [cycle, ...list])
    setCurrentId(cycle.id)
    setEditing(true) // 새 사이클은 바로 편집으로
    saveCycle(cycle).catch(() => {})
  }

  const remove = () => {
    const id = currentId
    const rest = cycles.filter((c) => c.id !== id)
    setCycles(rest)
    setCurrentId(rest[0]?.id ?? null)
    setEditing(false)
    deleteCycle(id).catch(() => {})
    setConfirm(null)
  }

  const setTeamMember = (slot, character) =>
    update((c) => {
      const team = [...c.team]
      team[slot] = character?.id ?? null
      // 이름을 비워 뒀거나 자동 이름 그대로면 파티를 따라 바꾸고, 직접 고친 이름은 건드리지 않습니다.
      const title = !c.title || c.title === autoTitle(c.team) ? autoTitle(team) : c.title
      return { ...c, team, title }
    })

  const addChar = (id) =>
    update((c) => {
      const last = c.steps[c.steps.length - 1]
      // 같은 캐릭터로 연달아 교체하는 건 의미가 없어서 무시합니다.
      if (last?.type === 'char' && last.id === id) return c
      return { ...c, steps: [...c.steps, { type: 'char', id }] }
    })
  const addKey = (key) => update((c) => ({ ...c, steps: [...c.steps, { type: 'key', key }] }))
  const removeAt = (index) => update((c) => ({ ...c, steps: c.steps.filter((_, i) => i !== index) }))
  const undo = () => update((c) => ({ ...c, steps: c.steps.slice(0, -1) }))

  const team = (current?.team ?? []).map((id) => (id ? byId[id] : null))

  return (
    <section className="cycle">
      <header>
        <span className="uploader__eyebrow">사이클 가이드</span>
        <h2>편하게 띄워보는 딜 사이클</h2>
        <p className="uploader__hint">원하는 조합의 사이클을 만들면 화면에 띄워서 볼 수 있어요.</p>
      </header>

      <div className="cycle__layout">
        <aside className="cycle__list">
          <button type="button" className="btn btn--primary" onClick={() => leaveShared(create)}>
            + 새 사이클
          </button>
          <ul>
            {cycles.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={`cycle__item ${c.id === currentId && !shared ? 'cycle__item--on' : ''}`}
                  onClick={() =>
                    leaveShared(() => {
                      setCurrentId(c.id)
                      setEditing(false)
                    })
                  }
                >
                  <span className="cycle__item-team">
                    {c.team.filter(Boolean).map((id) => {
                      const ch = byId[id]
                      return ch?.image ? <img key={id} src={ch.thumb ?? ch.image} onError={thumbFallback(ch)} alt="" /> : null
                    })}
                  </span>
                  <strong>{c.title || '제목 없는 사이클'}</strong>
                  <small>동작 {c.steps.filter((s) => s.type === 'key').length}개</small>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* 공유 링크로 열었으면 오른쪽 칸(상세보기 자리)에 받은 사이클을 먼저 보여 줍니다. */}
        {shareError ? (
          <div className="cycle__editor">
            <div className="cycle__shared">
              <p className="uploader__hint">공유 링크를 읽지 못했어요. 링크가 잘리지 않았는지 확인해 주세요.</p>
              <button type="button" className="btn btn--ghost" onClick={clearShared}>
                닫기
              </button>
            </div>
          </div>
        ) : shared ? (
          <div className="cycle__editor">
            <div className="cycle__shared">
              <CyclePost cycle={shared} eyebrow="공유받은 사이클" onTitleChange={(title) => setShared((s) => ({ ...s, title }))}>
                <button type="button" className="btn btn--primary" onClick={saveShared}>
                  내 사이클에 저장
                </button>
                <button type="button" className="btn btn--ghost" onClick={clearShared}>
                  닫기
                </button>
              </CyclePost>
            </div>
          </div>
        ) : !current ? (
          <div className="cycle__editor cycle__editor--empty">
            <p className="uploader__hint">저장한 사이클을 고르거나 새로 만들어 주세요.</p>
          </div>
        ) : !editing ? (
          <div className="cycle__editor">
            <CyclePost cycle={current}>
              <button type="button" className="btn btn--primary" onClick={() => setEditing(true)}>
                편집
              </button>
              <button type="button" className="btn btn--ghost" onClick={copyLink} disabled={current.steps.length === 0}>
                {copied ? '복사됐어요 ✓' : '링크 복사'}
              </button>
              {pipSupported && (
                <button type="button" className="btn btn--ghost" onClick={pip.pipWindow ? pip.close : pip.open}>
                  {pip.pipWindow ? '작은 창 닫기' : '작은 창으로 띄우기'}
                </button>
              )}
            </CyclePost>
          </div>
        ) : (
          <div className="cycle__editor">
            <div className="cycle__head">
              <input
                className="cycle__title"
                type="text"
                value={current.title}
                maxLength={40}
                placeholder="사이클 이름 (예: 카르티시아 기본 딜 사이클)"
                onChange={(e) => update((c) => ({ ...c, title: e.target.value }))}
              />
              <button type="button" className="btn btn--primary" onClick={() => setEditing(false)}>
                완료
              </button>
            </div>

            <div className="cycle__team">
              {Array.from({ length: TEAM_SIZE }, (_, slot) => (
                <CharacterPicker
                  key={slot}
                  value={team[slot] ?? null}
                  onChange={(ch) => setTeamMember(slot, ch)}
                  placeholder={`파티 ${slot + 1}`}
                />
              ))}
            </div>

            <div className="cycle__work">
            <div className="cycle__main">
              <div className="cycle__board">
                <CycleView steps={current.steps} onRemove={removeAt} />
              </div>
              {/* 메모는 이 화면에서만 보여요(작은 창에는 사이클만). */}
              <textarea
                className="cycle__memo"
                value={current.memo ?? ''}
                maxLength={1000}
                rows={4}
                placeholder="메모 (예: 공명 회로 가득 찬 뒤 R, 협주 에너지 100 확인 후 교체)"
                onChange={(e) => update((c) => ({ ...c, memo: e.target.value }))}
              />
            </div>

            <div className="cycle__pad">
              <div className="cycle__pad-row cycle__pad-row--chars">
                {/* 파티 칸은 비어 있어도 자리를 그려 둡니다(위 파티 선택에서 고르면 채워짐). */}
                {Array.from({ length: TEAM_SIZE }, (_, slot) => {
                  const c = team[slot]
                  return c ? (
                    <button key={slot} type="button" className="cycle__pad-char" onClick={() => addChar(c.id)}>
                      <img src={c.thumb ?? c.image} onError={thumbFallback(c)} alt="" />
                      <span>{c.name}</span>
                    </button>
                  ) : (
                    <span key={slot} className="cycle__pad-char cycle__pad-char--empty">
                      파티 {slot + 1}
                    </span>
                  )
                })}
              </div>
              <div className="cycle__pad-row">
                {KEYS.map((key) => (
                  <button key={key} type="button" className={`cycle__pad-key ${isKeyCap(key) ? 'cycle__pad-key--cap' : ''}`} onClick={() => addKey(key)}>
                    {key}
                  </button>
                ))}
              </div>
              <div className="cycle__pad-row cycle__pad-row--tools">
                <button type="button" className="btn btn--ghost" onClick={undo} disabled={current.steps.length === 0}>
                  ↶ 하나 지우기
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setConfirm('clear')} disabled={current.steps.length === 0}>
                  전체 지우기
                </button>
                <button type="button" className="btn btn--ghost cycle__delete" onClick={() => setConfirm('delete')}>
                  사이클 삭제
                </button>
              </div>
            </div>
            </div>
          </div>
        )}
      </div>

      {pip.pipWindow &&
        createPortal(
          <div className="cycle-pip">
            <strong className="cycle-pip__title">{current?.title || '제목 없는 사이클'}</strong>
            <CycleView steps={current?.steps ?? []} emptyText="아직 입력한 동작이 없어요." />
          </div>,
          pip.pipWindow.document.body,
        )}

      <ConfirmDialog
        open={pendingLeave !== null}
        message={LEAVE_MESSAGE}
        confirmLabel="나가기"
        cancelLabel="머무르기"
        onConfirm={() => {
          const action = pendingLeave
          setPendingLeave(null)
          clearShared()
          action()
        }}
        onCancel={() => setPendingLeave(null)}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'delete' ? '사이클 삭제' : '전체 지우기'}
        message={confirm === 'delete' ? '이 사이클을 삭제할까요? 되돌릴 수 없어요.' : '입력한 동작을 모두 지울까요?'}
        onConfirm={confirm === 'delete' ? remove : () => (update((c) => ({ ...c, steps: [] })), setConfirm(null))}
        onCancel={() => setConfirm(null)}
      />
    </section>
  )
}
