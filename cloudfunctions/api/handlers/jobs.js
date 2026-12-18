const L = require('../lib')
const { jobContent, jobConditions } = require('../job-input')
const { load: loadContent } = require('./content')
const post = require('../job-post')
const { isMiniAdmin, operation } = require('../mini-admin')

const JOB_FIELDS = [
  'title', 'categoryId', 'jobType', 'salary', 'salaryUnit', 'workArea', 'workAddress',
  'duration', 'certificateReq', 'ageLimit', 'techReq', 'otherReq', 'payType',
  'accommodation', 'travelReimburse', 'otherBenefits', 'contactName', 'wechatSame',
  'isUrgent', 'longitude', 'latitude', 'workerCount', 'genderLimit'
]

const DAY = 24 * 3600 * 1000

function pick(data) {
  const out = {}
  JOB_FIELDS.forEach((k) => {
    if (data[k] !== undefined && data[k] !== null && data[k] !== '') out[k] = data[k]
  })
  return out
}

function brief(job, now = Date.now()) {
  return {
    id: job._id,
    contentFormat: job.contentFormat || 'structured',
    intro: post.body(job),
    images: job.images || [],
    title: post.title(job),
    categoryId: job.categoryId,
    jobType: job.jobType,
    salary: job.salary,
    salaryUnit: job.salaryUnit || 1,
    workArea: post.text(job, 'workArea'),
    workAddress: job.workAddress || '',
    certificateReq: job.certificateReq || '',
    accommodation: job.accommodation,
    travelReimburse: job.travelReimburse,
    contactName: job.contactName || '',
    employerAvatar: job.employerAvatar || '',
    duration: job.duration,
    isTop: !!job.isTop && Number(job.topExpireAt || 0) > now,
    isUrgent: !!job.isUrgent,
    status: job.status,
    viewCount: job.viewCount || 0,
    applyCount: job.applyCount || 0,
    createdAt: job.createdAt,
    priorityAt: job.priorityAt || job.createdAt || 0,
    employerName: job.employerName || '',
    employerVerified: !!job.employerVerified,
    latitude: job.latitude,
    longitude: job.longitude,
    expireAt: job.expireAt || 0,
    topExpireAt: job.topExpireAt || 0
  }
}

async function unlockState(openid, jobId) {
  if (!openid) return false
  const res = await L.db().collection('unlocks').where({ openid, jobId }).limit(1).get()
  return res.data.length > 0
}

/** 懒过期：读取前把到期岗位置为已过期，把到期置顶取消。无需定时任务也能保证展示正确。 */
async function sweepExpired() {
  const now = Date.now()
  const jobs = L.db().collection('jobs')
  await jobs.where({ status: 1, expireAt: L.cmd().lte(now) }).update({
    data: { status: 3, isTop: false, updatedAt: now }
  })
  await jobs.where({ isTop: true, topExpireAt: L.cmd().lte(now) }).update({
    data: { isTop: false, updatedAt: now }
  })
}

exports.create = async (ctx) => {
  const d = ctx.data || {}
  const isPost = d.contentFormat === 'post'
  const content = isPost ? post.normalize(d, {}, ctx.user, ctx.isHttp) : jobContent(d)
  if (content.error) return L.fail(content.error)
  const required = ['title', 'categoryId', 'salary', 'workArea', 'contactName', 'contactPhone']
  for (const k of isPost ? [] : required) {
    if (k === 'salary' && Number(d.salaryUnit) === 4) continue
    if (!d[k]) return L.fail('缺少必填项：' + k)
  }
  const conditions = isPost ? {} : jobConditions(d, {}, (await loadContent()).dictionaries)
  if (conditions.error) return L.fail(conditions.error)
  const allowedDays = [7, 15, 30]
  const requested = parseInt(d.validDays, 10)
  const days = allowedDays.indexOf(requested) >= 0
    ? requested
    : (parseInt(await L.getConfig('jobValidDays', 7), 10) || 7)
  const now = Date.now()
  const job = Object.assign(pick(d), content, conditions, {
    ownerOpenid: ctx.openid,
    employerName: ctx.user.enterprise && ctx.user.enterprise.companyName || ctx.user.nickname || '',
    employerVerified: !!ctx.user.enterpriseVerified,
    employerAvatar: ctx.user.avatar || '',
    contactPhoneEnc: isPost ? content.contactPhoneEnc : L.encryptText(d.contactPhone),
    isTop: false,
    requestTop: false,
    status: 0, // 0 待审核 1 通过 2 下架 3 过期 4 拒绝
    rejectReason: '',
    viewCount: 0,
    applyCount: 0,
    createdAt: now,
    priorityAt: now,
    updatedAt: now,
    expireAt: now + days * DAY
  })
  const add = await L.db().collection('jobs').add({ data: job })
  return L.ok({ id: add._id, status: job.status, expireAt: job.expireAt })
}

