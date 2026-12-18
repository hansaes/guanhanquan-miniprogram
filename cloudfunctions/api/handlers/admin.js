const crypto = require('crypto')
const L = require('../lib')

const DAY = 24 * 3600 * 1000

function hashPassword(password, salt) {
  return 'scrypt:' + crypto.scryptSync(password, salt, 64).toString('hex')
}

function passwordMatches(password, admin) {
  const expected = admin.passwordHash || ''
  const actual = expected.startsWith('scrypt:') ? hashPassword(password, admin.salt)
    : crypto.createHash('sha256').update(password + '|' + admin.salt).digest('hex')
  return actual.length === expected.length && crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
}

/** 把云存储 fileID 换成后台浏览器可访问的临时 URL */
async function tempUrlMap(ctx, ids) {
  const list = [...new Set((ids || []).filter(Boolean))]
  if (!list.length || !ctx.cloud || !ctx.cloud.getTempFileURL) return {}
  const map = {}
  try {
    for (let i = 0; i < list.length; i += 50) {
      const res = await ctx.cloud.getTempFileURL({ fileList: list.slice(i, i + 50) })
      ;(res.fileList || []).forEach((f) => {
        if (f.tempFileURL) map[f.fileID] = f.tempFileURL
      })
    }
  } catch (e) {
    // 单批失败不影响其他批次
  }
  return map
}

/* 管理端登录失败限制：单进程内存记账，冷启动重置；多实例部署需改数据库计数。 */
const loginFails = new Map()
const MAX_FAILS = 5
const LOCK_MS = 5 * 60 * 1000

exports.login = async (ctx) => {
  const { username, password } = ctx.data || {}
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password || username.length > 100 || password.length > 256) return L.fail('请输入有效账号和密码')

  const now = Date.now()
  const rec = loginFails.get(username)
  if (rec && rec.lockedUntil > now) return L.fail('尝试次数过多，请 5 分钟后再试', 429)

  const res = await L.db().collection('admins').where({ username }).limit(1).get()
  let admin = res.data[0]

  if (!admin) {
    // 首次部署引导：仅在 admins 为空且配置了 ADMIN_INIT_PASSWORD 时创建
    const total = (await L.db().collection('admins').count()).total
    const initPwd = process.env.ADMIN_INIT_PASSWORD || ''
    if (total === 0 && initPwd && username === (process.env.ADMIN_INIT_USERNAME || 'admin')) {
      if (password !== initPwd) {
        recordFail(username, now)
        return L.fail('账号或密码错误')
      }
      const salt = crypto.randomBytes(8).toString('hex')
      const doc = {
        username, salt, passwordHash: hashPassword(initPwd, salt),
        role: 'super', createdAt: Date.now()
      }
      const add = await L.db().collection('admins').add({ data: doc })
      admin = Object.assign({ _id: add._id }, doc)
    } else {
      recordFail(username, now)
      return L.fail('账号或密码错误')
    }
  }

  if (admin.enabled === false || !passwordMatches(password, admin)) {
    recordFail(username, now)
    return L.fail('账号或密码错误')
  }

  loginFails.delete(username)
  if (!admin.passwordHash.startsWith('scrypt:')) {
    await L.db().collection('admins').doc(admin._id).update({ data: { passwordHash: hashPassword(password, admin.salt) } })
  }
  const secret = await L.getConfig('adminSecret', process.env.ADMIN_SECRET || 'ghq-admin-secret')
  const token = L.signToken({
    adminId: admin._id,
    username: admin.username,
    role: admin.role,
    exp: Date.now() + 12 * 3600 * 1000
  }, secret)

  return L.ok({ token, username: admin.username, role: admin.role })
}

function recordFail(username, now) {
  const rec = loginFails.get(username) || { count: 0, lockedUntil: 0 }
  rec.count += 1
  if (rec.count >= MAX_FAILS) rec.lockedUntil = now + LOCK_MS
  loginFails.set(username, rec)
}

