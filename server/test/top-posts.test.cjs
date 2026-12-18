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
const { hydrateFiles } = require('../files.cjs')
const post = require('../../cloudfunctions/api/job-post')

test('daily top promotion: atomic debit/refund, retries, lifecycle and independent titles', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const namespace = 'top_posts_' + randomUUID().replaceAll('-', '')
  const root = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  await root.query(`CREATE SCHEMA "${namespace}"`)
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${namespace}` })
  const uploadDir = await mkdtemp(join(tmpdir(), 'ghq-posts-'))
  let app
  t.after(async () => { if (app) await app.close(); await pool.end(); await root.query(`DROP SCHEMA "${namespace}" CASCADE`); await root.end(); await rm(uploadDir, { recursive: true, force: true }) })
  await migrate(pool)
  const db = createDatabase(pool)
  const config = { adminSecret: 'a'.repeat(40), userSecret: 'u'.repeat(40), contactKey: 'c'.repeat(40), phoneSalt: 'p'.repeat(40), adminInitUsername: 'fixture_admin', adminInitPassword: 'post-test-password', publicBaseUrl: 'http://localhost:3001/api', origins: [], uploadDir, production: false, wechat: {} }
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
  const worker = (await req('POST', '/auth/login', { code: 'worker' })).token
  await pool.query("UPDATE users SET phone='13900001111', nickname='工友', points=10000")
  const admin = (await req('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword })).token
  const adminDetail = id => req('GET', '/admin/jobs/' + id, undefined, admin)
  const review = async (id, pass = true, reason = '') => req('POST', `/admin/jobs/${id}/review`, { pass, reason, expectedVersion: (await adminDetail(id)).version }, admin)
  const payload = { contentFormat: 'post', title: '独立标题：厦门管工', intro: '现场安装项目，日薪500，包吃住。', contactName: '张师傅', contactPhone: '13900001111', validDays: 30 }
  const publish = async () => { const { id } = await req('POST', '/jobs/create', payload, boss); await review(id); return id }
  const buy = (id, data = {}, token = boss, code = 200) => req('POST', '/jobs/top/' + id, { idempotencyKey: randomUUID(), days: 3, dailyCost: 30, ...data }, token, code)
  const cancel = (id, orderId, data = {}, token = boss, code = 200) => req('POST', '/jobs/top-cancel/' + id, { idempotencyKey: randomUUID(), orderId, ...data }, token, code)
  const points = async () => Number((await pool.query("SELECT points FROM users WHERE openid='boss'")).rows[0].points)
  const wallet = async id => (await pool.query('SELECT * FROM wallet WHERE business_id=$1 ORDER BY created_at', [id])).rows
  const setPrice = value => req('PUT', '/admin/settings', { topCost: value }, admin)
  let id, order
  await t.test('independent title is sanitized, searched, and returned unchanged with body', async () => {
    for (const title of ['', 'a'.repeat(41), '微信：only_account', 123]) await req('POST', '/jobs/create', { ...payload, title }, boss, 400)
    id = (await req('POST', '/jobs/create', { ...payload, title: payload.title + ' 13800138000' }, boss)).id
    assert.equal((await adminDetail(id)).title, payload.title)
    await review(id)
    const list = await req('GET', '/jobs/list?keyword=' + encodeURIComponent('独立标题'), undefined, worker)
    assert.equal(list.records[0].title, payload.title)
    assert.equal(list.records[0].intro, payload.intro)
    assert.equal((await req('GET', '/jobs/detail/' + id)).title, payload.title)
  })
  await t.test('purchase is atomic, concurrent identical retries debit once; changed inputs conflict', async () => {
    const before = await points(), key = randomUUID()
    const replies = await Promise.all(Array.from({length:4}, () => buy(id, { idempotencyKey: key })))
    assert.ok(replies.every(row => row.topOrder.id === replies[0].topOrder.id))
    order = replies[0].topOrder
    assert.equal(replies[0].cost, 90); assert.equal(order.expiresAt - order.startedAt, 3 * 86400000)
    assert.equal(await points(), before - 90); assert.equal((await wallet(id)).length, 1)
    await buy(id, { idempotencyKey: key, days: 2 }, boss, 409)
    await buy(id, {}, boss, 409)
    await cancel(id, order.id, {}, worker, 403)
    assert.equal(await points(), before - 90)
  })
  await t.test('cancel retains day one, uses purchased price after a config change and refunds once', async () => {
    await setPrice(50)
    const before = await points(), key = randomUUID()
    const results = await Promise.all(Array.from({length:4}, () => cancel(id, order.id, { idempotencyKey:key })))
    for (const result of results) { assert.equal(result.refund, 60); assert.equal(result.billedDays, 1) }
    await cancel(id, order.id)
    assert.equal(await points(), before + 60)
    const rows = await wallet(id)
    assert.equal(rows.length, 2); assert.equal(rows[1].amount, '60.00')
    assert.equal(rows[1].attrs.topOrder.dailyCost, 30)
    const cancelled = await db.collection('jobs').doc(id).get()
    assert.equal(cancelled.data.isTop, false)
    await setPrice(30)
  })
  await t.test('new purchase pays again; an old cancellation cannot cancel a new order', async () => {
    const before = await points(), previous = order
    order = (await buy(id)).topOrder
    assert.notEqual(order.id, previous.id)
    await cancel(id, previous.id, {}, boss, 409)
    assert.equal((await db.collection('jobs').doc(id).get()).data.isTop, true)
    const receipt = await cancel(id, order.id)
    assert.equal(receipt.refund, 60); assert.equal(await points(), before - 30)
  })
  await t.test('day boundaries and expiry settle started days; insufficient points never creates an order', async () => {
    const top = require('../../cloudfunctions/api/top-terms.cjs'), start = 1000
    const sample = { id:'x', days:3, dailyCost:30, cost:90, startedAt:start, expiresAt:start+3*top.DAY }
    for (const [elapsed, billed, refund] of [[0,1,60],[top.DAY,1,60],[top.DAY+1,2,30],[3*top.DAY,3,0],[8*top.DAY,3,0]]) {
      assert.deepEqual(top.settlement(sample,start+elapsed), { billedDays:billed, refund })
    }
    const low = await publish()
    await pool.query("UPDATE users SET points=20 WHERE openid='boss'")
    await buy(low, {}, boss, 402)
    assert.equal((await wallet(low)).length,0)
    assert.equal((await db.collection('jobs').doc(low).get()).data.isTop,false)
    await pool.query("UPDATE users SET points=10000 WHERE openid='boss'")
    const result=await buy(low)
    const old={...result.topOrder, startedAt:Date.now()-86400000-5000}
    await db.collection('jobs').doc(low).update({data:{topOrder:old}})
    assert.equal((await cancel(low,old.id)).refund,30)
    const expired=await buy(low)
    await db.collection('jobs').doc(low).update({data:{topOrder:{...expired.topOrder,startedAt:Date.now()-4*86400000,expiresAt:Date.now()-86400000},topExpireAt:Date.now()-86400000}})
    assert.equal((await cancel(low,expired.topOrder.id)).refund,0)
  })
  await t.test('reject invalid days, outdated price, unapproved jobs and durations beyond expiry', async () => {
    const pending=(await req('POST','/jobs/create',payload,boss)).id
    await buy(pending,{},boss,409)
    for (const days of [0,-1,1.5,'2',366]) await buy(id,{days},boss,400)
    await buy(id,{dailyCost:29},boss,409)
    await db.collection('jobs').doc(id).update({data:{expireAt:Date.now()+3600000}})
    await buy(id,{},boss,409)
    await buy(id,{},worker,403)
  })
  await t.test('pause, edit and delete stop promotion and refund in the same transaction', async () => {
    for (const action of ['pause','edit','delete']) {
      const job=await publish(), before=await points()
      const purchased=await buy(job)
      const result=action==='pause' ? await req('POST','/jobs/status/'+job,{status:2},boss)
        : action==='edit' ? await req('PUT','/jobs/update/'+job,{title:'更新后的独立标题'},boss)
          : await req('DELETE','/jobs/delete/'+job,undefined,boss)
      assert.equal(result.refund,60); assert.equal(await points(),before-30)
      assert.equal((await db.collection('jobs').doc(job).get()).data.isTop,false)
      await cancel(job,purchased.topOrder.id)
      assert.equal(await points(),before-30)
      if(action==='pause') await req('POST','/jobs/status/'+job,{status:1},boss)
      if(action==='edit') { assert.equal(result.status,0); await review(job) }
      if(action==='delete') {
        const refundRow=(await wallet(job)).find(r=>r.business_type==='置顶退还')
        await review(job)
        const detail=await req('GET','/admin/finance/'+refundRow.id,undefined,admin)
        assert.equal(detail.relatedKind,'job'); assert.equal(detail.relatedMissing,true); assert.equal(detail.snapshot.title,payload.title)
      } else assert.equal((await db.collection('jobs').doc(job).get()).data.isTop,false)
    }
  })
  await t.test('zero daily price still creates cancellable receipts with no balance change', async () => {
    await setPrice(0)
    const job=await publish(), before=await points(), result=await buy(job,{dailyCost:0})
    assert.equal(result.cost,0);assert.equal((await cancel(job,result.topOrder.id)).refund,0)
    assert.equal(await points(),before); assert.equal((await wallet(job)).length,2)
  })
})
