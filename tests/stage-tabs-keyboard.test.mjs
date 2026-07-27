import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getNextFocusIndex, isActivationKey } from '../src/ui/stageTabsKeyboard.js'

test('ArrowRight/ArrowDown은 다음 탭으로 이동하고, 마지막 탭에서는 처음으로 순환한다', () => {
  assert.equal(getNextFocusIndex('ArrowRight', 0, 2), 1)
  assert.equal(getNextFocusIndex('ArrowDown', 0, 2), 1)
  assert.equal(getNextFocusIndex('ArrowRight', 1, 2), 0)
})

test('ArrowLeft/ArrowUp은 이전 탭으로 이동하고, 처음 탭에서는 마지막으로 순환한다', () => {
  assert.equal(getNextFocusIndex('ArrowLeft', 1, 2), 0)
  assert.equal(getNextFocusIndex('ArrowUp', 1, 2), 0)
  assert.equal(getNextFocusIndex('ArrowLeft', 0, 2), 1)
})

test('Home/End는 처음/마지막 탭으로 바로 이동한다', () => {
  assert.equal(getNextFocusIndex('Home', 3, 5), 0)
  assert.equal(getNextFocusIndex('End', 0, 5), 4)
})

test('탭 개수가 0 이하이면 항상 null이다', () => {
  assert.equal(getNextFocusIndex('ArrowRight', 0, 0), null)
})

test('이동 키가 아니면 null을 반환한다 - manual activation이므로 여기서 탭을 전환하지 않는다', () => {
  assert.equal(getNextFocusIndex('Enter', 0, 2), null)
  assert.equal(getNextFocusIndex(' ', 0, 2), null)
  assert.equal(getNextFocusIndex('Tab', 0, 2), null)
  assert.equal(getNextFocusIndex('a', 0, 2), null)
})

test('Enter/Space(및 구형 브라우저의 Spacebar)만 활성화 키로 인식한다', () => {
  assert.equal(isActivationKey('Enter'), true)
  assert.equal(isActivationKey(' '), true)
  assert.equal(isActivationKey('Spacebar'), true)
  assert.equal(isActivationKey('ArrowRight'), false)
  assert.equal(isActivationKey('Tab'), false)
  assert.equal(isActivationKey('a'), false)
})

/*
 * index.html의 마크업 자체가 마우스 클릭을 아예 안 쓰는 경우(스크린 리더 등)에도
 * 첫 진입 시 Tab 키 한 번으로 탭셋에 들어올 수 있어야 한다 - roving tabindex 규약상
 * 활성 탭만 tabindex="0"이고 나머지는 "-1"이어야 한다. aria-selected와 어긋나면
 * (예: 활성 탭 변경 없이 tabindex만 남거나, 반대로 세팅되면) 키보드 사용자는 Tab으로
 * 탭셋에 들어가지 못하거나 비활성 탭에서 시작하게 된다.
 */
test('index.html의 스테이지 탭 초기 tabindex가 aria-selected와 일치한다', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
  const tabTags = [...html.matchAll(/<button[^>]*data-stage-tab="([^"]+)"[^>]*>/g)]

  assert.ok(tabTags.length >= 2, 'index.html에서 data-stage-tab 버튼을 찾지 못했다')

  const selectedCount = tabTags.filter((match) => /aria-selected="true"/.test(match[0])).length
  assert.equal(selectedCount, 1, '스테이지 탭은 정확히 하나만 aria-selected="true"여야 한다')

  for (const match of tabTags) {
    const [tag, tabId] = match
    const isSelected = /aria-selected="true"/.test(tag)
    const tabIndexMatch = tag.match(/tabindex="(-?\d+)"/)
    assert.ok(tabIndexMatch, `${tabId} 탭에 tabindex 속성이 없다`)
    assert.equal(
      tabIndexMatch[1],
      isSelected ? '0' : '-1',
      `${tabId} 탭의 tabindex(${tabIndexMatch[1]})가 aria-selected(${isSelected})와 어긋난다`,
    )
  }
})
