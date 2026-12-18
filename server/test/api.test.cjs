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
const { settlePayment, createRecharge } = require('../payment.cjs')
const L = require('../../cloudfunctions/api/lib')

test('HTTP + PostgreSQL complete business flows', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const namespace = 'api_test_' + randomUUID().replaceAll('-', '')
  const rootPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  await rootPool.query(`CREATE SCHEMA "${namespace}"`)
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${namespace}`, max: 8 })
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'ghq-api-test-'))
  let app
  t.after(async () => {
    if (app) await app.close()
    await pool.end()
    await rootPool.query(`DROP SCHEMA "${namespace}" CASCADE`)
    await rootPool.end()
    await rm(uploadDir, { recursive: true, force: true })
  })
  await migrate(pool)
  const db = createDatabase(pool)
  const config = {
    adminSecret: 'a'.repeat(40), userSecret: 'u'.repeat(40), contactKey: 'c'.repeat(40), phoneSalt: 'p'.repeat(40),
    adminInitUsername: 'fixture_admin', adminInitPassword: 'integration-admin-password', publicBaseUrl: 'http://localhost:3001/api',
    origins: ['http://localhost:5174'], uploadDir, production: false, devLoginKey: 'development-key-12345', wechat: {}
  }
  const wechat = {
    exchangeCode: async code => {
      if (!['employer', 'worker', 'other', 'registration-fields'].includes(code)) throw Object.assign(new Error('invalid login code'), { statusCode: 400 })
      return { openid: code }
    },
    cloudFor: () => ({ openapi: { phonenumber: { getPhoneNumber: async () => ({ phoneInfo: { purePhoneNumber: '13800000000' } }) } } }),
    verifyAndDecryptPayment: () => { throw Object.assign(new Error('invalid signature'), { statusCode: 401 }) }
  }
  app = await build({ config, db, pool, wechat })
  await seedReferenceData(db)
  // Model independent clients so the complete suite does not share one IP quota.
  const clientAddresses = new Map()
  const request = async (method, route, data, token, expected = 200) => {
    const client = token || 'guest'
    if (!clientAddresses.has(client)) clientAddresses.set(client, '192.0.2.' + (clientAddresses.size + 1))
    const response = await app.inject({ method, url: '/api' + route, remoteAddress: clientAddresses.get(client), ...(data === undefined ? {} : { payload: data }), headers: token ? { authorization: 'Bearer ' + token } : {} })
    const body = response.json()
    assert.equal(response.statusCode, expected, route + ': ' + response.body)
    return body
  }
  let admin, employer, worker, other, jobId, appId
  await t.test('authentication rejects spoofed openids and separates admin/user roles', async () => {
    const spoof = await app.inject({ method: 'GET', url: '/api/users/profile', headers: { 'x-openid': 'worker' } })
    assert.equal(spoof.statusCode, 401)
    await request('POST', '/auth/register', {}, undefined, 401)
    await request('POST', '/auth/login', { code: 'invalid' }, undefined, 400)
    employer = (await request('POST', '/auth/login', { code: 'employer' })).data.token
    assert.equal((await request('GET', '/users/profile', undefined, employer)).data.userType, 'worker')
    worker = (await request('POST', '/auth/login', { code: 'worker' })).data.token
    other = (await request('POST', '/auth/login', { code: 'other' })).data.token
    await request('POST', '/admin/login', { username: 'admin', password: config.adminInitPassword }, undefined, 400)
    admin = (await request('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword })).data.token
    await request('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword }, 'expired.invalid')
    await request('GET', '/admin/users', undefined, worker, 401)
    await request('GET', '/users/profile', undefined, admin, 401)
    const hash = (await db.collection('admins').get()).data[0].passwordHash
    assert.ok(hash.startsWith('scrypt:'))
    await request('POST', '/pay/wechat/notify', { resource: {} }, undefined, 401)
  })
  await t.test('admin user export includes every filtered row, complete contacts and an audit entry', async () => {
    await request('POST', '/admin/users/export', {}, undefined, 401)
    await request('POST', '/admin/users/export', {}, worker, 401)
    await request('POST', '/admin/users/export', {status:'invalid'}, admin, 400)
    const ids=[]
    try {
      for(let i=0;i<27;i++) {
        const row=await db.collection('users').add({data:{_openid:'csv-export-'+i,nickname:'导出验收'+i,phone:'13900001111',wechat:'export_wx_'+i,age:30,jobTypes:['guandao'],status:i===26?1:0,createdAt:1700000000000,userType:'worker'}})
        ids.push(row._id)
      }
      const all=(await request('POST','/admin/users/export',{keyword:'导出验收',page:2,pageSize:1},admin)).data
      assert.equal(all.count,27)
      assert.ok(all.filename.endsWith('.csv'));assert.ok(all.content.includes('13900001111'));assert.ok(all.content.includes('export_wx_26'));assert.ok(all.content.includes('管工'))
      const banned=(await request('POST','/admin/users/export',{keyword:'导出验收',status:1},admin)).data
      assert.equal(banned.count,1);assert.ok(banned.content.includes('导出验收26'))
      const visible=(await request('GET','/admin/users?keyword='+encodeURIComponent('导出验收')+'&status=1',undefined,admin)).data
      assert.equal(visible.total,banned.count)
      const wechat=(await request('POST','/admin/users/export',{keyword:'export_wx_26'},admin)).data
      assert.equal(wechat.count,1)
      const empty=(await request('POST','/admin/users/export',{keyword:'没有匹配的导出用户'},admin)).data
      assert.equal(empty.count,0)
      const audit=(await db.collection('auditLogs').where({path:'/admin/users/export'}).get()).data
      assert.equal(audit.length,4)
      assert.ok(!JSON.stringify(audit).includes('13900001111'))
      const chosen = (await request('POST', '/admin/users/export', { ids: [ids[0], ids[26], ids[0]] }, admin)).data
      assert.equal(chosen.count, 2)
      assert.ok(chosen.content.includes('"export_wx_0"'))
      assert.ok(chosen.content.includes('"export_wx_26"'))
      assert.ok(!chosen.content.includes('"export_wx_1"'))
      for (const invalid of [[], null, 'all', [null], [{}], [''], ['bad/id'], ['x'.repeat(129)], Array(10001).fill(ids[0])]) {
        await request('POST', '/admin/users/export', { ids: invalid }, admin, 400)
      }
      await request('POST', '/admin/users/export', { ids: [ids[0], randomUUID()] }, admin, 409)
      await request('POST', '/admin/users/export', { ids: [ids[0]] }, worker, 401)
      const selectedAudit = (await db.collection('auditLogs').where({path:'/admin/users/export'}).get()).data
      assert.equal(selectedAudit.length, 5)
    } finally { await db.collection('users').where({_id:L.cmd().in(ids)}).remove() }
  })
  await t.test('WeChat identity persists across logins and profile updates stay scoped to the user', async () => {
    const before = (await request('GET', '/users/profile', undefined, worker)).data
    const loginAgain = await request('POST', '/auth/login', { code: 'worker', openid: 'employer' })
    assert.equal(loginAgain.data.user.id, before.id)
    assert.equal(loginAgain.data.session_key, undefined)
    for (const nickname of ['', '   ', {}, 'x'.repeat(21)]) {
      await request('PUT', '/users/profile', { nickname }, worker, 400)
    }
    await request('PUT', '/users/profile', { avatar: 'wxfile://temporary-avatar' }, worker, 400)
    await request('PUT', '/users/profile', { avatar: 'https://outside.invalid/photo.png' }, worker, 400)
    const updated = (await request('PUT', '/users/profile', {
      nickname: '  微信工友  ', avatar: '', points: 9999, _openid: 'employer', userType: 'employer'
    }, worker)).data
    assert.equal(updated.nickname, '微信工友')
    assert.equal(updated.id, before.id)
    assert.equal(updated.points, before.points)
    assert.equal(updated.userType, 'employer')
    await request('PUT', '/users/profile', { userType: 'worker' }, worker)
    assert.equal((await request('POST', '/auth/login', { code: 'worker' })).data.user.nickname, '微信工友')
    assert.equal((await request('GET', '/users/profile', undefined, employer)).data.nickname, '')
  })
  await t.test('registration stores birth month and derives age with admin/export visibility and legacy compatibility', async () => {
    const { ageFromBirthMonth, birthMonthRange } = require('../../cloudfunctions/api/birth-month.cjs')
    const range = birthMonthRange()
    const token = (await request('POST', '/auth/login', { code: 'registration-fields' })).data.token
    const fresh = (await request('GET', '/users/profile', undefined, token)).data
    assert.equal(fresh.needsProfile, true)
    assert.equal(fresh.age, null)
    assert.equal(fresh.birthMonth, '')
    assert.equal(fresh.wechat, '')
    await request('POST', '/auth/register', { nickname: '资料测试' }, token, 400)
    const data = { nickname: '资料测试', jobTypes: ['guandao', 'hanjie'], birthMonth: '1994-06', wechat: 'worker_qa_32' }
    const calculatedAge = ageFromBirthMonth(data.birthMonth)
    await request('POST', '/auth/register', { ...data, phone: '13912345678' }, token, 400)
    await request('PUT', '/users/profile', { ...data, phone: '13912345678' }, token)
    assert.equal((await request('GET', '/users/profile', undefined, token)).data.needsProfile, true)
    await request('POST', '/auth/bind-phone', { code: 'phone' }, token)
    for (const patch of [{ jobTypes: [] }, { jobTypes: ['unknown'] }, { jobTypes: ['guandao', 'guandao'] }, { birthMonth: '2020-01' }, { birthMonth: '1900-01' }, { birthMonth: '1994-13' }, { birthMonth: '1994-6' }, { birthMonth: '1994-06-01' }, { birthMonth: null }, { birthMonth: 199406 }, { wechat: 'a b' }, { wechat: 'x'.repeat(65) }]) await request('POST', '/auth/register', { ...data, ...patch }, token, 400)
    await request('POST', '/auth/register', { ...data, birthMonth: undefined, age: 32 }, token, 400)
    const saved = (await request('POST', '/auth/register', { ...data, birthMonth: range.end, wechat: '' }, token)).data
    assert.equal(saved.needsProfile, false)
    assert.equal(saved.wechat, '')
    assert.equal(saved.phone, '13800000000')
    assert.equal(saved.age, 16)
    const edited = (await request('PUT', '/users/profile', { ...data, age: 99 }, token)).data
    assert.equal(edited.age, calculatedAge)
    assert.equal(edited.birthMonth, data.birthMonth)
    assert.deepEqual(edited.jobTypes, data.jobTypes)
    assert.equal(edited.wechat, data.wechat)
    const login = (await request('POST', '/auth/login', { code: 'registration-fields' })).data.user
    assert.equal(login.needsProfile, false)
    assert.equal(login.wechat, data.wechat)
    assert.equal(login.birthMonth, data.birthMonth)
    // Persisted legacy age is only a snapshot; reads must recompute from birth month.
    await db.collection('users').doc(saved.id).update({ data: { age: 18 } })
    assert.equal((await request('GET', '/users/profile', undefined, token)).data.age, calculatedAge)
    await request('PUT', '/users/profile', { age: 40 }, token, 400)
    const list = (await request('GET', '/admin/users?keyword=worker_qa_32', undefined, admin)).data.records
    assert.equal(list.length, 1)
    assert.deepEqual(list[0].jobTypeNames, ['管工', '焊工'])
    assert.equal(list[0].age, calculatedAge)
    assert.equal(list[0].birthMonth, data.birthMonth)
    assert.equal(list[0].phone, '138****0000')
    const details = (await request('GET', '/admin/users/' + saved.id, undefined, admin)).data
    assert.deepEqual(details.jobTypes, data.jobTypes)
    assert.equal(details.wechat, data.wechat)
    assert.equal(details.phone, '13800000000')
    assert.equal(details.birthMonth, data.birthMonth)
    assert.equal(details.age, calculatedAge)
    const csv = (await request('POST', '/admin/users/export', { keyword: data.wechat }, admin)).data.content
    assert.ok(csv.includes('"1994-06","' + calculatedAge + '"'))
    await request('GET', '/admin/users/' + saved.id, undefined, worker, 401)
    await db.collection('categories').doc('hanjie').update({ data: { enabled: false } })
    await request('PUT', '/users/profile', { jobTypes: data.jobTypes, birthMonth: range.start }, token)
    await request('POST', '/auth/register', data, other, 400)
    await db.collection('categories').doc('hanjie').update({ data: { enabled: true } })
    await request('PUT', '/users/profile', { wechat: '' }, token)
    assert.equal((await request('GET', '/users/profile', undefined, token)).data.wechat, '')
    await db.collection('users').doc(saved.id).update({ data: { birthMonth: '', age: 35 } })
    const legacy = (await request('PUT', '/users/profile', { nickname: '旧资料' }, token)).data
    assert.equal(legacy.needsProfile, false)
    assert.equal(legacy.birthMonth, '')
    assert.equal(legacy.age, 35)
    await request('PUT', '/users/profile', { birthMonth: '1991-06' }, token)
    await request('DELETE', '/users/account', undefined, token)
    const deleted = (await request('GET', '/admin/users/' + saved.id, undefined, admin)).data
    assert.equal(deleted.wechat, '')
    assert.equal(deleted.age, null)
    assert.equal(deleted.birthMonth, '')
    assert.deepEqual(deleted.jobTypes, [])
    assert.equal(deleted.phone, '')
  })
  await t.test('job publication moderation search and ownership', async () => {
    const created = await request('POST', '/jobs/create', { ...recruitmentFields, intro: '施工项目招工，负责现场管道安装。', minAge: 18, maxAge: 55, title: '管工', categoryId: 'guandao', salary: 550, workArea: '沈阳', contactName: '张师傅', contactPhone: '13900001111' }, employer)
    jobId = created.data.id
    assert.equal((await request('GET', '/jobs/list', undefined, worker)).data.total, 0)
    const pending = (await request('GET', '/admin/jobs?status=0', undefined, admin)).data.records.find(row => row.id === jobId)
    await request('POST', `/admin/jobs/${jobId}/review`, { pass: true, expectedVersion: pending.version }, admin)
    assert.equal((await request('GET', '/jobs/list?keyword=管工&minSalary=500&maxSalary=600', undefined, worker)).data.total, 1)
    for (const route of ['/jobs/list', '/jobs/recommended/list', '/jobs/nearby/list', '/jobs/latest/list', '/categories/jobs/list/guandao']) {
      const guest = await request('GET', route, undefined, undefined, 401)
      assert.equal(guest.success, false)
      assert.equal(guest.data, null)
      await request('GET', route, undefined, 'expired.invalid', 401)
      await request('GET', route, undefined, worker)
    }
    await request('PUT', `/jobs/update/${jobId}`, { title: '越权改名' }, other, 403)
    const detail = (await request('GET', `/jobs/detail/${jobId}`)).data
    assert.ok(detail.contactPhone.includes('*'))
    assert.equal(detail.contactUnlocked, false)
  })
  await t.test('ordinary accounts publish pending posts with ownership, required introduction and age matching', async () => {
    const payload = { ...recruitmentFields, title: '权限验证', categoryId: 'guandao', salary: 500, workArea: '厦门', contactName: '测试', contactPhone: '13900001111', intro: '负责现场安装，工作时间与待遇按合同约定。', minAge: 20, maxAge: 50 }
    const created = (await request('POST', '/jobs/create', payload, worker)).data
    assert.equal(created.status, 0)
    const owned = (await request('GET', '/jobs/detail/' + created.id, undefined, worker)).data
    const reviewed = (await request('GET', '/admin/jobs/' + created.id, undefined, admin)).data
    for (const [key, value] of Object.entries(recruitmentFields)) {
      assert.equal(owned[key], value, 'owner detail: ' + key)
      assert.equal(reviewed[key], value, 'admin detail: ' + key)
    }
    assert.equal(owned.duration, '3个月')
    for (const field of ['medicalExamCost', 'accommodation', 'travelReimburse', 'workAddress', 'durationUnit']) {
      await request('POST', '/jobs/create', { ...payload, [field]: '' }, worker, 400)
      await request('PUT', '/jobs/update/' + created.id, { [field]: '' }, worker, 400)
    }
    const mine = (await request('GET', '/employers/jobs/list', undefined, worker)).data.records
    assert.ok(mine.some(row => row.id === created.id))
    assert.ok(!mine.some(row => row.id === jobId))
    assert.ok(!(await request('GET', '/jobs/list', undefined, other)).data.records.some(row => row.id === created.id))
    await request('PUT', '/jobs/update/' + created.id, { intro: '修改后仍需审核。' }, worker)
    assert.equal((await request('GET', '/jobs/detail/' + created.id, undefined, worker)).data.medicalExamCost, 'employer')
    await request('PUT', '/jobs/update/' + created.id, { durationUnit: 'long_term', workLanguage: '', criminalRecordReq: 'not_required', accommodation: 5 }, worker)
    const edited = (await request('GET', '/jobs/detail/' + created.id, undefined, worker)).data
    assert.equal(edited.status, 0)
    assert.equal(edited.duration, '长期')
    assert.equal(edited.durationValue, null)
    assert.equal(edited.workLanguage, '')
    assert.equal(edited.accommodation, 5)
    assert.equal(edited.criminalRecordReq, 'not_required')
    await request('PUT', '/jobs/update/' + created.id, { intro: '越权修改。' }, other, 403)
    await request('POST', '/jobs/create', payload, undefined, 401)
    await request('PUT', '/users/profile', { userType: 'admin' }, worker, 400)
    await request('POST', '/jobs/create', { ...payload, intro: '  ' }, employer, 400)
    await request('POST', '/jobs/create', { ...payload, minAge: 56, maxAge: 30 }, employer, 400)
    await request('PUT', '/jobs/update/' + jobId, { intro: '' }, employer, 400)
    const lower = (await request('GET', '/jobs/list?age=18', undefined, worker)).data
    const upper = (await request('GET', '/jobs/list?age=55', undefined, worker)).data
    assert.ok(lower.records.some(row => row.id === jobId))
    assert.ok(upper.records.some(row => row.id === jobId))
    assert.equal((await request('GET', '/jobs/list?age=56', undefined, worker)).data.total, 0)
    await request('GET', '/jobs/list?age=abc', undefined, worker, 400)
    const detail = (await request('GET', '/admin/jobs/' + jobId, undefined, admin)).data
    assert.equal(detail.intro, '施工项目招工，负责现场管道安装。')
    assert.equal(detail.contactPhone, '13900001111')
    assert.equal(detail.minAge, 18)
    assert.equal(detail.maxAge, 55)
    assert.ok(detail.owner.id)
    assert.equal(detail.contactPhoneEnc, undefined)
    await request('GET', '/admin/jobs/' + jobId, undefined, worker, 401)
    const guest = (await request('GET', '/jobs/detail/' + jobId)).data
    assert.equal(guest.intro, detail.intro)
    assert.notEqual(guest.contactPhone, detail.contactPhone)
  })
  await t.test('retired product, real-name and credit endpoints cannot be called', async () => {
    for (const [method, route] of [['GET', '/trainings/list'], ['POST', '/trainings/enroll/old'], ['GET', '/insurances/list'], ['POST', '/insurances/purchase/old'], ['POST', '/users/real-name'], ['GET', '/blacklist/query'], ['GET', '/admin/trainings'], ['GET', '/admin/insurances'], ['GET', '/admin/blacklist'], ['GET', '/admin/appeals']]) {
      await request(method, route, method === 'POST' ? {} : undefined, admin, 404)
    }
    await request('GET', '/admin/verifications?type=real', undefined, admin, 404)
    const content = (await request('GET', '/content/ui')).data
    assert.equal(content.shortcuts.length, 0)
    assert.ok(content.services.every(service => !['realname', 'training', 'insurance', 'blacklist'].includes(service.value)))
  })
  await t.test('concurrent sign-in and contact unlock charge once', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => app.inject({ method: 'POST', url: '/api/wallet/sign-in', headers: { authorization: 'Bearer ' + worker } })))
    assert.equal(responses.filter(r => r.statusCode === 200).length, 1)
    assert.equal(responses.filter(r => r.statusCode === 409).length, 3)
    await db.collection('users').where({ _openid: 'worker' }).update({ data: { points: 50 } })
    await Promise.all(Array.from({ length: 3 }, () => request('POST', `/jobs/contact/${jobId}`, {}, worker)))
    assert.equal((await db.collection('users').where({ _openid: 'worker' }).get()).data[0].points, 45)
    assert.equal((await db.collection('unlocks').count()).total, 1)
  })
  await t.test('application acceptance notifications and favorites', async () => {
    await request('POST', '/auth/bind-phone', { code: 'phone' }, worker)
    const applied = await request('POST', `/jobs/apply/${jobId}`, { coverLetter: '十年施工经验' }, worker)
    appId = applied.data.id
    await request('GET', `/jobs/applicants/list/${jobId}`, undefined, other, 403)
    const applicant = (await request('GET', `/jobs/applicants/list/${jobId}`, undefined, employer)).data.records[0]
    assert.equal(applicant.contactUnlocked, false)
    assert.notEqual(applicant.workerPhone, '13800000000')
    await request('POST', `/jobs/applicants/contact/${jobId}/${appId}`, {}, employer, 402)
    await db.collection('users').where({ _openid: 'employer' }).update({ data: { points: 50 } })
    const contacts = await Promise.all(Array.from({ length: 3 }, () => request('POST', `/jobs/applicants/contact/${jobId}/${appId}`, {}, employer)))
    assert.ok(contacts.every(r => r.data.workerPhone === '13800000000'))
    assert.equal((await request('GET', '/wallet/info', undefined, employer)).data.points, 45)
    await request('PUT', '/users/profile', { showPhone: false }, worker)
    await request('POST', `/jobs/applicants/contact/${jobId}/${appId}`, {}, employer, 403)
    assert.equal((await request('GET', `/jobs/applicants/list/${jobId}`, undefined, employer)).data.records[0].contactUnlocked, false)
    await request('PUT', '/users/profile', { showPhone: true }, worker)
    await request('POST', `/jobs/applicants/accept/${jobId}/${appId}`, {}, employer)
    await request('POST', '/auth/bind-phone', { code: 'phone' }, other)
    const otherApp = (await request('POST', `/jobs/apply/${jobId}`, {}, other)).data
    await request('POST', `/jobs/applicants/accept/${jobId}/${otherApp.id}`, {}, employer)
    assert.equal((await request('GET', '/jobs/my-applications', undefined, other)).data.records[0].employerPhone, '')
    assert.ok((await request('GET', '/notifications/list', undefined, worker)).data.records.length)
    await request('POST', '/favorites/toggle', { jobId }, worker)
    assert.equal((await request('GET', '/favorites/list', undefined, worker)).data.total, 1)
  })
  await t.test('content category and settings CRUD persist with audit history', async () => {
    await request('POST', '/admin/categories', { id: 'hanjie', key: 'hanjie', name: '焊接工', enabled: false, sort: 2, icon: '', description: '测试' }, admin)
    assert.ok(!(await request('GET', '/categories/list')).data.some(c => c.id === 'hanjie'))
    await request('PUT', '/admin/settings', { contactCost: 8 }, admin)
    await request('PUT', '/admin/settings', { contactCost: 0 }, admin, 400)
    await request('PUT', '/admin/settings', { adminSecret: 'leak' }, admin, 400)
    assert.equal((await request('GET', '/wallet/info', undefined, worker)).data.contactCost, 8)
    assert.ok((await request('GET', '/admin/audit-logs', undefined, admin)).data.total >= 2)
  })
  await t.test('announcements support create, edit, publish and delete without duplicate records', async () => {
    const content = { title: '测试公告', content: '公告正文', pinned: false, enabled: true }
    await request('POST', '/admin/announcements', content, worker, 401)
    await request('POST', '/admin/announcements', { ...content, title: '   ' }, admin, 400)
    const created = (await request('POST', '/admin/announcements', content, admin)).data
    const row = (await request('GET', '/admin/announcements', undefined, admin)).data.find(row => row.id === created.id)
    assert.equal(row._id, created.id)
    await request('POST', '/admin/announcements', { ...content, id: row.id, title: '更新后的公告', pinned: true }, admin)
    assert.equal((await db.collection('announcements').count()).total, 1)
    assert.equal((await request('GET', '/announcements/list')).data[0].title, '更新后的公告')
    await request('POST', '/admin/announcements', { ...content, id: row.id, enabled: false }, admin)
    assert.equal((await request('GET', '/announcements/list')).data.length, 0)
    await request('DELETE', `/admin/announcements/${row.id}`, undefined, admin)
    await request('POST', '/admin/announcements', { ...content, id: row.id }, admin, 404)
    await request('DELETE', `/admin/announcements/${row.id}`, undefined, admin, 404)
  })
  await t.test('admin images persist with separate ownership and publish through banner APIs', async () => {
    const boundary = 'admin-image-test'
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
    const upload = (bytes, token) => app.inject({ method: 'POST', url: '/api/files?dir=banners', payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="banner.png"\r\nContent-Type: image/png\r\n\r\n`), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
    ]), headers: { 'content-type': 'multipart/form-data; boundary=' + boundary, ...(token ? { authorization: 'Bearer ' + token } : {}) } })
    assert.equal((await upload(png)).statusCode, 401)
    assert.equal((await upload(Buffer.from('<svg></svg>'), admin)).statusCode, 400)
    assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1), admin)).statusCode, 413)
    const response = await upload(png, admin)
    assert.equal(response.statusCode, 200, response.body)
    const image = response.json().data
    const stored = (await db.collection('uploads').doc(image.fileId.slice(6)).get()).data
    assert.ok(stored.adminId)
    assert.equal(stored.openid, undefined)
    const download = new URL(image.url)
    const fetched = await app.inject(download.pathname + download.search)
    assert.equal(fetched.statusCode, 200)
    assert.deepEqual(fetched.rawPayload, png)
    assert.equal((await app.inject(download.pathname)).statusCode, 401)
    await request('PUT', '/users/profile', { avatar: image.fileId }, worker, 403)
    const banner = { title: '上传验收', imageUrl: image.url, link: '/pages/index/index', sort: 1, enabled: true }
    await request('POST', '/admin/banners', { ...banner, link: 'javascript:alert(1)' }, admin, 400)
    await request('POST', '/admin/banners', { ...banner, imageUrl: 'data:image/svg+xml,test' }, admin, 400)
    const created = (await request('POST', '/admin/banners', banner, admin)).data
    assert.equal((await db.collection('banners').doc(created.id).get()).data.imageUrl, image.fileId)
    const visible = (await request('GET', '/banners/list')).data.find(row => (row.id || row._id) === created.id)
    assert.ok(visible.imageUrl.startsWith(config.publicBaseUrl + '/files/'))
    const listed = (await request('GET', '/admin/banners', undefined, admin)).data.find(row => row.id === created.id)
    await request('POST', '/admin/banners', { ...banner, id: listed.id, title: '编辑成功', enabled: false }, admin)
    assert.equal((await request('GET', '/banners/list')).data.some(row => (row.id || row._id) === created.id), false)
    assert.equal((await db.collection('banners').count()).total, 1)
    await request('DELETE', `/admin/banners/${created.id}`, undefined, admin)
    await request('POST', '/admin/banners', { ...banner, id: created.id }, admin, 404)
    await request('DELETE', `/admin/banners/${created.id}`, undefined, admin, 404)
  })
  await t.test('resume review control public visibility', async () => {
    const resume = await request('PUT', '/workers/profile/update', { name: '李师傅', jobTypes: ['管工'], contactPhone: '13800000000', status: 0, certificateImages: [] }, worker)
    assert.equal((await request('GET', '/workers/list')).data.total, 0)
    await request('POST', `/admin/resumes/${resume.data.id}/review`, { pass: true }, admin)
    assert.equal((await request('GET', '/workers/list')).data.total, 1)
    const locked = (await request('GET', '/workers/detail/' + resume.data.id, undefined, employer)).data
    assert.equal(locked.contactUnlocked, false)
    assert.notEqual(locked.contactPhone, '13800000000')
    await db.collection('users').where({ _openid: 'employer' }).update({ data: { points: 0 } })
    await request('POST', '/workers/contact/' + resume.data.id, {}, employer, 402)
    assert.equal((await db.collection('resumeUnlocks').where({ openid: 'employer' }).count()).total, 0)
    await db.collection('users').where({ _openid: 'employer' }).update({ data: { points: 50 } })
    const before = (await request('GET', '/wallet/info', undefined, employer)).data.points
    const unlocked = await Promise.all(Array.from({ length: 3 }, () => request('POST', '/workers/contact/' + resume.data.id, {}, employer)))
    assert.ok(unlocked.every(result => result.data.contactPhone === '13800000000'))
    assert.equal((await request('GET', '/wallet/info', undefined, employer)).data.points, before - locked.unlockCost)
    assert.equal((await request('GET', '/workers/detail/' + resume.data.id, undefined, other)).data.contactAvailable, true)
    await request('POST', '/workers/contact/' + resume.data.id, {}, other, 402)
    await request('PUT', '/users/profile', { showPhone: false }, worker)
    assert.equal((await request('GET', '/workers/detail/' + resume.data.id, undefined, employer)).data.contactUnlocked, false)
    await request('POST', '/workers/contact/' + resume.data.id, {}, employer, 403)
    await request('PUT', '/users/profile', { showPhone: true }, worker)
    await request('POST', '/users/real-name', {}, worker, 404)
  })
  await t.test('payment settlement is atomic idempotent and checks payer/amount', async () => {
    await db.collection('orders').add({ data: { outTradeNo: 'PG-INTEGRATION-1', openid: 'worker', amount: 12.34, fen: 1234, status: 'pending', type: 'recharge', createdAt: Date.now() } })
    const event = { outTradeNo: 'PG-INTEGRATION-1', openid: 'worker', totalFee: 1234, transactionId: 'WX-TRANSACTION-1' }
    assert.equal((await settlePayment(db, { ...event, openid: 'other' })).success, false)
    const rows = await Promise.all(Array.from({ length: 3 }, () => settlePayment(db, event)))
    assert.ok(rows.every(r => r.success))
    assert.equal((await db.collection('users').where({ _openid: 'worker' }).get()).data[0].balance, 12.34)
    assert.equal((await db.collection('wallet').where({ businessId: event.outTradeNo }).count()).total, 1)
  })
  await t.test('prepay network I/O does not hold a database transaction lock', async () => {
    const gateway = { cloudFor: () => ({ cloudPay: { unifiedOrder: async order => {
      const result = await settlePayment(db, { outTradeNo: order.outTradeNo, openid: 'worker', totalFee: order.totalFee, transactionId: 'WX-NETWORK-RACE' })
      assert.equal(result.success, true)
      return { returnCode: 'SUCCESS', resultCode: 'SUCCESS', payment: { package: 'prepay_id=test' } }
    } } }) }
    const result = await createRecharge(db, gateway, { wechat: { mchId: 'test-mch' } }, 'worker', 1.01)
    assert.equal(result.success, true)
    assert.equal((await db.collection('orders').where({ outTradeNo: result.data.outTradeNo }).get()).data[0].status, 'paid')
    assert.equal((await createRecharge(db, gateway, config, 'worker', 1.001)).success, false)
  })
  await t.test('private upload refuses unauthenticated and unrelated user access', async () => {
    const boundary = 'ghq-boundary'
    const body = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n`), Buffer.from([137,80,78,71,13,10,26,10,0,0]), Buffer.from(`\r\n--${boundary}--\r\n`)])
    const response = await app.inject({ method: 'POST', url: '/api/files?dir=feedback', payload: body, headers: { authorization: 'Bearer ' + worker, 'content-type': 'multipart/form-data; boundary=' + boundary } })
    assert.equal(response.statusCode, 200, response.body)
    const uploaded = response.json().data
    const link = new URL(uploaded.url)
    assert.equal((await app.inject(link.pathname + link.search)).statusCode, 200)
    assert.equal((await app.inject(link.pathname)).statusCode, 401)
    await request('POST', '/feedback/create', { content: '附件测试内容', images: [uploaded.url] }, other, 403)
    await request('POST', '/feedback/create', { content: '附件测试内容', images: [uploaded.url] }, worker)
    assert.equal((await db.collection('feedback').get()).data[0].images[0], uploaded.fileId)
    await request('PUT', '/users/profile', { avatar: uploaded.url }, worker)
    assert.ok((await request('GET', '/users/profile', undefined, worker)).data.avatar.includes('/api/files/'))
    const loginAgain = (await request('POST', '/auth/login', { code: 'worker' })).data
    assert.ok(loginAgain.user.avatar.includes('/api/files/'))
    await request('PUT', '/users/profile', { avatar: uploaded.url }, other, 403)
  })
  await t.test('management lists and existing frontend data endpoints all query PostgreSQL', async () => {
    for (const route of ['/content/ui','/categories/list','/banners/list','/announcements/list','/workers/list']) await request('GET', route)
    for (const route of ['/admin/overview','/admin/content','/admin/categories','/admin/jobs','/admin/users','/admin/verifications','/admin/resumes','/admin/reports','/admin/announcements','/admin/banners','/admin/finance','/admin/feedback','/admin/settings','/admin/audit-logs']) await request('GET', route, undefined, admin)
    for (const route of ['/users/profile','/workers/profile','/jobs/my-applications','/wallet/info','/wallet/records','/feedback/list']) await request('GET', route, undefined, worker)
    const secondPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${namespace}` })
    try { assert.equal((await createDatabase(secondPool).collection('jobs').doc(jobId).get()).data.title, '管工') } finally { await secondPool.end() }
  })
  await t.test('disabled users cannot keep using issued tokens', async () => {
    const user = (await db.collection('users').where({ _openid: 'other' }).get()).data[0]
    await request('PUT', '/users/profile', { userType: 'employer' }, other)
    const job = (await request('POST', '/jobs/create', { ...recruitmentFields, title: '待暂停岗位', intro: '测试拉黑后的岗位状态', categoryId: 'guandao', salary: 300, workArea: '厦门', contactName: '测试', contactPhone: '13900001111' }, other)).data
    const pending = (await request('POST', '/jobs/create', { ...recruitmentFields, title: '待审核岗位', intro: '测试拉黑后的审核限制', categoryId: 'guandao', salary: 300, workArea: '厦门', contactName: '测试', contactPhone: '13900001111' }, other)).data
    const detail = (await request('GET', '/admin/jobs/' + job.id, undefined, admin)).data
    await request('POST', '/admin/jobs/' + job.id + '/review', { pass: true, expectedVersion: detail.version }, admin)
    await request('POST', `/admin/users/${user._id}/status`, { status: 1, reason: '' }, admin, 400)
    await request('POST', `/admin/users/${user._id}/status`, { status: 1, reason: '测试用户违规处理' }, admin)
    await request('GET', '/users/profile', undefined, other, 401)
    assert.equal((await db.collection('jobs').doc(job.id).get()).data.status, 2)
    const pendingDetail = (await request('GET', '/admin/jobs/' + pending.id, undefined, admin)).data
    await request('POST', '/admin/jobs/' + pending.id + '/review', { pass: true, expectedVersion: pendingDetail.version }, admin, 403)
    const blocked = (await request('GET', '/admin/users/' + user._id, undefined, admin)).data
    assert.equal(blocked.banReason, '测试用户违规处理')
    assert.ok(blocked.jobs.some(row => row.id === job.id))
    assert.equal(blocked.realName, undefined)
    await request('POST', `/admin/users/${user._id}/status`, { status: 0 }, admin)
    await request('GET', '/users/profile', undefined, other)
    assert.equal((await db.collection('jobs').doc(job.id).get()).data.status, 2)
  })
})
