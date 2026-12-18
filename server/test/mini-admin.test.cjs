const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { Pool } = require('pg')
const { migrate } = require('../db/migrate.cjs')
const { createDatabase } = require('../db/index.cjs')
const { build } = require('../build.cjs')
const { seedReferenceData } = require('../seed.cjs')

test('mini administrators manage post content and free contact access with revocable scoped permissions', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const namespace = 'mini_admin_' + randomUUID().replaceAll('-', '')
  const root = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  await root.query(`CREATE SCHEMA "${namespace}"`)
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${namespace}` })
  const uploadDir = await mkdtemp(join(tmpdir(), 'ghq-mini-admin-'))
  let app
  t.after(async () => { if (app) await app.close(); await pool.end(); await root.query(`DROP SCHEMA "${namespace}" CASCADE`); await root.end(); await rm(uploadDir, { recursive: true, force: true }) })
  await migrate(pool)
  const db = createDatabase(pool)
  const config = { adminSecret: 'a'.repeat(40), userSecret: 'u'.repeat(40), contactKey: 'c'.repeat(40), phoneSalt: 'p'.repeat(40), adminInitUsername: 'fixture_admin', adminInitPassword: 'mini-admin-test-password', publicBaseUrl: 'http://localhost:3001/api', origins: [], uploadDir, production: false, wechat: {} }
  app = await build({ config, db, pool, wechat: { exchangeCode: async code => ({ openid: code }), cloudFor: () => ({}) } })
  await seedReferenceData(db)
  const addresses = new Map()
  const req = async (method, route, data, token, status = 200) => {
    if (!addresses.has(token)) addresses.set(token, '192.0.2.' + (addresses.size + 1))
    const r = await app.inject({ method, url: '/api' + route, remoteAddress: addresses.get(token), ...(data === undefined ? {} : { payload: data }), headers: token ? { authorization: 'Bearer ' + token } : {} })
    assert.equal(r.statusCode, status, route + ': ' + r.body)
    return r.json().data
  }
  const boss = (await req('POST', '/auth/login', { code: 'boss' })).token
  const manager = (await req('POST', '/auth/login', { code: 'manager' })).token
  const viewer = (await req('POST', '/auth/login', { code: 'viewer' })).token
  const later = (await req('POST', '/auth/login', { code: 'later' })).token
  await pool.query("UPDATE users SET phone='13900001111', nickname='测试工友', points=0")
  const managerId = (await req('GET', '/users/profile', undefined, manager)).id
  const admin = (await req('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword })).token
  const payload = { contentFormat: 'post', title: '管理员验收帖子', intro: '厦门项目招工，包吃住。', contactName: '张师傅', contactPhone: '13900001111', contactWechat: 'project_wx', validDays: 30 }
  const file = async openid => 'ghq://' + (await db.collection('uploads').add({ data: { openid, filename: randomUUID() + '.png', mimeType: 'image/png', size: 10, dir: 'job' } }))._id
  const ownerImage = await file('boss'), managerImage = await file('manager'), privateImage = await file('later')
  const id = (await req('POST', '/jobs/create', { ...payload, images: [ownerImage], contactFree: true }, boss)).id
  const detail = token => req('GET', '/jobs/detail/' + id, undefined, token)
  const adminDetail = () => req('GET', '/admin/jobs/' + id, undefined, admin)
  const review = async () => req('POST', `/admin/jobs/${id}/review`, { pass: true, expectedVersion: (await adminDetail()).version }, admin)
  const grant = enabled => req('POST', `/admin/users/${managerId}/mini-admin`, { enabled }, admin)
  const access = (contactFree, token = manager, status = 200) => req('POST', '/jobs/contact-access/' + id, { contactFree }, token, status)
  const pointBalance = async openid => Number((await pool.query('SELECT points FROM users WHERE openid=$1', [openid])).rows[0].points)
  await review()

  await t.test('only backend admins can grant the role; profile input cannot escalate privileges', async () => {
    assert.equal((await req('PUT', '/users/profile', { isMiniAdmin: true, miniAdminChangedBy: 'fake' }, manager)).isMiniAdmin, false)
    await req('POST', `/admin/users/${managerId}/mini-admin`, { enabled: true }, manager, 401)
    await req('POST', `/admin/users/${managerId}/mini-admin`, { enabled: 'false' }, admin, 400)
    await req('POST', '/admin/users/missing/mini-admin', { enabled: true }, admin, 404)
    await req('PUT', '/jobs/update/' + id, { intro: '越权修改' }, manager, 403)
    await access(true, manager, 403); await access(true, boss, 403)
    assert.equal((await detail(viewer)).contactFree, false)
    await grant(true)
    assert.equal((await req('GET', '/users/profile', undefined, manager)).isMiniAdmin, true)
    assert.equal((await req('GET', '/admin/users/' + managerId, undefined, admin)).isMiniAdmin, true)
    assert.equal((await detail(manager)).canManage, true)
    await req('GET', '/admin/users', undefined, manager, 401)
    await req('POST', `/admin/jobs/${id}/review`, { pass: true, expectedVersion: (await adminDetail()).version }, manager, 401)
    const audit = (await db.collection('auditLogs').where({ path: '/admin/users/:id/mini-admin' }).get()).data
    assert.ok(audit.some(row => row.targetId === managerId && row.enabled === true))
  })

  await t.test('editing preserves ownership and original images, submits for review, and rejects stale versions', async () => {
    const before = await detail(manager)
    assert.equal(before.contactPhone, payload.contactPhone)
    await req('PUT', '/jobs/update/' + id, { ...payload, intro: '管理员补充：项目在厦门。', images: [before.images[0], managerImage], expectedVersion: before.version }, manager)
    const changed = await detail(manager)
    assert.equal(changed.status, 0)
    assert.equal(changed.images.length, 2)
    assert.ok(changed.images.every(image => image.includes('/files/')))
    assert.equal((await detail(boss)).images.length, 2)
    assert.equal((await db.collection('jobs').doc(id).get()).data.ownerOpenid, 'boss')
    assert.equal((await adminDetail()).lastMiniAdminOperation.operatorId, managerId)
    await req('GET', '/jobs/detail/' + id, undefined, viewer, 404)
    await req('PUT', '/jobs/update/' + id, { intro: '过期编辑', expectedVersion: before.version }, manager, 409)
    await req('PUT', '/jobs/update/' + id, { intro: '缺少版本' }, manager, 409)
    await req('PUT', '/jobs/update/' + id, { images: [privateImage], expectedVersion: changed.version }, manager, 403)
    await req('PUT', '/users/profile', { avatar: ownerImage }, manager, 403)
    await req('POST', '/feedback/create', { content: '他人附件测试', images: [privateImage] }, manager, 403)
    // The owner can retain images added by an administrator on a pending post.
    await req('PUT', '/jobs/update/' + id, { images: changed.images, expectedVersion: changed.version }, boss)
    await review()
    await req('DELETE', '/jobs/delete/' + id, undefined, manager, 403)
    await req('POST', '/jobs/top/' + id, { idempotencyKey: randomUUID(), days: 1, dailyCost: 30 }, manager, 403)
  })

  await t.test('free contacts need login and an explicit view; zero points suffice without ledger debit', async () => {
    await access('true', manager, 400)
    await access(true)
    const guest = await detail()
    assert.notEqual(guest.contactPhone, payload.contactPhone)
    assert.equal(guest.contactUnlocked, false)
    const ready = await detail(viewer)
    assert.equal(ready.contactFree, true); assert.equal(ready.unlockCost, 0)
    const calls = await Promise.all(Array.from({ length: 3 }, () => req('POST', '/jobs/contact/' + id, { expectedCost: 0 }, viewer)))
    assert.ok(calls.every(row => row.contactPhone === payload.contactPhone && row.contactWechat === payload.contactWechat))
    assert.equal(await pointBalance('viewer'), 0)
    assert.equal((await db.collection('wallet').where({ openid: 'viewer' }).count()).total, 0)
    assert.equal((await db.collection('unlocks').where({ openid: 'viewer', jobId: id }).count()).total, 1)
    assert.equal((await detail(boss)).contactViewCount, 1)
    await req('POST', '/jobs/contact/' + id, { expectedCost: 0 }, undefined, 401)
    assert.equal((await adminDetail()).contactAccessOperation.operatorId, managerId)
  })

  await t.test('turning free access off preserves previous unlocks and rejects stale free quotes before charging', async () => {
    await access(false)
    assert.equal((await detail(viewer)).contactUnlocked, true)
    assert.equal((await detail(later)).contactUnlocked, false)
    await req('POST', '/jobs/contact/' + id, { expectedCost: 0 }, later, 409)
    assert.equal((await db.collection('unlocks').where({ openid: 'later', jobId: id }).count()).total, 0)
    await req('POST', '/jobs/contact/' + id, { expectedCost: 5 }, later, 402)
    await pool.query("UPDATE users SET points=5 WHERE openid='later'")
    await req('POST', '/jobs/contact/' + id, { expectedCost: 5 }, later)
    assert.equal(await pointBalance('later'), 0)
    assert.equal((await db.collection('wallet').where({ openid: 'later', businessType: '查看联系方式' }).count()).total, 1)
    await req('PUT', '/jobs/update/' + id, { contactFree: true }, boss)
    assert.equal((await adminDetail()).contactFree, false)
    await review()
  })

  await t.test('revocation immediately blocks old tokens; ban and deletion review also enforce permissions', async () => {
    const previous = await detail(manager)
    await grant(false)
    assert.equal((await detail(manager)).canManage, false)
    assert.notEqual((await detail(manager)).contactPhone, payload.contactPhone)
    await access(true, manager, 403)
    await req('PUT', '/jobs/update/' + id, { intro: '撤权后修改', expectedVersion: previous.version }, manager, 403)
    await grant(true)
    await req('DELETE', '/jobs/delete/' + id, undefined, boss)
    await access(true, manager, 409)
    await req('PUT', '/jobs/update/' + id, { expectedVersion: (await detail(manager)).version }, manager, 409)
    await req('POST', `/admin/users/${managerId}/status`, { status: 1, reason: '测试拉黑' }, admin)
    await grant(false)
    await req('POST', `/admin/users/${managerId}/mini-admin`, { enabled: true }, admin, 409)
    await access(true, manager, 401)
  })
})