exports.overview = async () => {
  const dist = await distribution()
  const db = L.db()
  const now = Date.now()
  const startOfDay = new Date(new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10) + 'T00:00:00+08:00').getTime()
  const weekStart = now - 7 * DAY
  const monthStart = now - 30 * DAY
  const count = async (coll, where) => (await db.collection(coll).where(where || {}).count()).total

  const activeUsers = await db.collection('users')
    .where({ lastLoginAt: L.cmd().gte(startOfDay) }).limit(2000).get()
  const monthUsers = await db.collection('users')
    .where({ lastLoginAt: L.cmd().gte(monthStart) }).limit(5000).get()
  const mauSet = new Set(monthUsers.data.map((u) => u._openid))

  return L.ok({
    users: await count('users'),
    jobs: {
      total: await count('jobs'),
      pending: await count('jobs', { status: L.cmd().in([0, 6, 7]) }),
      online: await count('jobs', { status: 1 }),
      expired: await count('jobs', { status: 3 }),
      rejected: await count('jobs', { status: 4 })
    },
    applications: await count('applications'),
    reportsPending: await count('reports', { status: 0 }),
    enterprisePending: await count('users', { enterpriseStatus: 0 }),
    resumePending: await count('resumes', { reviewStatus: 0 }),
    today: {
      newUsers: await count('users', { createdAt: L.cmd().gte(startOfDay) }),
      newJobs: await count('jobs', { createdAt: L.cmd().gte(startOfDay) })
    },
    activeToday: activeUsers.data.length,
    mau: mauSet.size,
    weekJobs: await count('jobs', { createdAt: L.cmd().gte(weekStart) }),
    monthJobs: await count('jobs', { createdAt: L.cmd().gte(monthStart) }),
    monthUsers: await count('users', { createdAt: L.cmd().gte(monthStart) }),
    pendingFeedback: await count('feedback', { status: 0 }),
    byCategory: dist.byCategory,
    byRegion: dist.byRegion,
    trend7d: await trend7d()
  })
}

