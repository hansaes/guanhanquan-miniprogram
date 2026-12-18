const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function runtime({ debug = true, platform = 'android', enableDebug = false, h5 = false, version = 'develop' } = {}) {
  const requests = [], modals = [], toasts = [], warnings = []
  const context = vm.createContext({
    HTTP_API_BASE: debug ? 'http://test/api' : 'https://api.example.com/api', DEV_API_BASE: '', DEBUG_SESSION_KEY: debug ? 'session-secret' : '', API_TIMEOUT: 15000,
    __MP_BUILD_ID__: 'TESTBUILD',
    isDebugSessionEnabled: () => debug,
    console: { warn: (...args) => warnings.push(args) },
    wx: {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: version } }),
      getAppBaseInfo: () => ({ enableDebug }),
      getDeviceInfo: () => ({ platform }),
      setEnableDebug() { throw new Error('Must not change the phone debug setting') }
    },
    uni: {
      getStorageSync: () => 'private-user-token',
      request: options => requests.push(options),
      uploadFile: options => requests.push(options),
      showModal: options => modals.push(options),
      showToast: options => toasts.push(options)
    }
  })
  let source = fs.readFileSync(path.join(__dirname, '../src/api/cloud.js'), 'utf8')
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]/gm, '').replace(/^export /gm, '')
  if (h5) source = source.replace(/\/\/ #ifdef MP-WEIXIN[\s\S]*?\/\/ #endif/g, '')
  vm.runInContext(source, context)
  const fail = async (detail, method = 'GET', endpoint = '/content/ui', errno = 600001) => {
    const pending = context.callApi(endpoint, method, { privateField: 'not-for-logging' })
    requests.at(-1).fail({ errMsg: detail, errno })
    return assert.rejects(pending, err => err.reported && err.networkError && err.errMsg === detail)
  }
  return { context, requests, modals, toasts, warnings, fail }
}

test('HTTP phone preview failures explain the debug switch once across concurrent startup requests', async () => {
  const r = runtime()
  await Promise.all(['/content/ui', '/categories/list', '/banners/list', '/auth/debug-login'].map(endpoint =>
    r.fail('request:fail', endpoint.includes('login') ? 'POST' : 'GET', endpoint)))
  assert.equal(r.requests.length, 4)
  assert.equal(r.modals.length, 1)
  assert.equal(r.toasts.length, 0)
  assert.match(r.modals[0].content, /右上角.*打开调试/)
  assert.equal(r.modals[0].showCancel, false)
})

test('explicit domain errors explain the configuration and never silently retry writes', async () => {
  const r = runtime({ enableDebug: true })
  await r.fail('request:fail url not in domain list', 'POST', '/jobs/create')
  assert.equal(r.requests.length, 1)
  assert.equal(r.modals.length, 1)
  assert.match(r.modals[0].title, /开启手机调试/)
})

test('production domain failures request configuration repair without test instructions', async () => {
  const r = runtime({ debug: false, version: 'release' })
  await r.fail('request:fail url not in domain list')
  assert.match(r.modals[0].content, /服务器域名和 HTTPS/)
  assert.doesNotMatch(r.modals[0].content, /打开调试|api\.example|600001/)
})

for (const [detail, expected] of [
  ['request:fail Error Domain=NSURLErrorDomain Code=-1001 "The request timed out." NSErrorFailingURLStringKey=https://api.example.com/api/content/ui', '请求超时，请重试'],
  ['request:fail net::ERR_NAME_NOT_RESOLVED URL=https://api.example.com/api/content/ui', '域名解析失败，请检查网络'],
  ['request:fail SSL handshake failed URL: https://api.example.com/api/content/ui', '安全连接失败，请检查网络'],
  ['request:fail offline url=https://api.example.com/api/content/ui', '网络连接失败，请检查网络']
]) test('an HTTPS URL in a transport error is not a domain rejection: ' + expected, async () => {
  const r = runtime({ debug: false, version: 'release' })
  await r.fail(detail)
  assert.equal(r.modals.length, 0)
  assert.equal(r.toasts[0].title, expected)
})

test('trial reports the startup endpoint and native error code without request data', async () => {
  const r = runtime({ debug: false, version: 'trial' })
  await r.fail('request:fail url not in domain list https://api.example.com/api/content/ui?token=private-query', 'GET', '/content/ui?token=private-query', 600002)
  assert.match(r.modals[0].content, /api\.example\.com/)
  assert.match(r.modals[0].content, /首页配置/)
  assert.match(r.modals[0].content, /600002/)
  assert.match(r.modals[0].content, /体验版 TESTBUILD/)
  assert.doesNotMatch(JSON.stringify([r.modals, r.warnings]), /private-query|private-user-token|session-secret|not-for-logging/)
})

