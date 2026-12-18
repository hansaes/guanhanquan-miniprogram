const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { defaults } = require('../../cloudfunctions/api/content')
const read = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')
const plain = source => source.replace(/^import .*$/gm, '').replace(/^export /gm, '')

function runtime(scene = 1001) {
  const calls = []
  const context = vm.createContext({
    ...require('../../cloudfunctions/api/contact-text.cjs'),
    content: defaults, ShareSheet: {}, JobShareCover: {}, PostImages: {}, AgeRangePicker: {}, session: { authReady: true },
    labelFor: (key, value, fallback = '') => defaults.dictionaries[key]?.find(item => String(item.value) === String(value))?.label || fallback,
    isLoggedIn: () => false,
    uni: {
      getLaunchOptionsSync: () => ({ scene }),
      showShareMenu: options => calls.push({ method: 'show', ...options }),
      hideShareMenu: options => calls.push({ method: 'hide', ...options })
    }
  })
  vm.runInContext(plain(read('utils/job.js')), context)
  vm.runInContext(plain(read('utils/share.js')), context)
  return { context, calls }
}

function page(context, file) {
  vm.runInContext(plain(read(file).match(/<script>([\s\S]*?)<\/script>/)[1]).replace('default {', 'var component = {'), context)
  return context.component
}

test('friend/group and timeline payloads return the same job with encoded parameters and public metadata only', () => {
  const { context } = runtime()
  const job = { id: 'a&b=管工', status: 1, title: '管工', salary: 100, salaryUnit: 1, workArea: '北京市 东城区', contactPhone: '13800138000', ownerOpenid: 'secret-owner', token: 'private-token' }
  const direct = context.jobShare(job)
  const timeline = context.jobShare(job, true)
  assert.equal(direct.title, '管工 · 100元/天 · 北京市 东城区')
  assert.equal(new URL('https://test.invalid' + direct.path).searchParams.get('id'), job.id)
  assert.equal(new URLSearchParams(timeline.query).get('id'), job.id)
  assert.equal(timeline.path, undefined)
  assert.equal(direct.imageUrl, '/static/img/brand-logo.png')
  for (const secret of [job.contactPhone, job.ownerOpenid, job.token]) {
    assert.equal(JSON.stringify([direct, timeline]).includes(secret), false)
  }
  assert.equal(context.jobShare({ ...job, salaryUnit: 2 }).title, '管工 · 100元/小时 · 北京市 东城区')
  assert.equal(context.jobShare({ ...job, salaryUnit: 4 }).title, '管工 · 面议 · 北京市 东城区')
})

test('sharing unpublished or unavailable jobs never sends a broken detail link', () => {
  const { context } = runtime()
  for (const job of [null, { status: 1 }, ...[0, 2, 3, 4].map(status => ({ id: 'private-job', title: 'private-title', status }))]) {
    assert.equal(context.canShareJob(job), false)
    assert.equal(context.jobShare(job).path, '/pages/index/index')
    assert.equal(context.jobShare(job, true).query, '')
  }
})

test('job card uses actual benefits and duration, excludes contact data and accepts a generated cover', () => {
  const { context } = runtime()
  const job = { id: 'card-job', status: 1, title: '电工', salary: 600, salaryUnit: 1, workArea: '福建省 厦门市', accommodation: 1, travelReimburse: 2, durationUnit: 'month', durationValue: 3, ageLimit: '20–55岁', experienceReq: '3to5', intro: '厂区安装\n电话 13800138000', contactPhone: '13900139000' }
  const card = context.jobShareCard(job)
  assert.equal(card.tags.join(','), '包吃住,报销单程')
  assert.equal(card.requirements, '工期 3个月 · 年龄 20–55岁 · 工龄 3–5年')
  assert.equal(card.intro.includes('13800138000'), false)
  assert.equal(JSON.stringify(card).includes(job.contactPhone), false)
  const shared = context.jobShare(job, false, 'wxfile://generated.png')
  assert.equal(shared.imageUrl, 'wxfile://generated.png')
  assert.equal(shared.title, '电工 · 600元/天 · 福建省 厦门市 · 包吃住 · 报销单程')
  assert.equal(context.jobShare({ ...job, status: 0 }, false, 'wxfile://generated.png').imageUrl, '/static/img/brand-logo.png')
})