/** 工种与地区分布（取前 8） */
async function distribution() {
  const [res, catRes] = await Promise.all([
    L.db().collection('jobs').where({ status: 1 }).limit(1000).get(),
    L.db().collection('categories').limit(50).get().catch(() => ({ data: [] }))
  ])
  const catMap = {
    guandao: '管工', hanjie: '焊工', pugong: '普工', maogong: '铆工',
    qizhong: '起重工', diangong: '电工', jishuyuan: '技术员'
  }
  catRes.data.forEach((c) => { catMap[c._id] = c.name; catMap[c.key] = c.name })
  const now = Date.now()
  const cat = {}
  const region = {}
  res.data.filter((j) => !j.expireAt || j.expireAt > now).forEach((j) => {
    const c = catMap[j.categoryId] || j.jobType || j.title || '其他'
    cat[c] = (cat[c] || 0) + 1
    const r = String(j.workArea || '未填写').split(/[\s·,，]/)[0]
    region[r] = (region[r] || 0) + 1
  })
  const top = (obj) => Object.keys(obj)
    .map((k) => ({ name: k, count: obj[k] }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
  return { byCategory: top(cat), byRegion: top(region) }
}

exports.jobs = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  let w = {}
  if (ctx.data.status !== undefined && ctx.data.status !== '') w.status = Number(ctx.data.status)
  if (ctx.data.keyword) w = L.withKeyword(w, ['title', 'intro', 'workArea', 'employerName'], ctx.data.keyword)
  const coll = L.db().collection('jobs').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  return L.ok(L.listResult(res.data.map((j) => ({
    id: j._id, title: require('../job-post').title(j), salary: j.salary, salaryUnit: j.salaryUnit || 1,
    workArea: j.workArea, contactName: j.contactName, status: j.status, contentFormat: j.contentFormat || 'structured',
    rejectReason: j.rejectReason || '', ownerOpenid: j.ownerOpenid,
    createdAt: j.createdAt, expireAt: j.expireAt || 0, version: j.version || 1
  })), total, page, pageSize))
}

exports.jobDetail = async (ctx) => {
  const res = await L.db().collection('jobs').doc(ctx.params.id).get().catch(() => null)
  if (!res?.data) return L.fail('招工信息不存在', 404)
  const job = res.data
  const owners = await L.db().collection('users').where({ _openid: job.ownerOpenid }).limit(1).get()
  const owner = owners.data[0]
  const reports = (await L.db().collection('reports').where({ jobId: job._id }).orderBy('createdAt', 'desc').limit(100).get()).data
  const evidenceUrls = await tempUrlMap(ctx, reports.flatMap(row => row.evidence || []))
  const fields = ['title', 'intro', 'categoryId', 'salary', 'salaryUnit', 'duration', 'workArea', 'workAddress', 'ageLimit', 'minAge', 'maxAge', 'certificateReq', 'techReq', 'otherReq', 'payType', 'accommodation', 'travelReimburse', 'otherBenefits', 'contactName', 'wechatSame', 'isUrgent', 'isTop', 'status', 'rejectReason', 'createdAt', 'updatedAt', 'expireAt', 'viewCount', 'applyCount', 'version', 'reportHiddenAt', 'deletionRequestedAt']
  return L.ok({
    id: job._id,
    durationUnit: job.durationUnit,
    durationValue: job.durationValue,
    experienceReq: job.experienceReq,
    medicalExamCost: job.medicalExamCost,
    criminalRecordReq: job.criminalRecordReq,
    workLanguage: job.workLanguage,
    contactFree: job.contactFree === true,
    lastMiniAdminOperation: job.lastMiniAdminOperation || null,
    contactAccessOperation: job.contactAccessOperation || null,
    reports: reports.map(row => ({ id: row._id, reportType: row.reportType, reason: row.reason, status: row.status, handleRemark: row.handleRemark || '', createdAt: row.createdAt, evidenceUrls: (row.evidence || []).map(id => evidenceUrls[id] || '').filter(Boolean) })),
    ...Object.fromEntries(fields.map(key => [key, job[key]])),
    contentFormat: job.contentFormat || 'structured',
    intro: require('../job-post').body(job, true),
    title: require('../job-post').title(job),
    workArea: require('../job-post').text(job, 'workArea'),
    images: await require('../job-post').images(ctx, job.images || []),
    contactViewCount: (await L.db().collection('unlocks').where({ jobId: job._id }).count()).total,
    pendingReportCount: (await L.db().collection('reports').where({ jobId: job._id, status: L.cmd().in([0, 1]) }).count()).total,
    ...require('../job-post').contacts(job),
    owner: owner ? { id: owner._id, nickname: owner.nickname, userType: owner.userType, phone: owner.phone, status: owner.status || 0 } : null
  })
}

exports.reviewJob = async (ctx) => {
  if (typeof ctx.data?.pass !== 'boolean') return L.fail('审核结果无效')
  const pass = !!(ctx.data && ctx.data.pass)
  const patch = {
    updatedAt: Date.now(),
    status: pass ? 1 : 4,
    rejectReason: pass ? '' : String(ctx.data.reason || '')
  }
  const res = await L.db().collection('jobs').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('招工信息不存在', 404)

  const job = res.data
  if ((!([0, 6, 7].includes(job.status) || (!pass && [1, 2, 3].includes(job.status)))) || Number(ctx.data.expectedVersion) !== Number(job.version || 1)) return L.fail('岗位内容或状态已变化，请刷新后重新审核', 409)
  if (!pass && !String(ctx.data.reason || '').trim()) return L.fail('请填写驳回原因')
  if (job.status === 7) {
    if (pass) {
      const records = await L.db().collection('wallet').where({ businessId: job._id }).limit(1000).get()
      for (const record of records.data) {
        if (['查看联系方式', '置顶', '置顶退还', '刷新'].includes(record.businessType) && !record.relatedSnapshot) {
          await L.db().collection('wallet').doc(record._id).update({ data: { relatedSnapshot: { ...require('../finance-context').snapshot('job', job), source: 'deletion' } } })
        }
      }
      await L.db().collection('jobs').doc(job._id).remove()
    }
    else await L.db().collection('jobs').doc(job._id).update({ data: { ...patch, status: 0 } })
    await L.db().collection('notifications').add({ data: { openid: job.ownerOpenid, title: pass ? '招工信息已删除' : '删除申请未通过', content: pass ? `「${job.title}」已彻底删除。` : `「${job.title}」保持隐藏，需重新审核：${ctx.data.reason}`, type: 2, isRead: false, createdAt: Date.now() } })
    return L.ok({ id: job._id, status: pass ? 5 : 0, topApplied: false, topFailed: false })
  }
  if (pass && Number(job.expireAt) <= Date.now()) return L.fail('岗位已过期，请编辑后重新提交', 409)
  if (job.status === 6) await L.db().collection('reports').where({ jobId: job._id, status: L.cmd().in([0, 1]) }).update({ data: { status: pass ? 3 : 2, handleRemark: pass ? '岗位审核通过，恢复展示' : ctx.data.reason, handlerId: ctx.admin.adminId, handleTime: Date.now() } })
  if (pass) {
    const owners = await L.db().collection('users').where({ _openid: res.data.ownerOpenid }).limit(1).get()
    if (!owners.data[0] || owners.data[0].status === 1) return L.fail('发布者已被拉黑，不能上架岗位', 403)
  }

  await L.db().collection('jobs').doc(ctx.params.id).update({ data: patch })

  const topApplied = false, topFailed = false
  if (job.requestTop) await L.db().collection('jobs').doc(job._id).update({ data: { requestTop: false } })

  await L.db().collection('notifications').add({
    data: {
      openid: res.data.ownerOpenid,
      title: pass ? '招工信息审核通过' : '招工信息未通过审核',
      content: pass
        ? ('「' + res.data.title + '」已上线' + (topApplied ? '，并已置顶 7 天' : (topFailed ? '；积分不足，未完成置顶' : '')))
        : ('「' + res.data.title + '」被驳回：' + patch.rejectReason),
      type: 2, isRead: false, createdAt: Date.now()
    }
  })
  return L.ok({ id: ctx.params.id, status: patch.status, topApplied, topFailed })
}

exports.users = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = require('../user-export').userFilter(ctx.data)
  const coll = L.db().collection('users').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  const categories = await require('./categories').loadCategories()
  return L.ok(L.listResult(res.data.map((u) => ({
    id: u._id,
    nickname: u.nickname,
    phone: L.maskPhone(u.phone),
    ...require('../user-profile').fields(u),
    jobTypeNames: require('../user-profile').names(u, categories),
    userType: u.userType,
    points: u.points || 0,
    balance: u.balance || 0,
    status: u.status || 0,
    enterpriseStatus: u.enterpriseStatus !== undefined ? u.enterpriseStatus : (u.enterpriseVerified ? 1 : -1),
    enterpriseName: (u.enterprise && u.enterprise.companyName) || '',
    createdAt: u.createdAt
  })), total, page, pageSize))
}

