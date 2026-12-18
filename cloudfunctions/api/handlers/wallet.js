const L = require('../lib')

function todayKey(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000)
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return d.getUTCFullYear() + '-' + m + '-' + day
}

async function signInDays(openid) {
  return (await L.db().collection('wallet')
    .where({ openid, type: 1, businessType: '签到' }).count()).total
}

exports.info = async (ctx) => {
  const points = ctx.user.points || 0
  const start = new Date(todayKey() + 'T00:00:00+08:00').getTime()
  const signed = (await L.db().collection('wallet')
    .where({ openid: ctx.openid, type: 1, businessType: '签到', createdAt: L.cmd().gte(start) })
    .count()).total > 0
  const contactCost = Math.max(1, Number(await L.getConfig('contactCost', 5)) || 5)
  const topCost = Number(await L.getConfig('topCost', 30))
  const refreshCost = Number(await L.getConfig('refreshCost', 5))
  const profileTaskPoints = Number(await L.getConfig('profileTaskPoints', 5))
  return L.ok({ points, signedToday: signed, signInDays: await signInDays(ctx.openid), contactCost, topCost, refreshCost,
    signInPoints: Number(await L.getConfig('signInPoints', 10)),
    profileTaskPoints, profileTaskRewarded: !!ctx.user.profileTaskRewarded,
    topDays: Number(await L.getConfig('topDays', 7)) })
}

exports.records = async (ctx) => {
  const { page, pageSize, skip } = L.pager(ctx.data)
  const w = { openid: ctx.openid, type: L.cmd().in([1, 2]) }
  if (ctx.data.type) {
    if (![1, 2].includes(Number(ctx.data.type))) return L.fail('仅支持积分收支类型')
    w.type = Number(ctx.data.type)
  }
  const coll = L.db().collection('wallet').where(w)
  const total = (await coll.count()).total
  const res = await coll.orderBy('createdAt', 'desc').skip(skip).limit(pageSize).get()
  return L.ok(L.listResult(res.data.map((r) => ({
    id: r._id, type: r.type, amount: r.amount,
    businessType: r.businessType, remark: r.remark, createdAt: r.createdAt
  })), total, page, pageSize))
}

exports.signIn = async (ctx) => {
  const today = todayKey()
  const points = Number(await L.getConfig('signInPoints', 10))
  // 以 users.lastSignDate 做原子占位：并发只有一个请求能把日期从旧值改成今天
  const upd = await L.db().collection('users')
    .where({ _id: ctx.user._id, lastSignDate: L.cmd().neq(today) })
    .update({ data: { lastSignDate: today, points: L.cmd().inc(points) } })
  if (!upd.stats || upd.stats.updated !== 1) {
    return L.fail('今天已经签到过了', 409)
  }

  await L.db().collection('wallet').add({
    data: {
      openid: ctx.openid, type: 1, amount: points,
      businessType: '签到', businessId: '', remark: '每日签到', createdAt: Date.now()
    }
  })
  const fresh = await L.db().collection('users').doc(ctx.user._id).get().catch(() => null)
  return L.ok({ points, totalPoints: fresh && fresh.data ? fresh.data.points : (ctx.user.points || 0) + points,
    signInDays: await signInDays(ctx.openid) })
}

// Keep a clear response for older clients. Existing payment callbacks remain auditable.
exports.recharge = async () => L.fail('余额充值已停用，请通过签到或完善资料获取积分', 410)
