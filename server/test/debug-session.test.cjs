const recruitmentFields = require('../../cloudfunctions/api/test/job-fixture')
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { Pool } = require('pg')
const { migrate } = require('../db/migrate.cjs')
const { createDatabase } = require('../db/index.cjs')
const { build } = require('../build.cjs')
const { seedReferenceData } = require('../seed.cjs')
const { seedDebugData } = require('../debug-session.cjs')

test('debug accounts exercise business flows in an isolated database', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const namespace = 'debug_test_' + randomUUID().replaceAll('-', '')
  const root = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  await root.query(`CREATE SCHEMA "${namespace}"`)
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${namespace}`, max: 8 })
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'ghq-debug-test-'))
  let app
  t.after(async () => {
    if (app) await app.close()
    await pool.end()
    await root.query(`DROP SCHEMA "${namespace}" CASCADE`)
    await root.end()
    await rm(uploadDir, { recursive: true, force: true })
  })
  await migrate(pool)
  const db = createDatabase(pool)
  const config = {
    adminSecret: 'a'.repeat(40), userSecret: 'u'.repeat(40), contactKey: 'c'.repeat(40), phoneSalt: 'p'.repeat(40),
    adminInitUsername: 'fixture_admin', adminInitPassword: 'integration-admin-password', publicBaseUrl: 'http://localhost/api',
    origins: [], uploadDir, production: true, debugMode: true, debugSessionKey: 'd'.repeat(40), wechat: {}
  }
  const wechat = {
    exchangeCode() { throw new Error('Debug mode must never call WeChat') },
    cloudFor: () => ({}),
    verifyAndDecryptPayment() { throw new Error('Debug mode must never accept real payments') }
  }
  app = await build({ config, db, pool, wechat })
  await seedReferenceData(db)
  await seedDebugData(db, config)
  await seedDebugData(db, config)
  assert.equal((await db.collection('jobs').count()).total, 3)
  const keyHeaders = { 'x-debug-session-key': config.debugSessionKey }
  const request = async (method, route, payload, token, expected = 200, headers = {}) => {
    const response = await app.inject({ method, url: '/api' + route, headers: { ...headers, ...(token ? { authorization: 'Bearer ' + token } : {}) }, ...(payload === undefined ? {} : { payload }) })
    assert.equal(response.statusCode, expected, route + ': ' + response.body)
    return response.json()
  }
  const login = (clientId) => request('POST', '/auth/debug-login', { clientId }, '', 200, keyHeaders)
  let token, otherToken, admin, ownJob, publicJob

  await t.test('guarded session creates a stable user and grants no administrator privileges', async () => {
    await request('POST', '/auth/debug-login', { clientId: 'test-client-000000001' }, '', 401)
    await request('POST', '/auth/debug-login', { clientId: 'test-client-000000001' }, '', 401, { 'x-debug-session-key': 'wrong' })
    await request('POST', '/auth/debug-login', { clientId: '../../admin' }, '', 400, keyHeaders)
    const session = (await login('test-client-000000001')).data
    token = session.token
    assert.equal(session.user.points, 1000)
    assert.equal(session.user.balance, undefined)
    assert.ok(session.user.phone)
    assert.equal((await login('test-client-000000001')).data.user.id, session.user.id)
    assert.equal((await db.collection('wallet').count()).total, 1)
    otherToken = (await login('test-client-000000002')).data.token
    await request('GET', '/admin/overview', undefined, token, 401)
    await request('GET', '/users/profile', undefined, '', 401, keyHeaders)
    await request('POST', '/auth/login', { code: 'real-code' }, '', 404)
    await request('POST', '/auth/dev-login', {}, '', 404)
    await request('POST', '/pay/wechat/notify', {}, '', 404)
    admin = (await request('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword })).data.token
  })
  await t.test('browse, apply, favorite, unlock and sign in use the normal authenticated APIs', async () => {
    publicJob = (await request('GET', '/jobs/list', undefined, token)).data.records[0].id
    await request('POST', '/jobs/apply/' + publicJob, {}, token)
    await request('POST', '/favorites/toggle', { jobId: publicJob }, token)
    assert.equal((await request('GET', '/favorites/list', undefined, token)).data.total, 1)
    assert.ok((await request('POST', '/jobs/contact/' + publicJob, {}, token)).data.contactPhone)
    await request('POST', '/wallet/sign-in', {}, token)
    const balance = (await request('GET', '/wallet/info', undefined, token)).data.balance
    assert.equal(balance, undefined)
    assert.equal((await login('test-client-000000001')).data.user.balance, balance)
  })
  await t.test('publish, review, modify, promote and delete preserve ownership and accounting', async () => {
    assert.equal((await request('GET', '/users/profile', undefined, token)).data.userType, 'worker')
    ownJob = (await request('POST', '/jobs/create', { ...recruitmentFields, intro: '用于验证完整发布审核流程', title: '测试发布', categoryId: 'guandao', salary: 600, workArea: '厦门', contactName: '测试联系人', contactPhone: '19900000000' }, token)).data.id
    const pending = (await request('GET', '/admin/jobs?status=0', undefined, admin)).data.records.find(j => j.id === ownJob)
    await request('POST', '/admin/jobs/' + ownJob + '/review', { pass: true, expectedVersion: pending.version }, admin)
    await request('POST', '/jobs/top/' + ownJob, { idempotencyKey: randomUUID(), days: 1, dailyCost: 30 }, token)
    await request('POST', '/jobs/refresh/' + ownJob, { idempotencyKey: randomUUID() }, token)
    await request('PUT', '/jobs/update/' + ownJob, { title: '越权' }, otherToken, 403)
    await request('PUT', '/jobs/update/' + ownJob, { title: '修改测试发布' }, token)
    await request('DELETE', '/jobs/delete/' + ownJob, undefined, token)
  })
  await t.test('cash recharge is retired and binding a phone still works', async () => {
    const before = (await db.collection('orders').count()).total
    await request('POST', '/wallet/recharge', { amount: 25.5 }, token, 410)
    assert.equal((await db.collection('orders').count()).total, before)
    assert.equal((await request('POST', '/auth/bind-phone', { code: 'debug-phone' }, token)).data.phone, '19900000000')
  })
  await t.test('image upload, resume, reports and feedback persist under the test user', async () => {
    const boundary = 'ghq-debug-boundary'
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
    const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n`), png, Buffer.from(`\r\n--${boundary}--\r\n`)])
    const uploaded = await app.inject({ method: 'POST', url: '/api/files?dir=avatar', headers: { authorization: 'Bearer ' + token, 'content-type': 'multipart/form-data; boundary=' + boundary }, payload })
    assert.equal(uploaded.statusCode, 200, uploaded.body)
    const image = uploaded.json().data.url
    await request('PUT', '/users/profile', { nickname: '修改后的测试工友', avatar: image }, token)
    await request('PUT', '/workers/profile/update', { name: '测试工友', jobTypes: ['管工'], contactPhone: '19900000000', certificateImages: [image] }, token)
    await request('POST', '/users/real-name', {}, token, 404)
    await request('POST', '/feedback/create', { content: '完整测试反馈', images: [image] }, token)
    await request('POST', '/reports/create', { jobId: publicJob, reportType: 1, reason: '测试举报内容' }, token)
    assert.equal((await request('GET', '/users/profile', undefined, token)).data.nickname, '修改后的测试工友')
  })
  await t.test('disabling debug login and disabling a user both take effect', async () => {
    await request('DELETE', '/users/account', undefined, otherToken)
    await request('POST', '/auth/debug-login', { clientId: 'test-client-000000002' }, '', 403, keyHeaders)
    await request('GET', '/users/profile', undefined, otherToken, 401)
    config.debugMode = false
    await request('POST', '/auth/debug-login', { clientId: 'test-client-000000001' }, '', 404, keyHeaders)
  })
})