exports.exportUsers = require('../user-export').exportUsers

exports.setMiniAdmin = async ctx => {
  if (typeof ctx.data.enabled !== 'boolean') return L.fail('管理员权限设置无效')
  const found = await L.db().collection('users').doc(ctx.params.id).get().catch(() => null)
  if (!found?.data) return L.fail('用户不存在', 404)
  if (ctx.data.enabled && found.data.status === 1) return L.fail('被拉黑的用户不能设为管理员', 409)
  await L.db().collection('users').doc(ctx.params.id).update({ data: {
    isMiniAdmin: ctx.data.enabled, miniAdminChangedBy: ctx.admin.adminId,
    miniAdminChangedAt: Date.now(), updatedAt: Date.now()
  } })
  return L.ok({ id: ctx.params.id, isMiniAdmin: ctx.data.enabled })
}

exports.userDetail = async (ctx) => {
  const res = await L.db().collection('users').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('用户不存在', 404)
  const u = res.data
  const categories = await require('./categories').loadCategories()
  const db = L.db()
  const [jobs, apps, records] = await Promise.all([
    db.collection('jobs').where({ ownerOpenid: u._openid }).count(),
    db.collection('applications').where({ workerOpenid: u._openid }).count(),
    db.collection('wallet').where({ openid: u._openid }).orderBy('createdAt', 'desc').limit(10).get()
  ])
  const recentJobs = await db.collection('jobs').where({ ownerOpenid: u._openid }).orderBy('createdAt', 'desc').limit(10).get()
  const recentApplications = await db.collection('applications').where({ workerOpenid: u._openid }).orderBy('createdAt', 'desc').limit(10).get()
  return L.ok({
    id: u._id,
    openid: u._openid,
    nickname: u.nickname,
    phone: u.phone || '',
    ...require('../user-profile').fields(u),
    jobTypeNames: require('../user-profile').names(u, categories),
    userType: u.userType,
    points: u.points || 0,
    balance: u.balance || 0,
    status: u.status || 0,
    avatar: u.avatar || '', city: u.city || '', intro: u.intro || '',
    banReason: u.banReason || '', bannedAt: u.bannedAt || 0,
    jobs: recentJobs.data.map(j => ({ id: j._id, title: require('../job-post').title(j), intro: require('../job-post').body(j), workArea: require('../job-post').text(j, 'workArea'), salary: j.salary, status: j.status, createdAt: j.createdAt })),
    applications: recentApplications.data.map(a => ({ id: a._id, jobId: a.jobId, jobTitle: a.jobTitle, status: a.status, coverLetter: a.coverLetter || '', createdAt: a.createdAt })),
    enterprise: u.enterprise || null,
    enterpriseStatus: u.enterpriseStatus !== undefined ? u.enterpriseStatus : (u.enterpriseVerified ? 1 : -1),
    showPhone: u.showPhone !== false,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || 0,
    counts: { jobs: jobs.total, applications: apps.total },
    wallet: records.data.map((r) => ({
      id: r._id, type: r.type, amount: r.amount, businessType: r.businessType,
      remark: r.remark, createdAt: r.createdAt
    }))
  })
}

