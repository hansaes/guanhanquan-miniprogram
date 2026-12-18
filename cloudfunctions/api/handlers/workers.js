const L = require('../lib')

const FIELDS = ['name', 'jobTypes', 'certificateInfo', 'workExperience', 'techDescription',
  'expectArea', 'expectSalary', 'availableTime', 'contactPhone', 'wechat', 'avatar',
  'certificateImages', 'status']

const CONTENT_FIELDS = ['name', 'jobTypes', 'certificateInfo', 'workExperience', 'techDescription',
  'expectArea', 'expectSalary', 'availableTime', 'contactPhone', 'wechat', 'avatar', 'certificateImages']

function pick(d) {
  const out = {}
  FIELDS.forEach((k) => {
    if (d[k] !== undefined && d[k] !== null) out[k] = d[k]
  })
  return out
}

const resumePhone = (r) => r.contactPhoneEnc ? L.decryptText(r.contactPhoneEnc) : (r.contactPhone || '')
const visible = (r) => r.status === 0 && (r.reviewStatus === undefined || r.reviewStatus === 1)

async function findMine(openid) {
  const res = await L.db().collection('resumes').where({ _openid: openid }).limit(1).get()
  return res.data[0] || null
}

function shape(r, fullPhone) {
  return {
    id: r._id,
    name: r.name || '未填写',
    avatar: r.avatar || '',
    jobTypes: r.jobTypes || [],
    certificateInfo: r.certificateInfo || '',
    certificateImages: r.certificateImages || [],
    workExperience: r.workExperience || '',
    techDescription: r.techDescription || '',
    expectArea: r.expectArea || '',
    expectSalary: r.expectSalary || '',
    availableTime: r.availableTime || '',
    contactPhone: fullPhone ? resumePhone(r) : L.maskPhone(resumePhone(r)),
    wechat: fullPhone ? (r.wechat || '') : '',
    status: r.status === undefined ? 0 : r.status,
    reviewStatus: r.reviewStatus === undefined ? 1 : r.reviewStatus,
    rejectReason: r.rejectReason || '',
    updatedAt: r.updatedAt
  }
}

exports.myProfile = async (ctx) => {
  const resume = await findMine(ctx.openid)
  if (!resume) {
    return L.ok({
      name: ctx.user.nickname || '',
      jobTypes: [],
      certificateInfo: '',
      certificateImages: [],
      workExperience: '',
      techDescription: '',
      expectArea: '',
      expectSalary: '',
      availableTime: '',
      contactPhone: ctx.user.phone || '',
      wechat: '',
      status: 0,
      reviewStatus: 1,
      rejectReason: ''
    })
  }
  return L.ok(shape(resume, true))
}

exports.updateProfile = async (ctx) => {
  const resume = await findMine(ctx.openid)
  const data = pick(ctx.data || {})
  const hasContent = CONTENT_FIELDS.some((k) => data[k] !== undefined)
  if (data.contactPhone !== undefined) {
    data.contactPhoneEnc = L.encryptText(String(data.contactPhone))
    delete data.contactPhone
  }
  if (resume) {
    const patch = Object.assign({}, data, { updatedAt: Date.now() })
    if (hasContent) {
      patch.reviewStatus = 0
      patch.rejectReason = ''
    }
    await L.db().collection('resumes').doc(resume._id).update({ data: patch })
    const merged = Object.assign({}, resume, patch)
    const awarded = await awardProfileTask(ctx, merged)
    return L.ok(Object.assign(shape(merged, true), { taskAwarded: awarded }))
  }
  const doc = Object.assign({}, data, {
    _openid: ctx.openid,
    status: data.status === undefined ? 0 : data.status,
    reviewStatus: 0,
    rejectReason: '',
    createdAt: Date.now(),
    updatedAt: Date.now()
  })
  const add = await L.db().collection('resumes').add({ data: doc })
  const awarded = await awardProfileTask(ctx, doc)
  return L.ok(Object.assign(shape(Object.assign({ _id: add._id }, doc), true), { taskAwarded: awarded }))
}

