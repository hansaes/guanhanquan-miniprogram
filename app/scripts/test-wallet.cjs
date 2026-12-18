const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function walletRuntime(api) {
  const session = { userInfo: { id: 'worker' } }
  const context = vm.createContext({ api, session, uni: { showToast() {} } })
  const script = fs
    .readFileSync(path.join(__dirname, '../src/pages/wallet/index.vue'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/^import .*$/gm, '')
    .replace('export default', 'var component =')
  vm.runInContext(script, context)
  const page = context.component.data()
  Object.entries(context.component.methods).forEach(([name, fn]) => {
    page[name] = fn.bind(page)
  })
  return { page, session }
}

function mineRuntime(api) {
  const session = { userInfo: { id: 'worker' } }
  const toasts = []
  const context = vm.createContext({
    api, session, content: {}, mapState: () => ({}), mapMutations: () => ({}),
    getUser: () => session.userInfo,
    uni: { showToast: toast => toasts.push(toast) }
  })
  const script = fs.readFileSync(path.join(__dirname, '../src/pages/mine/mine.vue'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/^import .*$/gm, '').replace('export default', 'var component =')
  vm.runInContext(script, context)
  const page = context.component.data()
  Object.entries(context.component.methods).forEach(([name, fn]) => { page[name] = fn.bind(page) })
  Object.entries(context.component.computed).forEach(([name, fn]) => {
    Object.defineProperty(page, name, { get: fn.bind(page) })
  })
  page.localUser = session.userInfo
  page.walletOwner = session.userInfo.id
  return { page, session, toasts }
}

test('failed wallet requests preserve unknown values and expose separate retry states', async () => {
  const fail = async () => {
    throw new Error('offline')
  }
  const { page } = walletRuntime({ getWallet: fail, getWalletRecords: fail })
  assert.equal(page.info, null)
  await page.load()
  assert.equal(page.info, null)
  assert.ok(page.err)
  assert.ok(page.recordsError)
  assert.equal(page.loading, false)
  assert.equal(page.recordsLoading, false)
})

test('records failure does not hide a successfully loaded wallet', async () => {
  const { page } = walletRuntime({
    getWallet: async () => ({ data: { points: 10, signInPoints: 10 } }),
    getWalletRecords: async () => {
      throw new Error('offline')
    }
  })
  await page.load()
  assert.equal(page.info.signInPoints, 10)
  assert.equal(page.err, '')
  assert.ok(page.recordsError)
})

test('old wallet responses cannot populate a different session', async () => {
  let resolve
  const pending = new Promise((done) => {
    resolve = done
  })
  const { page, session } = walletRuntime({
    getWallet: () => pending,
    getWalletRecords: async () => ({ data: { records: [] } })
  })
  const request = page.load()
  session.userInfo = { id: 'new-worker' }
  resolve({ data: { points: 99, signInPoints: 10 } })
  await request
  assert.equal(page.info, null)
})

test('personal-center sign-in submits once and immediately updates points and cumulative days', async () => {
  let resolve,
    calls = 0
  const pending = new Promise((done) => {
    resolve = done
  })
  const { page, toasts } = mineRuntime({
    signIn: () => {
      calls++
      return pending
    }
  })
  page.wallet = { points: 5, signedToday: false, signInDays: 2, signInPoints: 17 }
  page.walletReady = true
  assert.equal(page.signInLabel, '签到 +17 积分')
  const request = page.signIn()
  await page.signIn()
  assert.equal(calls, 1)
  resolve({ data: { points: 17, totalPoints: 22, signInDays: 3 } })
  await request
  assert.equal(page.wallet.signedToday, true)
  assert.equal(page.wallet.points, 22)
  assert.equal(page.wallet.signInDays, 3)
  assert.equal(page.signInLabel, '今日已签到')
  assert.equal(toasts[0].title, '+17 积分')
  assert.equal(page.signing, false)
  await page.signIn()
  assert.equal(calls, 1)
})

test('sign-in requires loaded account data and a failed request remains retryable', async () => {
  let calls = 0
  const { page } = mineRuntime({ signIn: async () => { calls++; throw new Error('offline') } })
  await page.signIn()
  assert.equal(calls, 0)
  page.walletReady = true
  page.wallet = { points: 12, signedToday: false, signInDays: 2 }
  await page.signIn()
  assert.equal(page.signing, false)
  assert.equal(page.wallet.points, 12)
  assert.equal(page.wallet.signInDays, 2)
  assert.equal(page.wallet.signedToday, false)
  await page.signIn()
  assert.equal(calls, 2)
})

test('a sign-in completed on another device refreshes the personal-center status', async () => {
  const { page } = mineRuntime({
    signIn: async () => { throw { code: 409 } },
    getWallet: async () => ({ data: { points: 22, signedToday: true, signInDays: 3 } })
  })
  page.walletReady = true
  page.wallet = { points: 12, signedToday: false, signInDays: 2 }
  await page.signIn()
  assert.equal(page.wallet.signInDays, 3)
  assert.equal(page.wallet.points, 22)
  assert.equal(page.wallet.signedToday, true)
  assert.equal(page.signing, false)
})

test('account changes discard pending sign-in data without blocking the new account', async () => {
  let resolve
  const pending = new Promise(done => { resolve = done })
  const { page, session, toasts } = mineRuntime({
    signIn: () => pending,
    getWallet: async () => ({ data: { points: 50, signedToday: false, signInDays: 0 } })
  })
  page.walletReady = true
  page.wallet = { points: 5, signedToday: false, signInDays: 2 }
  const request = page.signIn()
  session.userInfo = { id: 'new-worker' }
  page.refreshProfile = () => {}
  page.loadAccount()
  await new Promise(setImmediate)
  assert.equal(page.wallet.points, 50)
  resolve({ data: { points: 10, totalPoints: 15, signInDays: 3 } })
  await request
  assert.equal(page.wallet.points, 50)
  assert.equal(page.wallet.signInDays, 0)
  assert.equal(page.wallet.signedToday, false)
  assert.equal(page.signing, false)
  assert.equal(toasts.length, 0)
})

test('the points page requests recent transactions and displays Beijing timestamps', async () => {
  let params
  const { page } = walletRuntime({
    getWallet: async () => ({ data: { points: 22 } }),
    getWalletRecords: async input => {
      params = input
      return { data: { records: [{ id: 'latest', amount: 10, createdAt: '2026-11-14T16:05:00Z' }] } }
    }
  })
  await page.load()
  assert.equal(params.page, 1)
  assert.equal(params.pageSize, 30)
  assert.equal(page.records[0].id, 'latest')
  assert.equal(page.formatRecordTime(page.records[0].createdAt), '2026-11-15 00:05')
  assert.equal(page.formatRecordTime(Date.parse('2026-11-14T16:05:00Z')), '2026-11-15 00:05')
  assert.equal(page.formatRecordTime(null), '—')
  assert.equal(page.formatRecordTime('invalid'), '—')
})