exports.setUserStatus = async (ctx) => {
  const status = Number(ctx.data.status)
  if (![0, 1].includes(status)) return L.fail('状态值不合法')
  const record = await L.db().collection('users').doc(ctx.params.id).get().catch(() => null)
  if (!record?.data) return L.fail('用户不存在', 404)
  const reason = String(ctx.data.reason || '').trim()
  if (status === 1 && (!reason || reason.length > 300)) return L.fail('请填写1–300字的拉黑原因')
  await L.db().collection('users').doc(ctx.params.id).update({ data: { status, ...(status === 1 ? { isMiniAdmin: false } : {}), banReason: status === 1 ? reason : '', bannedAt: status === 1 ? Date.now() : 0, updatedAt: Date.now() } })
  if (status === 1) await L.db().collection('jobs').where({ ownerOpenid: record.data._openid, status: 1 }).update({ data: { status: 2, isTop: false, updatedAt: Date.now() } })
  return L.ok({ id: ctx.params.id, status })
}

/* ---------- 实名 / 企业认证审核 ---------- */
exports.verifications = async (ctx) => {
  if (ctx.data.type && ctx.data.type !== 'enterprise') return L.fail('接口不存在', 404)
  const type = 'enterprise'
  const status = ctx.data.status === undefined ? 0 : Number(ctx.data.status)
  const { page, pageSize, skip } = L.pager(ctx.data)
  const field = type === 'enterprise' ? 'enterpriseStatus' : 'realNameStatus'
  const coll = L.db().collection('users').where({ [field]: status })
  const total = (await coll.count()).total
  const res = await coll.orderBy('updatedAt', 'desc').skip(skip).limit(pageSize).get()
  const licenseIds = res.data.map((u) => u.enterprise && u.enterprise.license).filter(Boolean)
  const urls = await tempUrlMap(ctx, licenseIds)
  return L.ok(L.listResult(res.data.map((u) => ({
    id: u._id,
    openid: u._openid,
    nickname: u.nickname,
    phone: L.maskPhone(u.phone),
    realName: u.realName || '',
    idCardMasked: u.idCardMasked || '',
    enterprise: u.enterprise || null,
    licenseUrl: u.enterprise && u.enterprise.license ? (urls[u.enterprise.license] || '') : '',
    status,
    rejectReason: type === 'enterprise' ? (u.enterpriseRejectReason || '') : (u.realNameRejectReason || ''),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt
  })), total, page, pageSize))
}

exports.reviewVerification = async (ctx) => {
  if (ctx.data.type !== 'enterprise') return L.fail('接口不存在', 404)
  const type = 'enterprise'
  const pass = !!(ctx.data && ctx.data.pass)
  const reason = String((ctx.data && ctx.data.reason) || '')
  const res = await L.db().collection('users').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('用户不存在', 404)
  const u = res.data

  const patch = type === 'enterprise'
    ? (pass
        ? { enterpriseStatus: 1, enterpriseVerified: true, enterpriseRejectReason: '', updatedAt: Date.now() }
        : { enterpriseStatus: 2, enterpriseVerified: false, enterpriseRejectReason: reason, updatedAt: Date.now() })
    : (pass
        ? { realNameStatus: 1, realNameVerified: true, realNameRejectReason: '', updatedAt: Date.now() }
        : { realNameStatus: 2, realNameVerified: false, realNameRejectReason: reason, updatedAt: Date.now() })

  await L.db().collection('users').doc(ctx.params.id).update({ data: patch })
  await L.db().collection('notifications').add({
    data: {
      openid: u._openid,
      title: pass ? '认证审核通过' : '认证未通过',
      content: pass
        ? (type === 'enterprise' ? '企业认证已通过，发布岗位将展示已认证标识' : '实名认证已通过')
        : ('认证资料被驳回：' + (reason || '资料不完整')),
      type: 2, isRead: false, createdAt: Date.now()
    }
  })
  return L.ok({ id: ctx.params.id, type, status: pass ? 1 : 2 })
}

/* ---------- 简历审核 ---------- */
exports.resumes = async (ctx) => {
  const status = ctx.data.status === undefined ? 0 : Number(ctx.data.status)
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = { reviewStatus: status }
  if (ctx.data.keyword) w.name = L.db().RegExp({ regexp: String(ctx.data.keyword), options: 'i' })
  const coll = L.db().collection('resumes').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('updatedAt', 'desc').skip(skip).limit(pageSize).get()
  return L.ok(L.listResult(res.data.map((r) => ({
    id: r._id,
    openid: r._openid,
    name: r.name || '未填写',
    phone: r.contactPhoneEnc ? L.decryptText(r.contactPhoneEnc) : (r.contactPhone || ''),
    jobTypes: r.jobTypes || [],
    certificateInfo: r.certificateInfo || '',
    workExperience: r.workExperience || '',
    techDescription: r.techDescription || '',
    expectArea: r.expectArea || '',
    expectSalary: r.expectSalary || '',
    reviewStatus: r.reviewStatus === undefined ? 1 : r.reviewStatus,
    rejectReason: r.rejectReason || '',
    updatedAt: r.updatedAt
  })), total, page, pageSize))
}