test('friend share waits for the cover and falls back cleanly when canvas is unavailable', async () => {
  const { context } = runtime()
  const detail = page(context, 'pages/jobDetail/jobDetail.vue')
  const instance = { job: { id: 'cover-job', title: '电工', status: 1 }, $refs: { shareCover: { currentImage: () => '', prepare: async () => 'wxfile://cover.png' } } }
  const payload = detail.onShareAppMessage.call(instance)
  assert.equal((await payload.promise).imageUrl, 'wxfile://cover.png')
  instance.$refs.shareCover.prepare = async () => ''
  assert.equal((await detail.onShareAppMessage.call(instance).promise).imageUrl, '/static/img/brand-logo.png')
  instance.job.status = 0
  assert.equal(detail.onShareAppMessage.call(instance).promise, undefined)
})

test('share menus enable both channels and skip unsupported timeline preview APIs', () => {
  const { context, calls } = runtime()
  context.setPageShareEnabled()
  context.setPageShareEnabled(false)
  assert.equal(calls[0].method, 'show')
  assert.equal(calls[0].menus.join(','), 'shareAppMessage,shareTimeline')
  assert.equal(calls[1].method, 'hide')
  const preview = runtime(1154)
  assert.equal(preview.context.isTimelinePreview(), true)
  preview.context.setPageShareEnabled()
  preview.context.setPageShareEnabled(false)
  assert.equal(preview.calls.length, 0)
})

test('page share hooks close the sheet and keep job and home destinations distinct', () => {
  const { context } = runtime()
  let closed = 0
  const job = { id: 'shared-job', status: 1, title: '焊工' }
  const instance = { job, $refs: { shareSheet: { close: () => closed++ } } }
  const detail = page(context, 'pages/jobDetail/jobDetail.vue')
  assert.equal(detail.onShareAppMessage.call(instance).path, '/pages/jobDetail/jobDetail?id=shared-job')
  assert.equal(detail.onShareTimeline.call(instance).query, 'id=shared-job')
  const home = page(context, 'pages/index/index.vue')
  assert.equal(home.onShareAppMessage.call(instance).path, '/pages/index/index')
  assert.equal(home.onShareTimeline.call(instance).query, '')
  assert.equal(closed, 2)
})

test('timeline visitors load job details without private account checks; missing jobs disable sharing', async () => {
  const { context, calls } = runtime(1154)
  context.api = { getJobDetail: async () => ({ data: { id: 'shared-job', title: '管工', status: 1 } }) }
  const component = page(context, 'pages/jobDetail/jobDetail.vue')
  const instance = { ...component.data(), jobId: 'shared-job' }
  Object.entries(component.methods).forEach(([name, method]) => { instance[name] = method.bind(instance) })
  await instance.load()
  assert.equal(instance.job.id, 'shared-job')
  assert.equal(instance.timelinePreview, true)
  assert.equal(instance.applied, false)
  assert.equal(instance.favorited, false)
  assert.equal(calls.length, 0)

  context.uni.getLaunchOptionsSync = () => ({ scene: 1001 })
  context.api.getJobDetail = async () => { throw { code: 404 } }
  await instance.load()
  assert.equal(instance.job, null)
  assert.equal(instance.error, '信息不存在或已下架')
  assert.equal(calls.at(-1).method, 'hide')
})

test('free text shares never expose an unlocked phone or synthetic salary', () => {
 const {context}=runtime()
 for(const phone of ['13800138000','138-0013-8000','+86 138 0013 8000']) {
  const job={id:'post',status:1,contentFormat:'post',title:'管工招聘',intro:'管工招聘\n包吃住，电话 '+phone,salary:0,salaryUnit:4}
  const card=context.jobShareCard(job), share=context.jobShare(job)
  assert.equal(card.salary,'');assert.equal(card.contentFormat,'post');assert.ok(!JSON.stringify([card,share]).includes(phone));assert.ok(!share.title.includes('面议'));assert.ok(share.title.includes('包吃住'))
 }
})

test('sharing unlocked posts uses the public body so WeChat IDs stay hidden', () => {
 const {context}=runtime()
 const job={id:'wechat-post',status:1,contentFormat:'post',title:'招工',intro:'招工\n微信 hehai_test_2026',shareIntro:'招工\n微信 ***',contactWechat:'hehai_test_2026'}
 const output=JSON.stringify([context.jobShareCard(job),context.jobShare(job),context.jobShare(job,true)])
 assert.ok(!output.includes(job.contactWechat));assert.ok(output.includes('微信 ***'))
})