exports.list = async (ctx) => {
  await sweepExpired()
  const { page, pageSize, skip } = L.pager(ctx.data)
  const d = ctx.data
  let w = { status: 1 }
  if (d.minAge !== undefined || d.maxAge !== undefined) {
    const min = Number(d.minAge), max = Number(d.maxAge)
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 100 || min > max) return L.fail('请选择1–100岁之间的有效年龄区间')
    // Return jobs whose accepted ages intersect the selected interval.
    w.minAge = L.cmd().lte(max)
    w.maxAge = L.cmd().gte(min)
  } else if (d.age !== undefined && d.age !== '') {
    const age = Number(d.age)
    if (!Number.isInteger(age) || age < 1 || age > 100) return L.fail('请填写1–100之间的年龄')
    w.minAge = L.cmd().lte(age)
    w.maxAge = L.cmd().gte(age)
  }
  if (d.categoryId) w.categoryId = d.categoryId
  if (d.regionCode) {
    const pattern = require('../regions').filterPattern(d.regionCode)
    if (!pattern) return L.fail('地区无效', 400)
    w.workArea = L.db().RegExp({ regexp: pattern, options: 'i' })
  } else if (d.city) w.workArea = L.db().RegExp({ regexp: String(d.city), options: 'i' })
  if (d.minSalary && d.maxSalary) {
    w.salary = L.cmd().gte(Number(d.minSalary)).and(L.cmd().lte(Number(d.maxSalary)))
  } else if (d.minSalary) {
    w.salary = L.cmd().gte(Number(d.minSalary))
  } else if (d.maxSalary) {
    w.salary = L.cmd().lte(Number(d.maxSalary))
  }
  if (d.isUrgent) w.isUrgent = true
  if (d.verified) w.employerVerified = true
  // 薪资筛选和高薪推荐统一以日薪比较，避免小时/月薪混排。
  if (d.minSalary || d.maxSalary || d.sort === 'salary') w.salaryUnit = L.cmd().nin([2, 3, 4])
  if (d.createdWithin) {
    const hours = Number(d.createdWithin)
    if (hours > 0) w.createdAt = L.cmd().gte(Date.now() - hours * 3600 * 1000)
  }
  if (d.keyword) {
    w = L.withKeyword(w, ['title', 'intro', 'workArea', 'techReq', 'employerName'], String(d.keyword).trim())
  }

  const coll = L.db().collection('jobs')
  const total = (await coll.where(w).count()).total
  let query = coll.where(w).orderBy('isTop', 'desc')
  if (d.sort === 'salary') query = query.orderBy('salary', 'desc')
  else if (d.sort === 'views') query = query.orderBy('viewCount', 'desc')
  const res = await query.orderBy('priorityAt', 'desc').skip(skip).limit(pageSize).get()
  const records = await Promise.all(res.data.map(async j => ({ ...brief(j), images: await post.images(ctx, j.images || []) })))
  return L.ok(L.listResult(records, total, page, pageSize))
}

