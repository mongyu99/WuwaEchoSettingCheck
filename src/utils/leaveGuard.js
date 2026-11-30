// 화면을 떠나기 전에 물어볼 게 있을 때(예: 공유받은 사이클을 아직 저장 안 함) 켜 두는 표시입니다.
// 상단바·푸터로 다른 화면에 갈 때 App이 이 값을 보고 안내창을 띄웁니다. 값은 안내 문구, 없으면 null.
let message = null

export const setLeaveGuard = (text) => {
  message = text
}

export const leaveGuardMessage = () => message
