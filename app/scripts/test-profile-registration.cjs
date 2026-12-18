const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const birthDate = require('../../cloudfunctions/api/birth-month.cjs')

function form(api, user = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/profile-form.vue'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'var component =')
  let session = user
  const events = []
  const context = vm.createContext({ api, birthDate, getUser: () => session, setUser: value => { session = value }, SelectionField: {}, SelectionSheet: {} })
  vm.runInContext(source, context)
  const component = context.component
  const state = { ...component.data.call({ user }), ...component.methods, user, registration: true, $emit: (...args) => events.push(args) }
  Object.defineProperty(state, 'busy', { get: () => component.computed.busy.call(state) })
  state.categoryLoading = false
  return { state, events, session: () => session }
}
const submission = { detail: { value: { nickname: '工友', wechat: 'worker_32' } } }

test('registration cannot submit without an authorized phone', async () => {
  let writes = 0
  const { state } = form({ register: async () => { writes++ } })
  state.jobTypes = ['guandao']; state.birthMonth = '1994-06'
  await state.save(submission)
  assert.match(state.error, /授权手机号/)
  assert.equal(writes, 0)
  assert.equal(state.nickname, '工友')
  assert.equal(state.wechat, 'worker_32')
})

test('declined or failed phone authorization preserves profile input and permits retry', async () => {
  let calls = 0, fail = true
  const { state, session } = form({ bindPhone: async () => { calls++; if (fail) throw new Error('授权码已失效'); return { data: { phone: '13800000000' } } } }, { id: 'user', needsProfile: true })
  state.jobTypes = ['guandao']; state.birthMonth = '1994-06'; state.wechat = 'worker_32'
  await state.bindPhone({ detail: { errMsg: 'getPhoneNumber:fail user deny' } })
  assert.equal(calls, 0)
  await state.bindPhone({ detail: { code: 'expired-code' } })
  assert.equal(state.phone, '')
  assert.equal(state.bindingPhone, false)
  assert.equal(state.birthMonth, '1994-06')
  assert.equal(state.wechat, 'worker_32')
  assert.deepEqual(state.jobTypes, ['guandao'])
  fail = false
  await state.bindPhone({ detail: { code: 'new-code' } })
  assert.equal(state.phone, '13800000000')
  assert.equal(session().phone, state.phone)
  assert.equal(session().needsProfile, true)
  assert.equal(state.error, '')
})

test('registration saves through register, keeps server errors editable, and never posts a client phone', async () => {
  let fail = true, received
  const saved = { id: 'user', jobTypes: ['guandao'], birthMonth: '1994-06', age: 32, phone: '13800000000', needsProfile: false }
  const { state, events, session } = form({ register: async payload => { received = payload; if (fail) throw new Error('工种选项已更新'); return { data: saved } } }, saved)
  await state.save(submission)
  assert.equal(events.length, 0)
  assert.match(state.error, /工种选项已更新/)
  assert.equal(state.saving, false)
  assert.equal(received.phone, undefined)
  assert.equal(received.age, undefined)
  assert.equal(received.birthMonth, '1994-06')
  fail = false
  await state.save(submission)
  assert.equal(events.length, 1)
  assert.equal(session().needsProfile, false)
})

test('age-only profiles require choosing a month without inventing a previous birth date', async () => {
  let writes = 0
  const { state } = form({ register: async () => { writes++ } }, { age: 32, jobTypes: ['guandao'], phone: '13800000000' })
  assert.equal(state.birthMonth, '')
  for (const [value, error] of [['', /请选择出生年月/], ['2099-01', /请选择出生年月/], ['2020-01', /16–100/]]) {
    state.birthMonth = value
    await state.save(submission)
    assert.match(state.error, error)
  }
  assert.equal(writes, 0)
})