exports.detail = async (ctx) => {
  await sweepExpired()
  const id = ctx.params.id
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  const job = res.data
  const isOwner = ctx.openid === job.ownerOpenid
  const viewer = ctx.openid ? (await L.db().collection('users').where({ _openid: ctx.openid }).limit(1).get()).data[0] : null
  const manager = isMiniAdmin(viewer)
  if (job.status === 5 || (job.status !== 1 && !isOwner && !manager)) {
    return L.fail(job.status === 3 ? '信息已过期' : '信息已下架', 404)
  }

  if (ctx.openid && !isOwner) {
    await L.db().collection('jobs').doc(id).update({ data: { viewCount: L.cmd().inc(1) } })
  }

  const unlocked = isOwner || manager || await unlockState(ctx.openid, id)
  const now = Date.now()

  return L.ok({
    id: job._id,
    title: post.title(job),
    categoryId: job.categoryId,
    jobType: job.jobType,
    salary: job.salary,
    salaryUnit: job.salaryUnit || 1,
    workArea: post.text(job, 'workArea'),
    workAddress: job.workAddress,
    duration: job.duration,
    certificateReq: job.certificateReq,
    durationUnit: job.durationUnit,
    durationValue: job.durationValue,
    experienceReq: job.experienceReq,
    medicalExamCost: job.medicalExamCost,
    criminalRecordReq: job.criminalRecordReq,
    workLanguage: job.workLanguage,
    ageLimit: job.ageLimit,
    minAge: job.minAge,
    maxAge: job.maxAge,
    contentFormat: job.contentFormat || 'structured',
    intro: post.body(job, unlocked),
    shareIntro: post.body(job),
    images: await post.images(ctx, job.images || []),
    employerAvatar: job.employerAvatar || '',
    techReq: job.techReq,
    otherReq: job.otherReq,
    payType: job.payType,
    accommodation: job.accommodation,
    travelReimburse: job.travelReimburse,
    otherBenefits: job.otherBenefits,
    contactName: job.contactName,
    ...post.contacts(job, unlocked),
    contactUnlocked: unlocked,
    contactFree: job.contactFree === true,
    unlockCost: unlocked || job.contactFree === true ? 0 : Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5),
    wechatSame: !!job.wechatSame,
    isTop: !!job.isTop && Number(job.topExpireAt || 0) > now,
    isUrgent: !!job.isUrgent,
    status: job.status,
    employerName: job.employerName,
    employerVerified: !!job.employerVerified,
    isOwner,
    canManage: manager,
    version: Number(job.version || 0),
    ...(isOwner || manager ? { rejectReason: job.rejectReason || '', contactViewCount: (await L.db().collection('unlocks').where({ jobId: job._id }).count()).total } : {}),
    viewCount: job.viewCount || 0,
    applyCount: job.applyCount || 0,
    createdAt: job.createdAt,
    expireAt: job.expireAt || 0,
    topExpireAt: job.topExpireAt || 0
  })
}

exports.recommended = async (ctx) => exports.list(Object.assign({}, ctx, {
  data: Object.assign({ pageSize: 20 }, ctx.data)
}))

exports.nearby = async (ctx) => {
  await sweepExpired()
  const d = ctx.data || {}
  const lat = Number(d.latitude)
  const lng = Number(d.longitude)
  if (!lat || !lng) return exports.list(ctx)

  const { page, pageSize } = L.pager(d)
  const radius = Number(d.radiusKm || 300)

  const res = await L.db().collection('jobs').where({ status: 1 }).limit(200).get()
  const now = Date.now()
  const withDistance = res.data
    .filter((j) => typeof j.latitude === 'number' && typeof j.longitude === 'number')
    .map((j) => Object.assign({}, j, {
      distance: L.distanceKm(lat, lng, j.latitude, j.longitude)
    }))
    .filter((j) => j.distance <= radius)
    .sort((a, b) => a.distance - b.distance)

  const total = withDistance.length
  const slice = withDistance.slice((page - 1) * pageSize, page * pageSize)
  const records = await Promise.all(slice.map(async j => ({ ...brief(j, now), distance: j.distance, images: await post.images(ctx, j.images || []) })))
  return L.ok(L.listResult(records, total, page, pageSize))
}

exports.latest = async (ctx) => {
  await sweepExpired()
  const { page, pageSize, skip } = L.pager(ctx.data)
  const coll = L.db().collection('jobs').where({ status: 1 })
  const total = (await coll.count()).total
  const res = await coll.orderBy('isTop', 'desc').orderBy('priorityAt', 'desc').skip(skip).limit(pageSize).get()
  const records = await Promise.all(res.data.map(async j => ({ ...brief(j), images: await post.images(ctx, j.images || []) })))
  return L.ok(L.listResult(records, total, page, pageSize))
}