test('native domain errno identifies a blocked request even without account information or error text', async () => {
  const r = runtime({ debug: false })
  r.context.wx.getAccountInfoSync = () => { throw new Error('unavailable') }
  await r.fail('request:fail', 'GET', '/other/private-id', 600002)
  assert.match(r.modals[0].content, /微信拦截了请求/)
  assert.match(r.modals[0].content, /600002/)
  assert.match(r.modals[0].content, /版本未知 TESTBUILD/)
  assert.doesNotMatch(r.modals[0].content, /private-id/)
})

test('a preview of the HTTPS build identifies itself and distinguishes cronet errors from a domain rejection', async () => {
  const r = runtime({ debug: false, version: 'develop' })
  await r.fail('request:fail net::ERR_NAME_NOT_RESOLVED')
  assert.match(r.modals[0].content, /开发版 TESTBUILD/)
  assert.match(r.modals[0].content, /域名解析失败/)
  assert.match(r.modals[0].content, /600001/)
  assert.doesNotMatch(r.modals[0].content, /微信拦截/)
})

test('trial shows the transport error for a failed banner request and coalesces simultaneous failures', async () => {
  const r = runtime({ debug: false, version: 'trial' })
  await Promise.all([r.fail('request:fail net::ERR_CERT_DATE_INVALID url=https://api.example.com', 'GET', '/banners/list'), r.fail('request:fail')])
  assert.equal(r.modals.length, 1)
  assert.match(r.modals[0].content, /安全连接失败/)
  assert.match(r.modals[0].content, /首页轮播/)
  assert.match(r.modals[0].content, /ERR_CERT_DATE_INVALID/)
  assert.doesNotMatch(r.modals[0].content, /微信域名校验/)
})

for (const [reason, message] of [
  ['request:fail timeout', '请求超时，请重试'],
  ['request:fail net::ERR_INTERNET_DISCONNECTED', '网络连接失败，请检查网络']
]) test('known transport error is not misreported as a domain error: ' + reason, async () => {
  const r = runtime()
  await r.fail(reason)
  assert.equal(r.modals.length, 0)
  assert.equal(r.toasts[0].title, message)
})

for (const options of [{ platform: 'devtools' }, { h5: true }, { enableDebug: true }]) {
  test('generic failure uses a network message where phone debug is not required: ' + JSON.stringify(options), async () => {
    const r = runtime(options)
    await r.fail('request:fail connection refused')
    assert.equal(r.modals.length, 0)
    assert.equal(r.toasts[0].title, '网络连接失败，请检查网络')
  })
}

test('diagnostics omit payloads, tokens and URLs and a later request can succeed', async () => {
  const r = runtime()
  await r.fail('request:fail https://test/?s=private-query', 'POST', '/jobs/create?x=private-query')
  assert.doesNotMatch(JSON.stringify(r.warnings), /private-query|private-user-token|session-secret|not-for-logging/)
  r.modals[0].complete()
  const pending = r.context.callApi('/content/ui')
  r.requests.at(-1).success({ data: { success: true, data: { brandName: '核电海工' } } })
  assert.equal((await pending).data.brandName, '核电海工')
})

test('uploads use the same domain guidance and are not retried', async () => {
  const r = runtime()
  const pending = r.context.uploadToCloud('/tmp/photo.png')
  r.requests[0].fail({ errMsg: 'uploadFile:fail url not in domain list' })
  await assert.rejects(pending, err => err.reported)
  assert.equal(r.modals.length, 1)
  assert.equal(r.requests.length, 1)
})
test('empty write fields reach both HTTP and cloud-compatible transports for clearing location', async () => {
  for (const http of [true, false]) {
    const r = runtime()
    if (!http) { r.context.HTTP_API_BASE = ''; r.context.DEV_API_BASE = 'http://dev' }
    const pending = r.context.callApi('/jobs/update/id', 'PUT', { contentFormat: 'post', workArea: '', images: [] })
    assert.equal(r.requests[0].data.workArea, '')
    assert.equal(r.requests[0].data.images.length, 0)
    r.requests[0].success({ statusCode: 200, data: { success: true, data: { id: 'id' } } })
    await pending
  }
})