exports.reviewResume = async (ctx) => {
  const pass = !!(ctx.data && ctx.data.pass)
  const reason = String((ctx.data && ctx.data.reason) || '')
  const res = await L.db().collection('resumes').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('简历不存在', 404)
  await L.db().collection('resumes').doc(ctx.params.id).update({
    data: {
      reviewStatus: pass ? 1 : 2,
      rejectReason: pass ? '' : reason,
      updatedAt: Date.now()
    }
  })
  await L.db().collection('notifications').add({
    data: {
      openid: res.data._openid,
      title: pass ? '求职简历审核通过' : '求职简历未通过',
      content: pass ? '你的简历已展示给招工方' : ('简历未通过：' + (reason || '资料不完整')),
      type: 2, isRead: false, createdAt: Date.now()
    }
  })
  return L.ok({ id: ctx.params.id, reviewStatus: pass ? 1 : 2 })
}

exports.blacklist = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = {}
  if (ctx.data.status !== undefined && ctx.data.status !== '') w.status = Number(ctx.data.status)
  const coll = L.db().collection('blacklist').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  const urls = await tempUrlMap(ctx, res.data.flatMap((b) => b.evidence || []))
  return L.ok(L.listResult(res.data.map((b) => ({
    id: b._id, bossPhone: b.bossPhoneMasked, bossName: b.bossName, reasonType: b.reasonType,
    reasonDetail: b.reasonDetail, evidence: b.evidence || [],
    evidenceUrls: (b.evidence || []).map((id) => urls[id] || ''),
    status: b.status, createdAt: b.createdAt
  })), total, page, pageSize))
}

exports.reviewBlacklist = async (ctx) => {
  const pass = !!(ctx.data && ctx.data.pass)
  await L.db().collection('blacklist').doc(ctx.params.id).update({
    data: { status: pass ? 1 : 2, reviewedAt: Date.now(), reviewerId: ctx.admin.adminId }
  })
  return L.ok({ id: ctx.params.id, status: pass ? 1 : 2 })
}

exports.reports = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = {}
  if (ctx.data.status !== undefined && ctx.data.status !== '') w.status = Number(ctx.data.status)
  if (ctx.data.reportType !== undefined && ctx.data.reportType !== '') {
    const type = Number(ctx.data.reportType)
    if (type !== 6 && !(await require('./content').load()).dictionaries.reportTypes.some(item => item.value === type)) return L.fail('举报类型无效')
    w.reportType = type
  }
  const coll = L.db().collection('reports').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  const urls = await tempUrlMap(ctx, res.data.flatMap((r) => r.evidence || []))
  const jobIds = [...new Set(res.data.map(r => r.jobId).filter(Boolean))]
  const jobs = jobIds.length ? (await L.db().collection('jobs').where({ _id: L.cmd().in(jobIds) }).limit(jobIds.length).get()).data : []
  const jobsById = new Map(jobs.map(job => [job._id, job]))
  return L.ok(L.listResult(res.data.map((r) => ({
    id: r._id, jobId: r.jobId || r.originalJobId, jobDeleted: !r.jobId, bossPhone: r.bossPhone, reportType: r.reportType,
    jobTitle: jobsById.get(r.jobId)?.title || '', jobStatus: jobsById.get(r.jobId)?.status,
    reason: r.reason, evidence: r.evidence || [],
    evidenceUrls: (r.evidence || []).map((id) => urls[id] || '').filter(Boolean),
    status: r.status, handleRemark: r.handleRemark || '', handleTime: r.handleTime || 0, createdAt: r.createdAt
  })), total, page, pageSize))
}

