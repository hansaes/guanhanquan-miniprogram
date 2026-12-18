const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8')
const moduleSource = source => source.replace(/^import[\s\S]*?from ['"][^'"]+['"]/gm, '').replace(/^export /gm, '')

function runtime({ mode = 'debug', version = 'develop', key = 'test-session-key', failure = false, scene = 1001, h5 = false } = {}) {
  const storage = new Map()
  const requests = []
  const state = { authReady: false, userInfo: null }
  const context = vm.createContext({
    env: { MODE: mode, VITE_API_BASE: 'http://test/api', VITE_DEBUG_SESSION_KEY: key },
    wx: { getAccountInfoSync: () => ({ miniProgram: { envVersion: version } }) },
    uni: {
      getLaunchOptionsSync: () => ({ scene }),
      getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value), removeStorageSync: key => storage.delete(key),
      showToast() {},
      login() { throw new Error('Debug session must not call WeChat login') },
      request(options) {
        requests.push(options)
        if (failure) return options.fail(new Error('offline'))
        options.success({ data: { success: true, data: { user: { id: 'debug-user', nickname: '测试工友' }, token: 'debug-user-token' } } })
      }
    },
    clearAuth() { state.userInfo = null; storage.delete('token'); storage.delete('ghq_user') },
    getUser: () => storage.get('ghq_user'),
    setUser(user) { state.userInfo = user; storage.set('ghq_user', user) },
    promptLogin() { throw new Error('Unexpected login prompt') }
  })
  vm.runInContext(moduleSource(read('config.js').replaceAll('import.meta.env', 'env')), context)
  vm.runInContext(moduleSource(read('utils/share.js')), context)
  const otherPlatform = h5 ? /\/\/ #ifdef MP-WEIXIN[\s\S]*?\/\/ #endif/g : /\/\/ #ifdef H5[\s\S]*?\/\/ #endif/g
  vm.runInContext(moduleSource(read('utils/debug-session.js')).replace(otherPlatform, ''), context)
  vm.runInContext(moduleSource(read('api/cloud.js')), context)
  return { context, storage, requests, state }
}

test('only debug builds on development mini programs enable automatic test sessions', () => {
  assert.equal(runtime().context.isDebugSessionEnabled(), true)
  for (const options of [{ mode: 'production' }, { mode: 'development' }, { mode: 'demo' }, { version: 'trial' }, { version: 'release' }, { key: '' }]) {
    assert.equal(runtime(options).context.isDebugSessionEnabled(), false)
  }
})

test('web demo starts a persistent test session without sending a debug key or previous token', async () => {
  const { context, storage, requests } = runtime({ mode: 'demo', key: '', h5: true })
  assert.equal(context.isDebugSessionEnabled(), true)
  storage.set('token', 'old-token')
  await context.callApi('/auth/login', 'POST', {})
  assert.equal(requests[0].url, 'http://test/api/auth/debug-login')
  assert.equal(requests[0].header['X-Debug-Session-Key'], undefined)
  assert.equal(requests[0].header.Authorization, undefined)
  const clientId = requests[0].data.clientId
  await context.callApi('/auth/login', 'POST', {})
  assert.equal(requests[1].data.clientId, clientId)
  await context.callApi('/jobs/list')
  assert.equal(requests[2].header.Authorization, 'Bearer debug-user-token')
  assert.equal(requests[2].header['X-Debug-Session-Key'], undefined)
})

test('normal web builds cannot enable demo login through a stray debug key', () => {
  for (const mode of ['production', 'development']) {
    assert.equal(runtime({ mode, h5: true }).context.isDebugSessionEnabled(), false)
  }
})

test('automatic login reuses the test device, uses a server-issued token and sends the key only to the login endpoint', async () => {
  const { context, storage, requests } = runtime()
  storage.set('token', 'stale-token')
  const result = await context.callApi('/auth/login', 'POST', {})
  assert.equal(result.data.user.id, 'debug-user')
  assert.equal(requests[0].url, 'http://test/api/auth/debug-login')
  assert.equal(requests[0].header.Authorization, undefined)
  assert.equal(requests[0].header['X-Debug-Session-Key'], 'test-session-key')
  const client = requests[0].data.clientId
  await context.callApi('/auth/login', 'POST', {})
  assert.equal(requests[1].data.clientId, client)
  assert.equal(storage.get('token'), 'debug-user-token')
  await context.callApi('/jobs/list', 'GET', { page: 1, keyword: '', regionCode: undefined })
  assert.equal(requests[2].url, 'http://test/api/jobs/list')
  assert.equal(requests[2].header.Authorization, 'Bearer debug-user-token')
  assert.equal(requests[2].header['X-Debug-Session-Key'], undefined)
  assert.equal(Object.keys(requests[2].data).length, 1)
  await context.callApi('/jobs/create', 'POST', { title: '', optional: null })
  assert.equal(requests[3].data.optional, null)
  context.resetDebugClient()
  assert.notEqual(context.debugClientId(), client)
})

for (const failure of [false, true]) test('startup session ' + (failure ? 'failure clears stale identity and permits retry' : 'authenticates all normal gates'), async () => {
  const { context, storage, state } = runtime({ failure })
  storage.set('ghq_user', { id: 'old-production-user' })
  storage.set('token', 'old-production-token')
  storage.set('ghq_api_environment', 'http://production/api')
  context.api = { login: () => context.callApi('/auth/login', 'POST', {}) }
  const source = moduleSource(read('App.vue').match(/<script>([\s\S]*?)<\/script>/)[1]).replace('default {', 'var component = {')
  vm.runInContext(source, context)
  await context.component.methods.syncUser.call({ $store: { commit(name, value) { state[name === 'setAuthReady' ? 'authReady' : 'userInfo'] = value } } })
  assert.equal(state.authReady, true)
  assert.equal(state.userInfo?.id || null, failure ? null : 'debug-user')
  assert.equal(storage.get('ghq_api_environment'), 'http://test/api')
  assert.notEqual(storage.get('token'), 'old-production-token')
})

test('normal builds never automatically create a test session', async () => {
  const { context, state, requests } = runtime({ mode: 'production' })
  context.api = { login() { throw new Error('Unexpected test login') } }
  vm.runInContext(moduleSource(read('App.vue').match(/<script>([\s\S]*?)<\/script>/)[1]).replace('default {', 'var component = {'), context)
  await context.component.methods.syncUser.call({ $store: { commit(name, value) { state.authReady = value } } })
  assert.equal(state.authReady, true)
  assert.equal(state.userInfo, null)
  assert.equal(requests.length, 0)
})

test('timeline preview never creates a debug identity or restores a stored user', async () => {
  const { context, storage, state, requests } = runtime({ scene: 1154 })
  storage.set('ghq_user', { id: 'previous-user' })
  storage.set('token', 'previous-token')
  context.api = { login() { throw new Error('Timeline preview cannot log in') } }
  vm.runInContext(moduleSource(read('App.vue').match(/<script>([\s\S]*?)<\/script>/)[1]).replace('default {', 'var component = {'), context)
  await context.component.methods.syncUser.call({ $store: { commit(name, value) { state.authReady = value } } })
  assert.equal(state.authReady, true)
  assert.equal(state.userInfo, null)
  assert.equal(storage.has('token'), false)
  assert.equal(requests.length, 0)
})
