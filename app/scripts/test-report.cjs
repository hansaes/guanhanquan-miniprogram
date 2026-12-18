const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { defaults } = require('../../cloudfunctions/api/content')
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/pages/report/report.vue'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'component =')

function setup(overrides = {}) {
  const calls = { submits: [], uploads: [], toasts: [] }
  const api = {
    getJobDetail: async () => ({ data: { id: 'post', title: '测试岗位', status: 1 } }),
    uploadFile: async path => { calls.uploads.push(path); return 'uploaded:' + path },
    submitReport: async data => { calls.submits.push(data); return { data: { id: 'report' } } },
    ...overrides
  }
  const context = vm.createContext({ content: {}, dictionary: () => defaults.dictionaries.reportTypes.slice().reverse(), salaryText: () => '', requireLogin: () => true, loadContent: async () => {}, api, uni: { showToast: data => calls.toasts.push(data.title) } })
  vm.runInContext(source, context)
  const component = context.component
  const page = component.data()
  for (const [name, fn] of Object.entries(component.methods)) page[name] = fn.bind(page)
  Object.defineProperty(page, 'reportTypes', { get: component.computed.reportTypes.bind(page) })
  page.jobId = 'post'
  return { page, calls, api, context }
}

test('report requires explicit type and five characters; reordered options submit stable value', async () => {
  const { page, calls } = setup()
  await page.load()
  page.reason = '招聘人员要求预先交费'
  await page.submit()
  assert.equal(calls.submits.length, 0)
  assert.equal(calls.toasts[0], '请选择举报类型')
  page.selectType(9)
  page.reason = '太短'
  await page.submit()
  assert.equal(calls.submits.length, 0)
  page.reason = '  招聘人员要求预先交费  '
  await page.submit()
  assert.equal(calls.submits[0].reportType, 9)
  assert.equal(calls.submits[0].reason, '招聘人员要求预先交费')
  assert.equal(page.submitted, true)
  await page.submit()
  assert.equal(calls.submits.length, 1)
})

test('submission locks edits and repeated taps; retry preserves images and reuses successful uploads', async () => {
  const { page, calls, api } = setup()
  await page.load()
  page.selectType(7); page.reason = '实际工资低于招聘时的约定'; page.images = ['one', 'two']
  let release
  api.submitReport = async data => { calls.submits.push(data); await new Promise(resolve => { release = resolve }); throw Error('offline') }
  const first = page.submit()
  await new Promise(resolve => setImmediate(resolve))
  page.selectType(11); page.remove(0)
  await page.submit()
  assert.equal(page.reportType, 7)
  assert.equal(page.images.length, 2)
  assert.equal(calls.submits.length, 1)
  release(); await first
  assert.equal(page.submitted, false)
  api.submitReport = async data => { calls.submits.push(data); return { data: { alreadyReported: true } } }
  await page.submit()
  assert.equal(calls.uploads.length, 2)
  assert.equal(page.alreadyReported, true)
  assert.equal(page.submitted, true)
})

test('load failure is retryable and blocks submission; missing, hidden and owned posts are rejected', async () => {
  const { page, calls, api } = setup({ getJobDetail: async () => { throw Error('网络不可用') } })
  await page.load()
  assert.equal(page.error, '网络不可用')
  page.selectType(1); page.reason = '这个招聘信息不真实'
  await page.submit()
  assert.equal(calls.submits.length, 0)
  for (const data of [null, { status: 6 }, { status: 1, isOwner: true }]) {
    api.getJobDetail = async () => ({ data })
    await page.load()
    assert.ok(page.error)
  }
  api.getJobDetail = async () => ({ data: { status: 1 } })
  await page.load()
  assert.equal(page.error, '')
  await page.submit()
  assert.equal(calls.submits.length, 1)
})