exports.mine = async (ctx) => {
  await sweepExpired()
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = { ownerOpenid: ctx.openid, status: L.cmd().neq(5) }
  if (ctx.data.status !== undefined && ctx.data.status !== '') w.status = Number(ctx.data.status)
  const coll = L.db().collection('jobs').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  const records = await Promise.all(res.data.map(async j => ({
    ...brief(j), images: await post.images(ctx, j.images || []), rejectReason: j.rejectReason || '',
    topOrder: require('../top-terms.cjs').quote(j),
    contactViewCount: (await L.db().collection('unlocks').where({ jobId: j._id }).count()).total
  })))
  return L.ok(L.listResult(records, total, page, pageSize))
}

exports.update = async (ctx) => {
  const id = ctx.params.id
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  const manager = isMiniAdmin(ctx.user)
  if (res.data.ownerOpenid !== ctx.openid && !manager) return L.fail('无权修改', 403)
  if ((manager && res.data.ownerOpenid !== ctx.openid) || ctx.data.expectedVersion !== undefined) {
    if (!Number.isInteger(ctx.data.expectedVersion) || ctx.data.expectedVersion !== Number(res.data.version || 0)) return L.fail('帖子已变化，请刷新后重新编辑', 409)
  }
  if (Number(res.data.status) === 5) return L.fail('已删除的岗位不可编辑', 410)
  if (Number(res.data.status) === 7) return L.fail('删除申请审核中，暂不可编辑', 409)
  const previous = { ...res.data, ...post.contacts(res.data) }
  const isPost = ctx.data.contentFormat === 'post' || res.data.contentFormat === 'post'
  const content = isPost ? post.normalize(ctx.data, previous, ctx.user, ctx.isHttp) : jobContent(ctx.data, res.data)
  if (content.error) return L.fail(content.error)
  const conditions = isPost ? {} : jobConditions(ctx.data, previous, (await loadContent()).dictionaries)
  if (conditions.error) return L.fail(conditions.error)

  const allowedDays = [7, 15, 30]
  const requested = parseInt(ctx.data.validDays, 10)
  const days = allowedDays.indexOf(requested) >= 0
    ? requested
    : (parseInt(await L.getConfig('jobValidDays', 7), 10) || 7)
  const now = Date.now()
  const patch = Object.assign(pick(ctx.data), content, conditions, {
    updatedAt: now,
    status: res.data.status === 6 ? 6 : 0,
    expireAt: now + days * DAY,
    rejectReason: ''
  })
  if (manager) patch.lastMiniAdminOperation = operation(ctx.user, 'edit')
  if (!isPost && ctx.data.contactPhone) patch.contactPhoneEnc = L.encryptText(ctx.data.contactPhone)
  return require('../job-top').updateWithSettlement(ctx, id, patch, { allowMiniAdmin: true })
}

exports.setContactAccess = async ctx => {
  if (!isMiniAdmin(ctx.user)) return L.fail('需要小程序管理员权限', 403)
  if (typeof ctx.data.contactFree !== 'boolean') return L.fail('请选择有效的联系方式查看方式')
  const found = await L.db().collection('jobs').doc(ctx.params.id).get().catch(() => null)
  if (!found?.data || found.data.status === 5) return L.fail('招工信息不存在', 404)
  if (found.data.status === 7) return L.fail('删除申请审核中，暂不可设置', 409)
  await L.db().collection('jobs').doc(ctx.params.id).update({ data: {
    contactFree: ctx.data.contactFree,
    contactAccessOperation: operation(ctx.user, 'contact-access', { contactFree: ctx.data.contactFree }),
    updatedAt: Date.now()
  } })
  return L.ok({ id: ctx.params.id, contactFree: ctx.data.contactFree })
}

