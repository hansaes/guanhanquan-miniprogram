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

test('free text posts: review, image permissions, search and paid phone access', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const namespace = 'text_posts_' + randomUUID().replaceAll('-', '')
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
  await pool.query("UPDATE users SET phone='13900001111', nickname='工友', points=100")
  const admin = (await req('POST', '/admin/login', { username: 'fixture_admin', password: config.adminInitPassword })).token
  const adminDetail = id => req('GET', '/admin/jobs/' + id, undefined, admin)
  const review = async (id, pass = true, reason = '') => req('POST', `/admin/jobs/${id}/review`, { pass, reason, expectedVersion: (await adminDetail(id)).version }, admin)
  const boundary = 'post-image'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  const uploaded = await app.inject({ method: 'POST', url: '/api/files?dir=job', payload: Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="post.png"\r\nContent-Type: image/png\r\n\r\n`), png, Buffer.from(`\r\n--${boundary}--\r\n`)
  ]), headers: { 'content-type': 'multipart/form-data; boundary=' + boundary, authorization: 'Bearer ' + boss } })
  assert.equal(uploaded.statusCode, 200, uploaded.body)
  const image = uploaded.json().data
  const intro = '厦门安装项目\n需要管工，包吃住，日薪500以上\n电话 13800138000 或 +86 139-0000-1111'
  const cleanIntro = '厦门安装项目\n需要管工，包吃住，日薪500以上'
  const payload = { contentFormat: 'post', intro, images: [image.url], workArea: '福建省 厦门市', contactPhone: '13800138000' }
  let id
  await t.test('validates content and owned images without structured recruitment fields', async () => {
    for (const bad of [{ intro: '' }, { intro: '字'.repeat(5001) }, { images: ['https://outside.invalid/a.jpg'] }, { images: Array(10).fill(image.url) }, { images: [image.url, image.url] }, { contactPhone: '123' }]) await req('POST', '/jobs/create', { ...payload, ...bad }, boss, 400)
    await req('POST', '/jobs/create', payload, worker, 403)
    const created = await req('POST', '/jobs/create', payload, boss)
    id = created.id
    assert.equal(created.status, 0)
    const stored = (await db.collection('jobs').doc(id).get()).data
    assert.equal((await pool.query('SELECT category_id FROM jobs WHERE id=$1', [id])).rows[0].category_id, null)
    assert.equal(stored.images[0], image.fileId)
    assert.ok(!stored.intro.includes('13800138000'))
    assert.ok(!stored.intro.includes('139-0000-1111'))
    assert.notEqual(stored.postBodyEnc, intro)
    assert.equal(post.body(stored, true), cleanIntro)
    assert.equal((await adminDetail(id)).intro, cleanIntro)
    assert.equal((await req('GET', '/jobs/detail/' + id, undefined, boss)).intro, cleanIntro)
    await req('GET', '/jobs/detail/' + id, undefined, worker, 404)
    assert.equal(await hydrateFiles(image.fileId, config, { openid: 'worker' }, db), '')
    assert.ok((await adminDetail(id)).images[0].startsWith(config.publicBaseUrl))
  })
  await t.test('approved content and images appear in search; plain numbers remain text queries', async () => {
    await review(id)
    for (const keyword of ['包吃住', '500以上']) {
      const list = await req('GET', '/jobs/list?keyword=' + encodeURIComponent(keyword), undefined, worker)
      assert.equal(list.total, 1)
      assert.equal(list.records[0].contentFormat, 'post')
      assert.ok(list.records[0].images[0].startsWith(config.publicBaseUrl))
      assert.equal(list.records[0].postBodyEnc, undefined)
      assert.ok(!list.records[0].intro.includes('13800138000'))
    }
    assert.equal((await req('GET', '/admin/jobs?keyword=' + encodeURIComponent('包吃住'), undefined, admin)).total, 1)
    const publicPost = await req('GET', '/jobs/detail/' + id)
    assert.equal(publicPost.intro, cleanIntro)
    assert.equal(publicPost.contactUnlocked, false)
    const link = new URL(publicPost.images[0])
    const download = await app.inject(link.pathname + link.search)
    assert.equal(download.statusCode, 200)
    assert.deepEqual(download.rawPayload, png)
  })
  await t.test('points unlock reveals dedicated contacts and keeps body clean; updates require review', async () => {
    await req('POST', '/jobs/contact/' + id, { idempotencyKey: randomUUID() }, worker)
    const unlocked = await req('GET', '/jobs/detail/' + id, undefined, worker)
    assert.equal(unlocked.intro, cleanIntro)
    assert.equal(unlocked.contactPhone, '13800138000')
    assert.equal(unlocked.postBodyEnc, undefined)
    const mine = await req('GET', '/jobs/detail/' + id, undefined, boss)
    assert.equal(mine.contactViewCount, 1)
    await req('PUT', '/jobs/update/' + id, { ...payload, intro: intro + '\n次日到岗' }, worker, 403)
    const updated = await req('PUT', '/jobs/update/' + id, { ...payload, intro: intro + '\n次日到岗' }, boss)
    assert.equal(updated.status, 0)
    assert.equal((await req('GET', '/jobs/list', undefined, worker)).total, 0)
    assert.equal(await hydrateFiles(image.fileId, config, {}, db), '')
    await review(id, false, '请补充项目详细地址')
    assert.equal((await req('GET', '/jobs/detail/' + id, undefined, boss)).rejectReason, '请补充项目详细地址')
    await req('PUT', '/jobs/update/' + id, { intro: intro + '\n项目一期施工现场', workArea: '', images: [] }, boss)
    const cleared = await req('GET', '/jobs/detail/' + id, undefined, boss)
    assert.equal(cleared.workArea, '')
    assert.deepEqual(cleared.images, [])
    await review(id)
    await req('DELETE', '/jobs/delete/' + id, undefined, boss)
    assert.equal(await hydrateFiles(image.fileId, config, {}, db), '')
    await review(id)
    assert.equal((await db.collection('jobs').where({ _id: id }).get()).data.length, 0)
  })
  await t.test('WeChat-only and both contacts are encrypted, protected and unlocked for one charge', async () => {
    const wechat='hehai_demo_2026'
    const draft={contentFormat:'post',intro:'招工联系\n微信：'+wechat,contactName:'工友',contactPhone:'',contactWechat:wechat,images:[]}
    for(const bad of [{contactWechat:''},{contactWechat:'bad id'},{contactWechat:'x'.repeat(65)},{contactPhone:'123'},{contactWechat:null}]) await req('POST','/jobs/create',{...draft,...bad},boss,400)
    const created=await req('POST','/jobs/create',draft,boss)
    const jobId=created.id
    const stored=(await db.collection('jobs').doc(jobId).get()).data
    assert.ok(stored.contactWechatEnc);assert.notEqual(stored.contactWechatEnc,wechat);assert.ok(!stored.intro.includes(wechat))
    assert.equal(stored.contactWechat,undefined)
    assert.equal((await adminDetail(jobId)).contactWechat,wechat)
    assert.equal((await req('GET','/jobs/detail/'+jobId,undefined,boss)).contactPhone,'')
    await review(jobId)
    const publicJob=await req('GET','/jobs/detail/'+jobId)
    assert.equal(publicJob.contactPhone,'');assert.equal(publicJob.contactWechat,'***')
    assert.ok(!JSON.stringify(publicJob).includes(wechat));assert.equal(publicJob.contactWechatEnc,undefined)
    const listed=await req('GET','/jobs/list',undefined,worker)
    assert.ok(!JSON.stringify(listed).includes(wechat))
    const points=Number((await pool.query("SELECT points FROM users WHERE openid='worker'")).rows[0].points)
    for(let i=0;i<2;i++) {
      const contact=await req('POST','/jobs/contact/'+jobId,{idempotencyKey:randomUUID()},worker)
      assert.equal(contact.contactPhone,'');assert.equal(contact.contactWechat,wechat)
    }
    const after=Number((await pool.query("SELECT points FROM users WHERE openid='worker'")).rows[0].points)
    assert.equal(points-after,publicJob.unlockCost)
    const unlocked=await req('GET','/jobs/detail/'+jobId,undefined,worker)
    assert.equal(unlocked.intro,'招工联系');assert.ok(!unlocked.shareIntro.includes(wechat))
    assert.equal((await req('GET','/jobs/detail/'+jobId,undefined,boss)).contactViewCount,1)
    await req('PUT','/jobs/update/'+jobId,{intro:draft.intro+'\n可到岗'},boss)
    let edited=await adminDetail(jobId)
    assert.equal(edited.contactPhone,'');assert.equal(edited.contactWechat,wechat);assert.equal(edited.status,0)
    await req('PUT','/jobs/update/'+jobId,{contactPhone:'13900002222'},boss)
    edited=await adminDetail(jobId)
    assert.equal(edited.contactPhone,'13900002222');assert.equal(edited.contactWechat,wechat)
    await req('PUT','/jobs/update/'+jobId,{contactPhone:'',contactWechat:''},boss,400)
    await review(jobId)
    const both=await req('POST','/jobs/contact/'+jobId,{idempotencyKey:randomUUID()},worker)
    assert.equal(both.contactPhone,'13900002222');assert.equal(both.contactWechat,wechat)
    await req('PUT','/jobs/update/'+jobId,{contactWechat:''},boss)
    assert.equal((await adminDetail(jobId)).contactWechat,'')
    await req('DELETE','/jobs/delete/'+jobId,undefined,boss);await review(jobId)
  })
})

test('legacy same-number contacts and optional profile defaults remain compatible', () => {
  process.env.CONTACT_KEY='c'.repeat(40)
  const L=require('../../cloudfunctions/api/lib')
  assert.equal(post.contacts({contactPhoneEnc:L.encryptText('13900001111'),wechatSame:true}).contactWechat,'13900001111')
  const contact=post.normalize({intro:'招工',contactPhone:''},{},{nickname:'工友',phone:'13900001111',wechat:'profile_wx'})
  assert.equal(contact.error,undefined);assert.equal(post.contacts(contact).contactPhone,'');assert.equal(post.contacts(contact).contactWechat,'profile_wx')
})
