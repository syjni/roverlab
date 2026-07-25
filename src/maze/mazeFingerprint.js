/**
 * 미로 "레이아웃 지문" - 같은 모양의 미로는 항상 같은 문자열, 한 칸이라도 다르면 다른 문자열.
 *
 * ## 왜 필요한가 (Phase 4 착수 전 검토에서 발견된 버그)
 * `mazeId`는 원래 select 값만으로 만들어졌다(`random-${size.id}`, `practice`). 그래서
 *  - 같은 크기의 **서로 다른 랜덤 미로**가 전부 같은 id를 공유했고,
 *  - 프리셋을 편집해도 id가 그대로였다.
 * `runHistoryUi`는 이 id로 ★(최고 기록)과 "다른 미로" 여부를 판정하므로, 비교표가 **다른 미로의
 * 결과를 같은 미로로 묶어 조용히 틀린 값을 보여줬다.**
 *
 * 해결 방식으로 "생성할 때마다 카운터를 붙이기"보다 레이아웃 해시를 고른 이유:
 *  - 결정론적이다. 새로고침하고 같은 프리셋을 다시 열어도 같은 id가 나오므로, localStorage에
 *    남은 지난 세션 결과와 지금 결과가 정상적으로 같은 미로로 묶인다(카운터는 매번 달라진다).
 *  - 편집도 자동으로 커버한다. 벽 하나만 바꿔도 지문이 달라져 편집 전/후가 절대 섞이지 않는다.
 *
 * 해시는 충돌 가능성이 있지만(32비트), 여기서 실패의 대가는 "비교표 두 행이 같은 미로로 묶임"
 * 수준이고, 애초에 한 브라우저에 남는 기록은 수십 개다. 암호학적 강도는 필요하지 않다.
 */

import { serializeMaze } from './mazeSerializer.js'

/** FNV-1a 32bit. 짧고 빠르며 문자열 한 글자 차이도 넓게 퍼진다. */
function fnv1a(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    // Math.imul: 32비트 곱셈 오버플로를 정확히 처리한다(*= 16777619는 정밀도가 깨진다).
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/**
 * 직렬화된 미로(SerializedMaze) → 지문 문자열.
 *
 * cellSize까지 포함한다. 벽 배치가 같아도 칸 크기가 다르면 차폭·센서 거리가 달라져 **주행
 * 난이도가 다른 미로**이므로, 같은 조건 비교로 묶으면 안 된다.
 */
export function fingerprintSerializedMaze(data) {
  if (!data || typeof data !== 'object') return 'unknown'
  const parts = [
    data.version,
    data.rows,
    data.cols,
    data.cellSize,
    data.start?.row,
    data.start?.col,
    data.goal?.row,
    data.goal?.col,
    Array.isArray(data.grid) ? data.grid.join('') : '',
  ]
  return fnv1a(parts.join('|')).toString(36)
}

/** Maze 인스턴스 → 지문 문자열. */
export function mazeFingerprint(maze) {
  try {
    return fingerprintSerializedMaze(serializeMaze(maze))
  } catch {
    // 직렬화할 수 없는 미로(직접 조립한 인스턴스 등)라도 기록 자체를 막지는 않는다.
    return 'unknown'
  }
}

/**
 * 비교표/기록에 남길 미로 식별자를 만든다.
 *
 * @param {{baseId: string, fingerprint: string, edited?: boolean}} input
 *   baseId: select 기준 이름(프리셋 id, `random-medium`, `saved:<id>` 등)
 *   edited: 로드 이후 편집됐는지 - `custom:` 접두사를 붙여 사람이 봐도 구분되게 한다.
 * @returns {string} 예: `practice#1a2b3c`, `custom:practice#9f8e7d`
 */
export function buildMazeId({ baseId, fingerprint, edited = false }) {
  const base = String(baseId ?? 'unknown')
  // 기록에서 복원한 미로는 baseId에 이미 `custom:`이 들어 있을 수 있다 - 두 번 붙이지 않는다.
  const prefix = edited && !base.startsWith('custom:') ? 'custom:' : ''
  return `${prefix}${base}#${fingerprint}`
}

/**
 * mazeId에서 지문을 떼어 "기준 이름"만 남긴다 (`custom:practice#a1b2` → `custom:practice`).
 * 기록에서 미로를 복원할 때, 같은 미로가 같은 mazeId로 다시 기록되게 하려고 쓴다.
 */
export function baseIdFromMazeId(mazeId) {
  const text = String(mazeId ?? '')
  const hashIndex = text.lastIndexOf('#')
  return hashIndex > 0 ? text.slice(0, hashIndex) : text || 'unknown'
}