exports.handleReport = async (ctx) => {
  const status = Number(ctx.data.status)
  if (![0, 1, 2, 3].includes(status)) return L.fail('状态值不合法')

  const res = await L.db().collection('reports').doc(ctx.params.id).get().catch(() => null)
  if (!res || !res.data) return L.fail('举报记录不存在', 404)
  const report = res.data
  if (report.jobId) {
    const linked = await L.db().collection('jobs').doc(report.jobId).get().catch(() => null)
    if (linked?.data?.status === 6) return L.fail('该岗位已触发举报隐藏，请在招工审核中统一审核岗位及举报', 409)
    if (status === 2 && linked?.data && [0, 1, 2].includes(linked.data.status)) {
      await L.db().collection('jobs').doc(report.jobId).update({ data: { status: 6, isTop: false, reportHiddenAt: Date.now(), updatedAt: Date.now() } })
    }
  }
  if (report.reportType === 6) {
    if ([2, 3].includes(status)) return require('./management').reviewAppeal(ctx)
    if (![0, 1].includes(report.status)) return L.fail('该申诉已审核，请刷新列表', 409)
  }

  await L.db().collection('reports').doc(ctx.params.id).update({
    data: {
      status,
      handleRemark: String(ctx.data.remark || ''),
      handleTime: Date.now(),
      handlerId: ctx.admin && ctx.admin.adminId
    }
  })

  // 申诉被判定属实（类型 6 + 已处理）→ 撤销对应号码的黑名单标记
  let revoked = 0
  if (report.reportType === 6 && status === 2 && report.bossPhone) {
    const salt = String(await L.getConfig('phoneSalt', process.env.PHONE_SALT || 'ghq-phone-salt'))
    const hash = L.hashPhone(report.bossPhone, salt)
    const bl = await L.db().collection('blacklist')
      .where({ bossPhoneHash: hash, status: 1 }).limit(50).get()
    for (const b of bl.data) {
      await L.db().collection('blacklist').doc(b._id).update({
        data: { status: 2, revokedBy: ctx.admin && ctx.admin.adminId, revokedAt: Date.now(), revokeReason: '申诉核实' }
      })
      revoked += 1
    }
    if (revoked && report.reporterOpenid) {
      await L.db().collection('notifications').add({
        data: {
          openid: report.reporterOpenid,
          title: '申诉已通过',
          content: '你的申诉已核实，相关黑名单标记已撤销（共 ' + revoked + ' 条）。',
          type: 2,
          isRead: false,
          createdAt: Date.now()
        }
      })
    }
  }

  return L.ok({ id: ctx.params.id, status, revoked })
}

/* ---------- 公告 ---------- */
exports.announcements = async () => {
  const res = await L.db().collection('announcements').orderBy('createdAt', 'desc').limit(100).get()
  return L.ok(res.data.map(row => ({ ...row, id: row._id })))
}

exports.saveAnnouncement = async (ctx) => {
  const d = ctx.data || {}
  if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 50 || typeof d.content !== 'string' || !d.content.trim() || d.content.length > 2000) return L.fail('请填写标题（最多 50 字）和内容（最多 2000 字）')
  if ((d.pinned !== undefined && typeof d.pinned !== 'boolean') || (d.enabled !== undefined && typeof d.enabled !== 'boolean')) return L.fail('状态值不合法')
  if (d.id !== undefined && (typeof d.id !== 'string' || d.id.length > 128)) return L.fail('公告标识不合法')
  const doc = {
    title: d.title.trim(),
    content: d.content.trim(),
    pinned: !!d.pinned,
    enabled: d.enabled !== false,
    updatedAt: Date.now()
  }
  if (d.id) {
    const result = await L.db().collection('announcements').doc(d.id).update({ data: doc })
    if (!result.stats?.updated) return L.fail('公告不存在', 404)
    return L.ok({ id: d.id })
  }
  const add = await L.db().collection('announcements').add({
    data: Object.assign(doc, { createdAt: Date.now() })
  })
  return L.ok({ id: add._id })
}

exports.deleteAnnouncement = async (ctx) => {
  const result = await L.db().collection('announcements').doc(ctx.params.id).remove()
  if (!result.stats?.removed) return L.fail('公告不存在', 404)
  return L.ok({ id: ctx.params.id })
}

exports.banners = async () => {
  const res = await L.db().collection('banners').orderBy('sort', 'asc').limit(50).get()
  return L.ok(res.data.map(row => ({ ...row, id: row._id })))
}