exports.setStatus = async (ctx) => {
  const id = ctx.params.id
  const target = Number(ctx.data.status)
  if (![1, 2].includes(target)) return L.fail('状态值不合法')
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  if (res.data.ownerOpenid !== ctx.openid) return L.fail('无权操作', 403)
  const current = Number(res.data.status)
  if (target === 2 && current !== 1) return L.fail('只有已发布的岗位可以暂停')
  if (target === 1 && current !== 2) return L.fail('只有已暂停的岗位可以恢复')
  if (target === 1 && Number(res.data.expireAt) <= Date.now()) return L.fail('岗位已过期，请编辑后重新提交审核', 409)
  if (target === 2) return require('../job-top').updateWithSettlement(ctx, id, { status: target, updatedAt: Date.now() })
  await L.db().collection('jobs').doc(id).update({ data: { status: target, updatedAt: Date.now() } })
  return L.ok({ id, status: target })
}

exports.remove = async (ctx) => {
  const id = ctx.params.id
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  if (res.data.ownerOpenid !== ctx.openid) return L.fail('无权删除', 403)
  if (res.data.status === 7) return L.ok({ id, status: 7 })
  if (res.data.status === 5) return L.fail('岗位已删除', 410)
  return require('../job-top').updateWithSettlement(ctx, id, { status: 7, deletionRequestedAt: Date.now(), updatedAt: Date.now() })
}

exports.unlockContact = async (ctx) => {
  await sweepExpired()
  const id = ctx.params.id
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  const job = res.data
  if (job.status !== 1 && job.ownerOpenid !== ctx.openid) return L.fail('信息已下架或过期', 404)

  const already = await unlockState(ctx.openid, id)
  if (already || job.ownerOpenid === ctx.openid) {
    return L.ok(post.contacts(job))
  }

  const cost = job.contactFree === true ? 0 : Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5)
  if (ctx.data.expectedCost !== undefined && ctx.data.expectedCost !== cost) return L.fail('查看费用已变化，请刷新后重新确认', 409)
  const upd = cost ? await L.db().collection('users')
    .where({ _id: ctx.user._id, points: L.cmd().gte(cost) })
    .update({ data: { points: L.cmd().inc(-cost) } }) : { stats: { updated: 1 } }
  if (!upd.stats || upd.stats.updated !== 1) {
    return L.fail('积分不足，请先签到获取积分', 402)
  }

  await L.db().collection('unlocks').add({
    data: { openid: ctx.openid, jobId: id, cost, createdAt: Date.now() }
  })
  if (cost) await L.db().collection('wallet').add({
    data: {
      openid: ctx.openid,
      type: 2,
      amount: -cost,
      businessType: '查看联系方式',
      businessId: id,
      remark: job.title,
      relatedSnapshot: require('../finance-context').snapshot('job', job),
      createdAt: Date.now()
    }
  })
  return L.ok({ ...post.contacts(job), cost })
}

exports.top = ctx => require('../job-top').command(ctx)
exports.cancelTop = ctx => require('../job-top').command(ctx, true)

exports.refresh = async (ctx) => {
  await sweepExpired()
  const id = ctx.params.id
  const res = await L.db().collection('jobs').doc(id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)
  if (res.data.ownerOpenid !== ctx.openid) return L.fail('无权操作', 403)
  if (res.data.status !== 1) return L.fail('岗位审核通过后才能刷新')

  const cost = Number(await L.getConfig('refreshCost', 5))
  const upd = await L.db().collection('users')
    .where({ _id: ctx.user._id, points: L.cmd().gte(cost) })
    .update({ data: { points: L.cmd().inc(-cost) } })
  if (!upd.stats || upd.stats.updated !== 1) return L.fail('积分不足', 402)

  const now = Date.now()
  await L.db().collection('jobs').doc(id).update({ data: { priorityAt: now, updatedAt: now } })
  await L.db().collection('wallet').add({
    data: {
      openid: ctx.openid, type: 2, amount: -cost,
      businessType: '刷新', businessId: id, remark: res.data.title, createdAt: now,
      relatedSnapshot: require('../finance-context').snapshot('job', res.data)
    }
  })
  return L.ok({ id, cost, priorityAt: now })
}

exports.brief = brief
exports.sweepExpired = sweepExpired
