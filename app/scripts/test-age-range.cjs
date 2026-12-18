const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function picker() {
  const pending = []
  const uni = { createSelectorQuery() {
    return { in() { return this }, select() { return this }, boundingClientRect(callback) { pending.push(callback); return this }, exec() {} }
  } }
  const context = vm.createContext({ uni, SelectionSheet: {}, window: { removeEventListener() {} } })
  const source = fs.readFileSync(path.join(__dirname, '../src/components/age-range-picker.vue'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'var component =')
  vm.runInContext(source, context)
  const state = context.component.data()
  for (const [name, method] of Object.entries(context.component.methods)) state[name] = method.bind(state)
  return { state, measure: () => pending.shift()({ left: 0, width: 99 }) }
}

test('quick touch retains final lower value when native measurement arrives after release', () => {
  const { state, measure } = picker()
  state.startTouch({ touches: [{ clientX: 17 }] })
  state.moveTouch({ touches: [{ clientX: 25 }] })
  state.finishDrag({ changedTouches: [{ clientX: 29 }] })
  measure()
  assert.equal(state.lower, 30)
  assert.equal(state.upper, 60)
  assert.equal(state.active, '')
})

test('upper handle uses the initial handle even when released past the midpoint', () => {
  const { state, measure } = picker()
  state.startTouch({ touches: [{ clientX: 59 }] })
  state.finishDrag({ changedTouches: [{ clientX: 24 }] })
  measure()
  assert.equal(state.lower, 18)
  assert.equal(state.upper, 25)
})

test('cancelled gesture discards its pending measurement', () => {
  const { state, measure } = picker()
  state.startTouch({ touches: [{ clientX: 17 }] })
  state.moveTouch({ touches: [{ clientX: 40 }] })
  state.endDrag()
  measure()
  assert.equal(state.lower, 18)
})

test('normal dragging clamps handles and preserves ordered age bounds', () => {
  const { state, measure } = picker()
  state.startTouch({ touches: [{ clientX: 17 }] })
  measure()
  state.moveTouch({ touches: [{ clientX: 150 }] })
  assert.equal(state.lower, 60)
  state.moveTouch({ touches: [{ clientX: -40 }] })
  assert.equal(state.lower, 1)
  state.finishDrag({ changedTouches: [{ clientX: 29 }] })
  assert.equal(state.lower, 30)
})
