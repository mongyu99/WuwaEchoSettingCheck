import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { pipSupported, usePipWindow } from './BagPipPanel'
import { FIXED_REGIONS } from '../config/regions'
import { canvasToBlob, cropNormalizedImage, normalizeImage, preprocessForOcr } from '../utils/image'
import { buildStatsFromLines, createOcrSession, snapSubStatsToCatalog } from '../utils/ocr'
import { panelSignature, signatureChanged } from '../utils/screenWatch'
import './ScreenCapture.css'

// 화면 공유(getDisplayMedia)는 PC 브라우저에서만 됩니다. 모바일은 API가 없거나 마우스가 아닌 터치라 숨깁니다.
export const screenCaptureSupported =
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices?.getDisplayMedia &&
  window.matchMedia?.('(pointer: fine)').matches

const GAME_RATIO = 16 / 9
const AUTO_CHECK_MS = 500
const DARK = 16 // 이 밝기(0~255) 이하면 검은 여백으로 봅니다

/**
 * 공유 화면에서 게임 화면 영역을 찾습니다.
 * 1) 가장자리의 검은 여백(레터박스)을 걷어 내고
 * 2) 그래도 16:9보다 세로가 길면 창 제목 표시줄이 위에 붙은 것이라 아래쪽 16:9만 씁니다.
 * 16:9보다 가로가 긴 경우(울트라와이드 등)는 그대로 두면 이후 정규화(normalizeImage)가 오른쪽 기준으로 맞춥니다.
 */
export function findGameArea(ctx, width, height) {
  const { data } = ctx.getImageData(0, 0, width, height)
  const bright = (px, py) => {
    const i = (py * width + px) * 4
    return Math.max(data[i], data[i + 1], data[i + 2])
  }
  // 줄 전체를 다 보지 않고 32곳만 찍어 봐서, 모두 어두우면 여백 줄로 봅니다.
  const darkRow = (py) => {
    for (let k = 0; k < 32; k++) if (bright(Math.floor(((k + 0.5) * width) / 32), py) > DARK) return false
    return true
  }
  const darkCol = (px, top, bottom) => {
    for (let k = 0; k < 32; k++) if (bright(px, Math.floor(top + ((k + 0.5) * (bottom - top)) / 32)) > DARK) return false
    return true
  }

  let top = 0
  let bottom = height
  while (top < bottom - 1 && darkRow(top)) top++
  while (bottom - 1 > top && darkRow(bottom - 1)) bottom--
  let left = 0
  let right = width
  while (left < right - 1 && darkCol(left, top, bottom)) left++
  while (right - 1 > left && darkCol(right - 1, top, bottom)) right--

  // 거의 다 검은 화면(로딩 중 등)이면 자르지 않습니다.
  if (right - left < width / 4 || bottom - top < height / 4) return { x: 0, y: 0, w: width, h: height }

  let w = right - left
  let h = bottom - top
  if (w / h < GAME_RATIO - 0.01) {
    const gameH = Math.round(w / GAME_RATIO)
    top = bottom - gameH
    h = gameH
  }
  return { x: left, y: top, w, h }
}

/**
 * 게임 화면을 공유해 두고, 에코 화면을 띄울 때마다 "캡처" 버튼으로 지금 장면을 사진처럼 넘깁니다.
 * 스크린샷을 찍어 파일로 올리는 수고를 줄이기 위한 기능입니다. 공유 영상은 이 브라우저 안에서만 쓰이고 서버로 보내지 않습니다.
 *
 * onCapture(file): 캡처한 장면을 PNG File로 넘깁니다(파일 업로드와 같은 처리를 탑니다).
 * remaining: 더 올릴 수 있는 장 수. 0이면 캡처 버튼을 끕니다.
 * auto: 화면이 멈췄을 때 새 에코가 보이면 알아서 캡처합니다.
 * captures: 지금까지 캡처한 사진 목록([{ id, dataUrl, error }]) — 게임 위 작은 창(PiP)에 보여 줍니다.
 */
