import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { debounce } from '../src/ui/debounce.js'

test('연속 호출은 마지막 호출 기준으로 wait 이후 한 번만 실행된다', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let calls = 0
    let lastValue = null
    const debounced = debounce((value) => {
      calls++
      lastValue = value
    }, 300)

    debounced(1)
    mock.timers.tick(100)
    debounced(2)
    mock.timers.tick(100)
    debounced(3)
    assert.equal(calls, 0, '아직 wait이 다 지나지 않았으므로 실행되지 않아야 한다')

    mock.timers.tick(300)
    assert.equal(calls, 1, '마지막 호출 하나만 실행되어야 한다(드래그 중 수십 번 호출을 한 번으로 눌러준다)')
    assert.equal(lastValue, 3)
  } finally {
    mock.timers.reset()
  }
})

test('cancel()은 예약된 실행을 막는다', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let calls = 0
    const debounced = debounce(() => calls++, 200)

    debounced()
    debounced.cancel()
    mock.timers.tick(500)

    assert.equal(calls, 0)
  } finally {
    mock.timers.reset()
  }
})

test('flush()는 기다리지 않고 즉시 실행한다', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let calls = 0
    let seen = null
    const debounced = debounce((value) => {
      calls++
      seen = value
    }, 1000)

    debounced('slider-drag-end')
    debounced.flush()

    assert.equal(calls, 1)
    assert.equal(seen, 'slider-drag-end')

    // flush 이후 남은 타이머가 없으므로 시간이 더 지나도 추가 실행이 없어야 한다.
    mock.timers.tick(5000)
    assert.equal(calls, 1)
  } finally {
    mock.timers.reset()
  }
})

test('예약된 실행이 없을 때 flush()는 아무 일도 하지 않는다', () => {
  let calls = 0
  const debounced = debounce(() => calls++, 100)
  debounced.flush()
  assert.equal(calls, 0)
})
