const TOKEN_KEY = 'wuwa-echo-check:auth-token'
// 빈 문자열이면 같은 주소(/api)로 호출합니다(Docker의 nginx가 API 서버로 넘겨줌).
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY)
}

/** provider 예: 'google'. 백엔드의 스프링 시큐리티 OAuth2 로그인 시작 지점으로 이동합니다. */
export function loginUrl(provider) {
  return `${API_BASE}/oauth2/authorization/${provider}`
}

async function apiFetch(path, options = {}) {
  const token = getToken()
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  })
  if (!res.ok) {
    if (res.status === 401) clearToken()
    throw new Error(`요청에 실패했어요 (${res.status})`)
  }
  return res.json()
}

export function fetchMe() {
  return apiFetch('/api/me')
}

export function fetchCloudState() {
  return apiFetch('/api/state')
}

export function saveCloudState(dataJson) {
  return apiFetch('/api/state', { method: 'PUT', body: JSON.stringify({ data: dataJson }) })
}

export function fetchPatchNotes({ page = 0, size = 10 } = {}) {
  const params = new URLSearchParams({ page: String(page), size: String(size) })
  return apiFetch(`/api/patch-notes?${params}`)
}

export function fetchCatalog() {
  return apiFetch('/api/catalog')
}

/** 최신 이벤트 노트 이미지({ version, image }). 없으면 null. */
export function fetchLatestEventNote() {
  return apiFetch('/api/event-notes/latest')
}

export function fetchEvents() {
  return apiFetch('/api/events')
}

/** 지금 노출 기간 안에 있는 메인 배너 목록. */
export function fetchBanners() {
  return apiFetch('/api/banners')
}

/** 지금 노출 기간 안에 있는 픽업 배너 목록. */
export function fetchBroadcasts() {
  return apiFetch('/api/broadcasts')
}

export function fetchPickups() {
  return apiFetch('/api/pickups')
}

/**
 * 인식 오류 신고를 보냅니다(로그인 필요 없음). 실패하면 status가 붙은 Error를 던집니다(429: 오늘 보낼 수 있는 횟수를 넘음).
 */
export async function sendOcrReport(report) {
  const res = await fetch(`${API_BASE}/api/ocr-reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  })
  if (!res.ok) {
    const err = new Error(`요청에 실패했어요 (${res.status})`)
    err.status = res.status
    throw err
  }
  return res.json()
}