export default function ScreenCapture({ onCapture, remaining, auto = false, captures = [] }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [sharing, setSharing] = useState(false)
  const [count, setCount] = useState(0)
  const [flash, setFlash] = useState(false)
  const [error, setError] = useState(null)
  // 게임 위에 띄우는 작은 창: 캡처할 때마다 게임에서 알트탭 하지 않고 몇 장 찍혔는지 볼 수 있게.
  const pip = usePipWindow('명체크 · 에코 캡처', { width: 300, height: 380 })

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setSharing(false)
  }

  useEffect(() => stop, [])

  const start = async () => {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false })
      streamRef.current = stream
      // 브라우저의 "공유 중지" 버튼으로 끊어도 화면을 정리합니다.
      stream.getVideoTracks()[0].addEventListener('ended', stop)
      setSharing(true)
    } catch (e) {
      if (e.name !== 'NotAllowedError') setError('화면 공유를 시작하지 못했어요.')
    }
  }

  // 공유가 시작되면 미리보기 영상에 연결합니다.
  useEffect(() => {
    if (sharing && videoRef.current) videoRef.current.srcObject = streamRef.current
  }, [sharing])

  /** 지금 장면에서 게임 화면 부분만 잘라 냅니다. */
  const grabGameArea = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return null
    const frame = document.createElement('canvas')
    frame.width = video.videoWidth
    frame.height = video.videoHeight
    const frameCtx = frame.getContext('2d', { willReadFrequently: true })
    frameCtx.drawImage(video, 0, 0)
    const { x, y, w, h } = findGameArea(frameCtx, frame.width, frame.height)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').drawImage(frame, x, y, w, h, 0, 0, w, h)
    return canvas
  }

  const countRef = useRef(0)
  const submit = (blob) => {
    countRef.current += 1
    setCount(countRef.current)
    setFlash(true)
    setTimeout(() => setFlash(false), 200)
    onCapture(new File([blob], `화면 캡처 ${countRef.current}.png`, { type: 'image/png' }))
  }

  const capture = async () => {
    if (remaining <= 0) return
    const canvas = grabGameArea()
    if (!canvas) return
    const blob = await canvasToBlob(canvas)
    if (blob) submit(blob)
  }

  // 매 렌더의 최신 값을 자동 캡처 타이머에서 읽기 위한 ref입니다.
  const latest = useRef({})
  latest.current = { remaining, submit, grabGameArea }

  // 자동 캡처: 화면이 움직이는 동안은 기다렸다가, 멈추면 서브 옵션을 읽어 처음 보는 에코일 때만 캡처합니다.
  useEffect(() => {
    if (!sharing || !auto) return undefined
    let busy = false
    let cancelled = false
    let previous = null
    let lastChecked = null
    const seen = new Set()
    const session = createOcrSession()

    const check = async () => {
      if (busy || latest.current.remaining <= 0) return
      busy = true
      try {
        const canvas = latest.current.grabGameArea()
        if (!canvas) return
        const signature = panelSignature(canvas, canvas.width, canvas.height)
        const moving = signatureChanged(previous, signature)
        previous = signature
        if (moving || !signatureChanged(lastChecked, signature)) return
        lastChecked = signature

        const blob = await canvasToBlob(canvas)
        const file = new File([blob], 'auto.png', { type: 'image/png' })
        const { dataUrl } = await normalizeImage(file)
        const crop = await cropNormalizedImage(dataUrl, FIXED_REGIONS.subStat)
        const { lines } = await session.recognize(await preprocessForOcr(crop))
        if (cancelled) return
        const stats = snapSubStatsToCatalog(buildStatsFromLines(lines).stats.filter((s) => s.valueText).slice(0, 5)).filter(
          (s) => s.label && s.valueText,
        )
        // 옵션이 안 읽히면 에코 화면이 아닙니다. 같은 옵션 조합은 이미 찍은 에코로 봅니다.
        const key = stats.map((s) => `${s.label}${s.valueText}`).join('|')
        if (stats.length === 0 || seen.has(key)) return
        seen.add(key)
        latest.current.submit(blob)
      } catch (err) {
        console.error(err)
      } finally {
        busy = false
      }
    }

    const timer = setInterval(check, AUTO_CHECK_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
      session.terminate()
    }
  }, [sharing, auto])

  if (!screenCaptureSupported) return null

  return (
    <div className="screen-capture">
      <div className={`screen-capture__preview ${flash ? 'screen-capture__preview--flash' : ''}`}>
        <video ref={videoRef} autoPlay muted playsInline hidden={!sharing} />
        {sharing ? (
          <span className="screen-capture__live">{auto ? '● 자동 캡처 중' : '● 공유 중'}</span>
        ) : (
          <div className="screen-capture__idle" />
        )}
      </div>
      {sharing ? (
        <div className="screen-capture__actions">
          <button
            type="button"
            className="btn btn--primary screen-capture__shot"
            onClick={capture}
            disabled={remaining <= 0}
          >
            {remaining > 0 ? `캡처 · ${remaining}장 남음` : '캡처를 완료했어요.'}
          </button>
          {pipSupported && (
            <button type="button" className="btn btn--ghost" onClick={pip.pipWindow ? pip.close : pip.open}>
              {pip.pipWindow ? '작은 창 닫기' : '작은 창 띄우기'}
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={stop}>
            공유 중지
          </button>
        </div>
      ) : (
        <>
        <button type="button" className="btn btn--primary screen-capture__start" onClick={start}>
          화면 공유로 바로 캡처 (PC 전용)
        </button>
        </>
      )}
      {/* 주의사항: 공유 중(PC 공유 · 자동 캡처)에도 계속 보이게 */}
      <ul className="uploader__notes">
        <li>모니터 전체가 아니라 <b>게임 창</b>을 선택해 주세요. 다른 창이 함께 잡히면 인식되지 않을 수 있어요.</li>
        <li>16:9 화면에 맞춰져 있어요. 16:10 등 다른 비율에서는 화면이 깨지거나 스탯 위치가 어긋날 수 있어요.</li>
        <li>창 크기가 작거나 해상도가 낮으면 글자가 뭉개져 인식되지 않을 수 있어요.</li>
        <li><b>HDR</b>이 켜져 있으면 공유 화면의 색이 달라져 인식되지 않을 수 있어요. 게임과 윈도우의 HDR을 꺼 주세요.</li>
        <li><b>덩치가 큰 에코</b>는 인식이 안 되거나 틀리게 읽힐 수 있어요. 인식 결과를 꼭 확인하고, 틀린 곳은 직접 고쳐 주세요.</li>
      </ul>
      {error && <p className="screen-capture__error">{error}</p>}
      {pip.pipWindow &&
        createPortal(
          <CapturePip
            sharing={sharing}
            auto={auto}
            count={count}
            remaining={remaining}
            captures={captures.filter((c) => !c.error && c.dataUrl)}
            onCapture={capture}
          />,
          pip.pipWindow.document.body,
        )}
    </div>
  )
}

/** 작은 창 내용: 상태, 몇 장 찍었는지, 캡처 반짝임, (PC 공유면) 캡처 버튼, 찍은 사진 썸네일. */
function CapturePip({ sharing, auto, count, remaining, captures, onCapture }) {
  const total = captures.length + remaining
  return (
    <div className="capture-pip">
      <div className="capture-pip__status">
        <span className={`capture-pip__live ${sharing ? 'capture-pip__live--on' : ''}`}>
          {!sharing ? '공유 꺼짐' : auto ? '● 자동 캡처 중' : '● 공유 중'}
        </span>
        {count > 0 && (
          <span key={count} className="capture-pip__flash">
            ✓ 캡처됨
          </span>
        )}
      </div>
      <p className="capture-pip__count">
        <b>{captures.length}</b> / {total}
      </p>
      {remaining > 0 ? (
        !auto && (
          <button type="button" className="capture-pip__shot" onClick={onCapture} disabled={!sharing}>
            캡처
          </button>
        )
      ) : (
        <p className="capture-pip__done">다 찍었어요. 사이트에서 검토하기를 눌러 주세요.</p>
      )}
      <ul className="capture-pip__thumbs">
        {captures.map((c) => (
          <li key={c.id}>
            <img src={c.dataUrl} alt="" />
          </li>
        ))}
      </ul>
    </div>
  )
}
