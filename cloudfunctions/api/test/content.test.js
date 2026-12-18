const assert = require('node:assert/strict')
process.env.ADMIN_INIT_PASSWORD = 'content-test-pass'
const mock = require('./mock-cloud')
const { handle } = require('../router')
const L = require('../lib')
const call = (method, path, data = {}, token = '', openid = '') =>
  handle({ method, path, data, token, openid, cloud: mock.fakeSdk })

async function main() {
  mock.reset()
  const login = await call('POST', '/admin/login', {
    username: 'admin',
    password: 'content-test-pass'
  })
  const token = login.data.token
  assert.equal((await call('GET', '/admin/content')).code, 401)
  const initial = (await call('GET', '/content/ui')).data
  assert.deepEqual(initial.tabs, ['首页', '发布招工', '我的'])
  await L.setConfig('uiContent', { dictionaries: { accommodation: [{ value: 2, label: '提供住宿' }, { value: 1, label: '管吃住' }, { value: 3, label: '不包' }, { value: 4, label: '面议' }] } })
  const upgraded = (await call('GET', '/content/ui')).data.dictionaries
  assert.deepEqual(upgraded.accommodation.map(row => row.value), [2, 1, 3, 4, 5])
  assert.equal(upgraded.accommodation[0].label, '提供住宿')
  assert.equal(upgraded.medicalExamCosts[0].value, 'employer')
  await L.setConfig('uiContent', { dictionaries: { reportTypes: [{ value: 5, label: '其他问题' }, { value: 1, label: '虚假招工' }, ...initial.dictionaries.reportTypes.filter(row => [2, 3, 4].includes(row.value))] } })
  const reportTypes = (await call('GET', '/content/ui')).data.dictionaries.reportTypes
  assert.equal(reportTypes[0].value, 5)
  assert.equal(reportTypes[1].label, '虚假招工')
  assert.deepEqual(reportTypes.slice(5).map(row => row.value), [7, 8, 9, 10, 11])
  assert.equal(reportTypes.some(row => row.value === 6), false, 'appeals must not become post report types')
  await L.setConfig('uiContent', { tabs: ['找活', '发招工', '求职', '个人中心'] })
  assert.deepEqual((await call('GET', '/content/ui')).data.tabs, ['找活', '发招工', '个人中心'])
  assert.deepEqual((await call('GET', '/admin/content', {}, token)).data.tabs, ['找活', '发招工', '个人中心'])
  const changed = JSON.parse(JSON.stringify(initial))
  changed.badges.urgent = '急聘'
  changed.tabs = ['找活', '发招工', '求职', '个人中心']
  changed.services[0].path = '/pages/unknown/page'
  changed.dictionaries.payTypes.reverse()
  changed.dictionaries.payTypes.find((x) => x.value === 2).label = '按月结算'
  assert.equal((await call('PUT', '/admin/content', changed)).code, 401)
  assert.equal((await call('PUT', '/admin/content', changed, token)).success, true)
  const live = (await call('GET', '/content/ui')).data
  assert.equal(live.badges.urgent, '急聘')
  assert.deepEqual(live.tabs, ['找活', '发招工', '个人中心'])
  const updated = { ...changed, tabs: ['首页', '发布', '我的'] }
  assert.equal((await call('PUT', '/admin/content', updated, token)).success, true)
  assert.deepEqual((await call('GET', '/content/ui')).data.tabs, updated.tabs)
  assert.equal((await call('PUT', '/admin/content', { ...updated, tabs: ['首页'] }, token)).success, false)
  assert.equal(live.shortcuts.length, 0)
  assert.equal(live.services[0].path, '/pages/employer/certification')
  assert.equal(live.dictionaries.payTypes.find((x) => x.value === 2).label, '按月结算')
  assert.equal((await call('GET', '/admin/content', {}, token)).data.shortcuts.length, 0)
  const invalid = JSON.parse(JSON.stringify(changed))
  invalid.dictionaries.payTypes[0].value = invalid.dictionaries.payTypes[1].value
  assert.equal((await call('PUT', '/admin/content', invalid, token)).success, false)
  assert.equal((await call('GET', '/content/ui')).data.dictionaries.payTypes[0].value, 5)
  const custom = (await call('GET', '/admin/content', {}, token)).data
  custom.dictionaries.payTypes.push({ value: 6, label: '每周结算' })
  custom.dictionaries.reportTypes.push({ value: 12, label: '联系方式不实' })
  custom.dictionaries.payTypes = custom.dictionaries.payTypes.filter(row => row.value !== 2)
  assert.equal((await call('PUT', '/admin/content', custom, token)).success, true)
  const published = (await call('GET', '/content/ui')).data
  assert.ok(published.dictionaries.payTypes.some(row => row.value === 6))
  assert.ok(!published.dictionaries.payTypes.some(row => row.value === 2))
  assert.equal(published.dictionaryHistory.payTypes.find(row => row.value === 2).label, '按月结算')
  const reload = (await call('GET', '/admin/content', {}, token)).data
  assert.equal(reload.dictionaries.payTypes.find(row => row.value === 2).enabled, false)
  assert.equal((await call('PUT', '/admin/content', reload, token)).success, true)
  assert.ok(!(await call('GET', '/content/ui')).data.dictionaries.payTypes.some(row => row.value === 2))
  const invalidUnit = JSON.parse(JSON.stringify(reload))
  invalidUnit.dictionaries.salaryUnits.push({ value: 5, label: '元/周' })
  assert.equal((await call('PUT', '/admin/content', invalidUnit, token)).success, false)
  const invalidReport = JSON.parse(JSON.stringify(reload))
  invalidReport.dictionaries.reportTypes.push({ value: 6, label: '错误复用' })
  assert.equal((await call('PUT', '/admin/content', invalidReport, token)).success, false)
  reload.dictionaries.payTypes.find(row => row.value === 2).enabled = true
  assert.equal((await call('PUT', '/admin/content', reload, token)).success, true)
  assert.ok((await call('GET', '/content/ui')).data.dictionaries.payTypes.some(row => row.value === 2))
  const reportJob = await L.db().collection('jobs').add({ data: { title: '自定义类型举报', ownerOpenid: 'publisher', status: 1 } })
  assert.equal((await call('POST', '/reports/create', { jobId: reportJob._id, reportType: 12, reason: '测试联系方式不正确' }, '', 'reporter')).success, true)
  reload.dictionaries.reportTypes.find(row => row.value === 12).enabled = false
  assert.equal((await call('PUT', '/admin/content', reload, token)).success, true)
  assert.equal((await call('POST', '/reports/create', { jobId: reportJob._id, reportType: 12, reason: '测试联系方式不正确' }, '', 'reporter2')).success, false)
  assert.equal((await call('GET', '/admin/reports', { reportType: 12 }, token)).data.total, 1)
  assert.equal(
    (
      await call(
        'POST',
        '/admin/categories',
        { id: 'hanjie', name: '焊接工', sort: 2, enabled: true },
        token
      )
    ).success,
    true
  )
  let categories = (await call('GET', '/categories/list')).data
  assert.equal(categories.length, 7)
  assert.equal(categories.find((x) => x.id === 'hanjie').name, '焊接工')
  assert.ok(categories.find((x) => x.id === 'hanjie').aliases.includes('焊工'))
  await L.db()
    .collection('resumes')
    .add({
      data: {
        name: '历史简历',
        jobTypes: ['焊工'],
        status: 0,
        reviewStatus: 1
      }
    })
  assert.equal((await call('GET', '/categories/workers/list/hanjie')).data.total, 1)
  await call(
    'POST',
    '/admin/categories',
    { id: 'hanjie', name: '焊接工', sort: 2, enabled: false },
    token
  )
  assert.equal(
    (await call('GET', '/categories/list')).data.some((x) => x.id === 'hanjie'),
    false
  )
  assert.equal((await call('GET', '/admin/categories', {}, token)).data.length, 7)
  await L.db()
    .collection('jobs')
    .add({
      data: {
        title: '老数据日薪',
        salary: 600,
        status: 1,
        expireAt: Date.now() + 86400000,
        employerVerified: true
      }
    })
  await L.db()
    .collection('jobs')
    .add({
      data: {
        title: '月薪',
        salary: 18000,
        salaryUnit: 3,
        status: 1,
        expireAt: Date.now() + 86400000
      }
    })
  const salaries = (await call('GET', '/jobs/list', { sort: 'salary', minSalary: 500 }, '', 'reader')).data
    .records
  assert.equal(salaries.length, 1)
  assert.equal(salaries[0].title, '老数据日薪')
  assert.equal((await call('GET', '/jobs/list', { verified: true }, '', 'reader')).data.records.length, 1)
  console.log(
    'Content configuration, permissions, stable enums, category aliases and salary filtering: passed'
  )
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
