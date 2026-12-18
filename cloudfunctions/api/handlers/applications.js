const L = require('../lib')

const ACTIVE = ['pending', 'accepted']

exports.apply = async (ctx) => {
  const jobId = ctx.params.id
  const jobRes = await L.db().collection('jobs').doc(jobId).get().catch(() => null)
  if (!jobRes || !jobRes.data) return L.fail('招工信息不存在', 404)
  const job = jobRes.data
  if (job.status !== 1) return L.fail('该信息已下架或过期', 400)
  if (!ctx.user.phone) return L.fail('请先绑定手机号后再报名', 400)

  const dup = await L.db().collection('applications')
    .where({ jobId, workerOpenid: ctx.openid, status: L.cmd().in(ACTIVE) })
    .limit(1).get()
  if (dup.data.length) return L.fail('你已报名该岗位', 400)

  const now = Date.now()
  const app = {
    jobId,
    jobTitle: job.title,
    employerOpenid: job.ownerOpenid,
    workerOpenid: ctx.openid,
    workerName: ctx.user.nickname || ('工友' + String(ctx.user.phone).slice(-4)),
    workerPhoneEnc: L.encryptText(ctx.user.phone),
    coverLetter: (ctx.data && ctx.data.coverLetter) || '',
    status: 'pending',
    createdAt: now,
    updatedAt: now
  }
  const add = await L.db().collection('applications').add({ data: app })
  await L.db().collection('jobs').doc(jobId).update({ data: { applyCount: L.cmd().inc(1) } })
  await L.db().collection('notifications').add({
    data: {
      openid: job.ownerOpenid,
      title: '收到新的报名',
      content: (app.workerName || '有工人') + ' 报名了「' + job.title + '」',
      type: 2,
      isRead: false,
      createdAt: now
    }
  })
  return L.ok({ id: add._id, status: 'pending' })
}

exports.check = async (ctx) => {
  const res = await L.db().collection('applications')
    .where({ jobId: ctx.params.id, workerOpenid: ctx.openid, status: L.cmd().in(ACTIVE) })
    .orderBy('createdAt', 'desc').limit(1).get()
  return L.ok(res.data.length
    ? { applied: true, status: res.data[0].status, id: res.data[0]._id }
    : { applied: false })
}

exports.mine = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = { workerOpenid: ctx.openid }
  if (ctx.data.status) w.status = ctx.data.status
  const coll = L.db().collection('applications').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()

  const ids = res.data.map((a) => a.jobId).filter(Boolean)
  let jobs = []
  if (ids.length) {
    const jobRes = await L.db().collection('jobs').where({ _id: L.cmd().in(ids) }).limit(100).get()
    jobs = jobRes.data
  }
  const map = {}
  jobs.forEach((j) => { map[j._id] = j })
  const unlocks = ids.length ? (await L.db().collection('unlocks').where({ openid: ctx.openid, jobId: L.cmd().in(ids) }).limit(100).get()).data : []
  const unlockedIds = new Set(unlocks.map(u => u.jobId))

  const records = res.data.map((a) => {
    const job = map[a.jobId] || {}
    const accepted = a.status === 'accepted'
    const employerPhone = accepted && job.status === 1 && unlockedIds.has(a.jobId) && job.contactPhoneEnc ? L.decryptText(job.contactPhoneEnc) : ''
    return {
      id: a._id,
      jobId: a.jobId,
      jobDeleted: !job._id,
      jobTitle: a.jobTitle || job.title || '岗位已删除',
      jobSalary: job.salary || 0,
      jobSalaryUnit: job.salaryUnit || 1,
      jobContentFormat: job.contentFormat || 'structured',
      jobWorkArea: job.workArea || '',
      jobDuration: job.duration || '',
      employerName: job.employerName || '',
      employerPhone,
      status: a.status,
      coverLetter: a.coverLetter,
      createdAt: a.createdAt
    }
  })
  return L.ok(L.listResult(records, total, page, pageSize))
}

exports.cancel = async (ctx) => {
  const { jobId, appId } = ctx.params
  const res = await L.db().collection('applications').doc(appId).get().catch(() => null)
  if (!res || !res.data) return L.fail('报名记录不存在', 404)
  if (res.data.workerOpenid !== ctx.openid) return L.fail('无权操作', 403)
  if (res.data.jobId !== jobId) return L.fail('报名记录与岗位不匹配', 403)
  if (res.data.status !== 'pending') return L.fail('当前状态不可取消', 409)

  await L.db().collection('applications').doc(appId).update({
    data: { status: 'cancelled', updatedAt: Date.now() }
  })
  await L.db().collection('jobs')
    .where({ _id: jobId, applyCount: L.cmd().gt(0) })
    .update({ data: { applyCount: L.cmd().inc(-1) } })
  return L.ok({ id: appId, status: 'cancelled' })
}