exports.saveBanner = async (ctx) => {
  const d = ctx.data || {}
  if (typeof d.imageUrl !== 'string' || d.imageUrl.length > 2000 || !/^(https:\/\/[^\s]+|cloud:\/\/[^\s]+|ghq:\/\/[0-9a-f-]{36}|\/static\/[^\s]+)$/.test(d.imageUrl)) return L.fail('请上传图片或填写有效的 HTTPS 图片地址')
  if (d.title !== undefined && (typeof d.title !== 'string' || d.title.length > 100)) return L.fail('标题最多 100 字')
  if (d.link !== undefined && (typeof d.link !== 'string' || d.link.length > 500 || (d.link && !/^\/pages\/[A-Za-z0-9_/-]+(?:\?[^\s]*)?$/.test(d.link)))) return L.fail('跳转链接需为 /pages/ 开头的小程序页面路径')
  if (d.sort !== undefined && (!Number.isSafeInteger(d.sort) || d.sort < 0 || d.sort > 100000)) return L.fail('排序需为 0 至 100000 的整数')
  if (d.enabled !== undefined && typeof d.enabled !== 'boolean') return L.fail('状态值不合法')
  if (d.id !== undefined && (typeof d.id !== 'string' || d.id.length > 128)) return L.fail('轮播图标识不合法')
  const doc = {
    imageUrl: d.imageUrl,
    link: d.link || '',
    title: d.title || '',
    sort: Number(d.sort || 0),
    enabled: d.enabled !== false,
    updatedAt: Date.now()
  }
  if (d.id) {
    const result = await L.db().collection('banners').doc(d.id).update({ data: doc })
    if (!result.stats?.updated) return L.fail('轮播图不存在', 404)
    return L.ok({ id: d.id })
  }
  const add = await L.db().collection('banners').add({ data: Object.assign(doc, { createdAt: Date.now() }) })
  return L.ok({ id: add._id })
}

exports.deleteBanner = async (ctx) => {
  const result = await L.db().collection('banners').doc(ctx.params.id).remove()
  if (!result.stats?.removed) return L.fail('轮播图不存在', 404)
  return L.ok({ id: ctx.params.id })
}

exports.finance = async (ctx) => {
  const db = L.db()
  const { page, pageSize, skip } = L.pager(ctx.data)
  const coll = db.collection('wallet')
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()

  const all = await db.collection('wallet').orderBy('createdAt', 'desc').limit(2000).get()
  const paidOrders = await db.collection('orders').where({ status: 'paid' }).limit(1000).get()
  const rechargeTotal = paidOrders.data.reduce((s, o) => s + Number(o.amount || 0), 0)

  let pointsConsumed = 0
  let balanceConsumed = 0
  const byBusiness = {}
  all.data.filter((r) => r.amount < 0).forEach((r) => {
    const amount = Math.abs(r.amount)
    if (r.type === 2) pointsConsumed += amount
    if (r.type === 4) balanceConsumed += amount
    const key = r.businessType || '其他'
    byBusiness[key] = (byBusiness[key] || 0) + amount
  })

  return L.ok(Object.assign(L.listResult(res.data.map((r) => ({
    id: r._id, openid: r.openid, type: r.type, amount: r.amount,
    businessType: r.businessType, remark: r.remark, createdAt: r.createdAt
  })), total, page, pageSize), {
    rechargeTotal,
    paidOrderCount: paidOrders.data.length,
    pointsConsumed,
    balanceConsumed,
    byBusiness: Object.keys(byBusiness)
      .map((name) => ({ name, amount: byBusiness[name] }))
      .sort((a, b) => b.amount - a.amount)
  }))
}

/* ---------- 客服 / 意见反馈 ---------- */
exports.feedback = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = {}
  if (ctx.data.status !== undefined && ctx.data.status !== '') w.status = Number(ctx.data.status)
  const coll = L.db().collection('feedback').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  return L.ok(L.listResult(res.data.map((f) => ({
    id: f._id, type: f.type, content: f.content, contact: f.contact,
    images: f.images || [], status: f.status, createdAt: f.createdAt
  })), total, page, pageSize))
}

exports.handleFeedback = async (ctx) => {
  const status = Number(ctx.data.status)
  if (![0, 1, 2].includes(status)) return L.fail('状态值不合法')
  await L.db().collection('feedback').doc(ctx.params.id).update({
    data: { status, handleRemark: String(ctx.data.remark || ''), handleTime: Date.now() }
  })
  return L.ok({ id: ctx.params.id, status })
}

/** 近 7 日新增用户 / 岗位 */
async function trend7d() {
  const start = Date.now() - DAY * 6
  const [users, jobs] = await Promise.all([
    L.db().collection('users').where({ createdAt: L.cmd().gte(start) }).limit(2000).get(),
    L.db().collection('jobs').where({ createdAt: L.cmd().gte(start) }).limit(2000).get()
  ])
  const dayKey = (ts) => {
    const d = new Date(ts)
    return (d.getMonth() + 1) + '/' + d.getDate()
  }
  const days = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - DAY * i)
    days.push({ day: (d.getMonth() + 1) + '/' + d.getDate(), users: 0, jobs: 0 })
  }
  const map = {}
  days.forEach((x) => { map[x.day] = x })
  users.data.forEach((u) => { const k = dayKey(u.createdAt); if (map[k]) map[k].users += 1 })
  jobs.data.forEach((j) => { const k = dayKey(j.createdAt); if (map[k]) map[k].jobs += 1 })
  return days
}
