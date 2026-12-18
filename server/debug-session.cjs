'use strict'

const { createHash, randomBytes } = require('node:crypto')
const L = require('../cloudfunctions/api/lib')
const { publicUser } = require('../cloudfunctions/api/handlers/auth')
const { equalSecret, userToken } = require('./security.cjs')

function registerDebugSession(app, { config, db }) {
  app.post('/api/auth/debug-login', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!config.debugMode || !config.debugSessionKey) return reply.code(404).send(L.fail('接口不存在', 404))
    if (!equalSecret(req.headers['x-debug-session-key'], config.debugSessionKey)) {
      return reply.code(401).send(L.fail('调试密钥无效', 401))
    }
    const clientId = req.body?.clientId
    if (typeof clientId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(clientId)) {
      return reply.code(400).send(L.fail('调试设备标识无效', 400))
    }
    const openid = 'debug_' + createHash('sha256').update(clientId).digest('hex').slice(0, 40)
    const result = await db.runInTransaction(async () => {
      const user = await L.ensureUser(openid)
      if (user.status === 1) return L.fail('测试账号已停用，请创建新的测试账号', 403)
      const now = Date.now()
      if (!user.debugInitialized) {
        const patch = { nickname: '测试工友' + user._id.slice(-4), phone: '19900000000', points: 1000, debugInitialized: true }
        await db.collection('users').doc(user._id).update({ data: patch })
        Object.assign(user, patch)
        for (const type of [1]) await db.collection('wallet').add({ data: {
          openid, type, amount: 1000, businessType: '测试额度', businessId: user._id,
          remark: '独立测试环境初始额度', createdAt: now
        } })
      }
      await db.collection('users').doc(user._id).update({ data: { lastLoginAt: now } })
      return L.ok({ user: publicUser(user), token: userToken(openid, config), debug: true })
    })
    if (!result.success) reply.code(result.code)
    return result
  })
}

async function debugRecharge(db, config, openid, amount) {
  if (!config.debugMode) return L.fail('接口不存在', 404)
  amount = Number(amount)
  if (!Number.isFinite(amount) || amount < 1 || amount > 5000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    return L.fail('充值金额需为 1 至 5000 元，最多两位小数')
  }
  return db.runInTransaction(async () => {
    const user = (await db.collection('users').where({ _openid: openid }).limit(1).get()).data[0]
    if (!user || user.status === 1) return L.fail('请先登录', 401)
    const outTradeNo = 'TEST' + randomBytes(14).toString('hex')
    const now = Date.now()
    await db.collection('orders').add({ data: {
      outTradeNo, openid, amount, fen: Math.round(amount * 100), status: 'paid', type: 'recharge',
      transactionId: outTradeNo, createdAt: now, paidAt: now, raw: { environment: 'debug' }
    } })
    await db.collection('users').doc(user._id).update({ data: { balance: L.cmd().inc(amount) } })
    await db.collection('wallet').add({ data: {
      openid, type: 3, amount, businessType: '测试充值', businessId: outTradeNo,
      remark: '测试金额，不产生真实支付', createdAt: now
    } })
    return L.ok({ outTradeNo, amount, debugPayment: true })
  })
}

async function seedDebugData(db, config) {
  if (!config.debugMode) return
  await db.runInTransaction(async () => {
    if (await L.getConfig('debugFixturesVersion', 0)) return L.ok()
    const now = Date.now()
    const employer = await L.ensureUser('debug_fixture_employer')
    await db.collection('users').doc(employer._id).update({ data: { nickname: '测试招工方', userType: 'employer', phone: '19900000001' } })
    for (const [title, categoryId, salary] of [['测试岗位·管工', 'guandao', 550], ['测试岗位·焊工', 'hanjie', 600], ['测试岗位·普工', 'pugong', 260]]) {
      await db.collection('jobs').add({ data: {
        title, categoryId, salary, salaryUnit: 1, intro: '测试项目招工，工作内容与待遇以岗位说明为准。', minAge: 0, maxAge: 100, workArea: '福建省厦门市集美区', workAddress: '测试项目地址',
        ownerOpenid: employer._openid, employerName: '测试招工方', contactName: '测试联系人',
        contactPhoneEnc: L.encryptText('19900000001'), status: 1, version: 1,
        payType: 1, accommodation: 1, travelReimburse: 1,
        createdAt: now, updatedAt: now, priorityAt: now, expireAt: now + 365 * 86400000
      } })
    }
    await db.collection('resumes').add({ data: {
      _openid: employer._openid, name: '测试师傅', jobTypes: ['焊工', '管工'], status: 0, reviewStatus: 1,
      workExperience: '5年', techDescription: '测试简历，用于验证详情与联系功能', expectArea: '厦门',
      contactPhoneEnc: L.encryptText('19900000001'), certificateImages: [], createdAt: now, updatedAt: now
    } })
    await db.collection('announcements').add({ data: { title: '全功能测试环境', content: '可测试发布、审核、报名、上传和账户等流程。金额仅用于测试。', pinned: true, enabled: true, createdAt: now } })
    await L.setConfig('debugFixturesVersion', 1)
    return L.ok()
  })
}

module.exports = { registerDebugSession, debugRecharge, seedDebugData }