exports.byJob = async (ctx) => {
  const jobId = ctx.params.id
  const jobRes = await L.db().collection('jobs').doc(jobId).get().catch(() => null)
  if (!jobRes || !jobRes.data) return L.fail('招工信息不存在', 404)
  if (jobRes.data.ownerOpenid !== ctx.openid) return L.fail('无权查看', 403)

  const res = await L.db().collection('applications')
    .where({ jobId }).orderBy('createdAt', 'desc').limit(100).get()
  const cost = Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5)
  const unlocks = await L.db().collection('applicationUnlocks').where({ openid: ctx.openid }).limit(1000).get()
  const unlockedIds = new Set(unlocks.data.map(u => u.applicationId))
  const workerIds = res.data.map(a => a.workerOpenid)
  const users = workerIds.length ? (await L.db().collection('users').where({ _openid: L.cmd().in(workerIds) }).limit(100).get()).data : []
  const available = new Set(users.filter(u => u.status !== 1 && u.showPhone !== false).map(u => u._openid))
  return L.ok({
    records: res.data.map((a) => ({
      id: a._id,
      workerName: a.workerName,
      workerPhone: unlockedIds.has(a._id) && available.has(a.workerOpenid) ? applicantPhone(a) : L.maskPhone(applicantPhone(a)),
      contactAvailable: available.has(a.workerOpenid),
      contactUnlocked: unlockedIds.has(a._id) && available.has(a.workerOpenid),
      unlockCost: unlockedIds.has(a._id) ? 0 : cost,
      status: a.status,
      coverLetter: a.coverLetter,
      createdAt: a.createdAt
    })),
    total: res.data.length,
    totalPage: 1
  })
}

const applicantPhone = a => a.workerPhoneEnc ? L.decryptText(a.workerPhoneEnc) : (a.workerPhone || '')

exports.unlockContact = async (ctx) => {
  const { jobId, appId } = ctx.params
  const job = await L.db().collection('jobs').doc(jobId).get().catch(() => null)
  if (!job?.data || job.data.ownerOpenid !== ctx.openid) return L.fail('无权查看', 403)
  const record = await L.db().collection('applications').doc(appId).get().catch(() => null)
  if (!record?.data || record.data.jobId !== jobId) return L.fail('报名记录不存在', 404)
  const application = record.data
  const users = await L.db().collection('users').where({ _openid: application.workerOpenid }).limit(1).get()
  if (!users.data[0] || users.data[0].status === 1 || users.data[0].showPhone === false) return L.fail('该用户暂未开放联系方式', 403)
  const phone = applicantPhone(application)
  if (!phone) return L.fail('该用户未填写联系方式', 400)
  const unlocked = await L.db().collection('applicationUnlocks').where({ openid: ctx.openid, applicationId: appId }).limit(1).get()
  if (!unlocked.data.length) {
    const cost = Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5)
    const charged = await L.db().collection('users').where({ _id: ctx.user._id, points: L.cmd().gte(cost) }).update({ data: { points: L.cmd().inc(-cost) } })
    if (charged.stats.updated !== 1) return L.fail('积分不足，请先签到获取积分', 402)
    await L.db().collection('applicationUnlocks').add({ data: { openid: ctx.openid, applicationId: appId, createdAt: Date.now() } })
    await L.db().collection('wallet').add({ data: { openid: ctx.openid, type: 2, amount: -cost, businessType: '查看报名联系方式', businessId: appId, remark: application.workerName, relatedSnapshot: require('../finance-context').snapshot('application', application), createdAt: Date.now() } })
  }
  return L.ok({ contactPhone: phone, workerPhone: phone, contactUnlocked: true, unlockCost: 0 })
}

async function changeStatus(ctx, status) {
  const { jobId, appId } = ctx.params
  const jobRes = await L.db().collection('jobs').doc(jobId).get().catch(() => null)
  if (!jobRes || !jobRes.data) return L.fail('招工信息不存在', 404)
  if (jobRes.data.ownerOpenid !== ctx.openid) return L.fail('无权操作', 403)

  const res = await L.db().collection('applications').doc(appId).get().catch(() => null)
  if (!res || !res.data) return L.fail('报名记录不存在', 404)
  if (res.data.jobId !== jobId) return L.fail('报名记录与岗位不匹配', 403)
  if (res.data.status !== 'pending') return L.fail('该报名已处理，请勿重复操作', 409)

  await L.db().collection('applications').doc(appId).update({
    data: { status, updatedAt: Date.now() }
  })
  await L.db().collection('notifications').add({
    data: {
      openid: res.data.workerOpenid,
      title: status === 'accepted' ? '报名已通过' : '报名未通过',
      content: '「' + jobRes.data.title + '」' + (status === 'accepted' ? '已同意你上岗，请联系老板' : '已被拒绝'),
      type: 2,
      isRead: false,
      createdAt: Date.now()
    }
  })
  return L.ok({ id: appId, status })
}

exports.accept = (ctx) => changeStatus(ctx, 'accepted')
exports.reject = (ctx) => changeStatus(ctx, 'rejected')