/** 一次性任务：完善简历（姓名 + 工种 + 手机号）奖励积分 */
async function awardProfileTask(ctx, resume) {
  if (ctx.user && ctx.user.profileTaskRewarded) return 0
  if (!resume.name || !Array.isArray(resume.jobTypes) || !resume.jobTypes.length) return 0
  if (!resume.contactPhoneEnc && !resume.contactPhone) return 0
  const points = Number(await L.getConfig('profileTaskPoints', 5))
  if (!points) return 0
  await L.db().collection('users').doc(ctx.user._id).update({
    data: { points: L.cmd().inc(points), profileTaskRewarded: true, updatedAt: Date.now() }
  })
  await L.db().collection('wallet').add({
    data: {
      openid: ctx.openid, type: 1, amount: points,
      businessType: '任务', businessId: 'profile', remark: '完善简历',
      createdAt: Date.now()
    }
  })
  return points
}

exports.deleteProfile = async (ctx) => {
  const resume = await findMine(ctx.openid)
  if (!resume) return L.fail('没有可删除的简历', 404)
  await L.db().collection('resumes').doc(resume._id).update({
    data: { status: 1, deletedAt: Date.now(), updatedAt: Date.now() }
  })
  return L.ok({ deleted: true })
}

exports.list = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const d = ctx.data
  let w = { status: 0, reviewStatus: 1 }
  if (d.categoryId) w.jobTypes = L.db().RegExp({ regexp: String(d.categoryId), options: 'i' })
  if (d.keyword) {
    w = L.withKeyword(w, ['name', 'techDescription', 'expectArea'], d.keyword)
  }
  const coll = L.db().collection('resumes').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('updatedAt', 'desc').skip(skip).limit(pageSize).get()
  return L.ok(L.listResult(res.data.map((r) => shape(r, false)), total, page, pageSize))
}

exports.detail = async (ctx) => {
  const res = await L.db().collection('resumes').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('简历不存在', 404)
  const r = res.data
  const isOwner = r._openid === ctx.openid
  if (!isOwner && !visible(r)) return L.fail('简历不存在或未通过审核', 404)

  let fullPhone = isOwner
  let contactAvailable = isOwner
  if (!isOwner && ctx.user) {
    const ownerRes = await L.db().collection('users').where({ _openid: r._openid }).limit(1).get()
    const owner = ownerRes.data[0]
    contactAvailable = !!owner && owner.status !== 1 && owner.showPhone !== false
    const unlocked = await L.db().collection('resumeUnlocks').where({ openid: ctx.openid, resumeId: r._id }).limit(1).get()
    fullPhone = contactAvailable && unlocked.data.length > 0
  }
  return L.ok({ ...shape(r, fullPhone), contactUnlocked: fullPhone, contactAvailable,
    unlockCost: fullPhone ? 0 : Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5) })
}

exports.unlockContact = async (ctx) => {
  const result = await exports.detail(ctx)
  if (!result.success) return result
  const detail = result.data
  if (!detail.contactAvailable) return L.fail('该用户暂未开放联系方式', 403)
  const res = await L.db().collection('resumes').doc(ctx.params.id).get()
  const resume = res.data
  if (!resumePhone(resume)) return L.fail('该简历未填写联系方式', 400)
  if (!detail.contactUnlocked) {
    const cost = detail.unlockCost
    const charged = await L.db().collection('users').where({ _id: ctx.user._id, points: L.cmd().gte(cost) }).update({ data: { points: L.cmd().inc(-cost) } })
    if (charged.stats.updated !== 1) return L.fail('积分不足，请先签到获取积分', 402)
    await L.db().collection('resumeUnlocks').add({ data: { openid: ctx.openid, resumeId: resume._id, createdAt: Date.now() } })
    await L.db().collection('wallet').add({ data: { openid: ctx.openid, type: 2, amount: -cost, businessType: '查看简历联系方式', businessId: resume._id, remark: resume.name, relatedSnapshot: require('../finance-context').snapshot('resume', resume), createdAt: Date.now() } })
  }
  return L.ok({ contactPhone: resumePhone(resume), wechat: resume.wechat || '', contactUnlocked: true, unlockCost: 0 })
}

exports.resumePhone = resumePhone
