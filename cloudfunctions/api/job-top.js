const L = require('./lib')
const { randomUUID } = require('crypto')
const terms = require('./top-terms.cjs')
const { snapshot } = require('./finance-context')

async function inTransaction(work) {
  const tx = await L.db().startTransaction()
  try {
    const result = await work(tx)
    if (result.success) await tx.commit()
    else await tx.rollback()
    return result
  } catch (error) { await tx.rollback(); throw error }
}

async function settle(tx, job, extra = {}) {
  const order = job.topOrder
  const result = terms.settlement(order)
  if (order && !order.cancelledAt) {
    const cancelled = { ...order, ...result, cancelledAt: Date.now() }
    await tx.collection('users').where({ _openid: job.ownerOpenid }).update({ data: { points: L.cmd().inc(result.refund) } })
    await tx.collection('wallet').add({ data: {
      openid: job.ownerOpenid, type: 1, amount: result.refund, businessType: '置顶退还', businessId: job._id,
      remark: `${job.title} · 已计费${result.billedDays}天，退还${result.refund}积分`, createdAt: Date.now(),
      topOrder: cancelled, relatedSnapshot: snapshot('job', job), ...extra
    } })
    await tx.collection('jobs').doc(job._id).update({ data: { topOrder: cancelled } })
  }
  return result
}

// Used by owner edits, pauses and deletion requests, inside the same transaction.
async function updateWithSettlement(ctx, id, patch, { allowMiniAdmin = false } = {}) {
  return inTransaction(async tx => {
    const { data: job } = await tx.collection('jobs').doc(id).get()
    if (job.ownerOpenid !== ctx.openid) {
      const users = await tx.collection('users').where({ _openid: ctx.openid }).limit(1).get()
      if (!allowMiniAdmin || !require('./mini-admin').isMiniAdmin(users.data[0])) return L.fail('无权操作', 403)
    }
    if (ctx.data.expectedVersion !== undefined && ctx.data.expectedVersion !== Number(job.version || 0)) return L.fail('帖子已变化，请刷新后重新编辑', 409)
    const settled = await settle(tx, job)
    await tx.collection('jobs').doc(id).update({ data: { ...patch, isTop: false, topExpireAt: 0, requestTop: false } })
    return L.ok({ id, status: patch.status, refund: job.topOrder?.cancelledAt ? 0 : settled.refund })
  })
}

async function command(ctx, cancel = false) {
  const input = ctx.data || {}, id = ctx.params.id
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(input.idempotencyKey || '')) return L.fail('请更新客户端后重试')
  const fingerprint = JSON.stringify(cancel ? [id, input.orderId] : [id, input.days, input.dailyCost])
  return inTransaction(async tx => {
    const businessType = cancel ? '置顶退还' : '置顶'
    const receipts = await tx.collection('wallet').where({ openid: ctx.openid, businessType, commandKey: input.idempotencyKey }).limit(1).get()
    if (receipts.data[0]) return receipts.data[0].fingerprint === fingerprint ? L.ok(receipts.data[0].commandResult) : L.fail('重复请求的参数不一致', 409)
    const found = await tx.collection('jobs').doc(id).get().catch(() => null)
    if (!found?.data) return L.fail('招工信息不存在', 404)
    const job = found.data, now = Date.now()
    if (job.ownerOpenid !== ctx.openid) return L.fail('无权操作', 403)
    const users = await tx.collection('users').where({ _openid: ctx.openid }).limit(1).get()
    const user = users.data[0]
    if (!user || Number(user.status || 0) !== 0) return L.fail('账号不可用', 403)
    if (cancel) {
      if (input.orderId !== terms.orderId(job)) return L.fail('置顶记录已变化，请刷新后重试', 409)
      const result = { id, ...terms.settlement(job.topOrder) }
      await settle(tx, job, { commandKey: input.idempotencyKey, fingerprint, commandResult: result })
      await tx.collection('jobs').doc(id).update({ data: { isTop: false, topExpireAt: 0, updatedAt: now } })
      return L.ok(result)
    }
    if (job.status !== 1 || job.expireAt <= now) return L.fail('岗位审核通过且未过期才能置顶', 409)
    if (terms.active(job.topOrder, now) || (job.isTop && job.topExpireAt > now)) return L.fail('帖子已置顶，请先取消或到期后再申请', 409)
    const dailyCost = Number(await L.getConfig('topCost', 30)), maxDays = Number(await L.getConfig('topDays', 7))
    if (!Number.isSafeInteger(dailyCost) || dailyCost < 0 || dailyCost > 100000 || !Number.isInteger(maxDays) || maxDays < 1 || maxDays > 365) return L.fail('费用配置不合法', 409)
    if (!Number.isInteger(input.days) || input.days < 1 || input.days > maxDays) return L.fail('请选择有效的置顶天数')
    if (input.dailyCost !== dailyCost) return L.fail('置顶单价已变化，请刷新后重新确认', 409)
    const expiresAt = now + input.days * terms.DAY, cost = input.days * dailyCost
    if (expiresAt > job.expireAt) return L.fail('置顶不能超过帖子有效期，请减少天数或编辑后重新审核', 409)
    const updated = await tx.collection('users').where({ _id: user._id, points: L.cmd().gte(cost) }).update({ data: { points: L.cmd().inc(-cost) } })
    if (updated.stats?.updated !== 1) return L.fail('积分不足', 402)
    const order = { id: randomUUID(), days: input.days, dailyCost, cost, startedAt: now, expiresAt }
    const result = { id, cost, topExpireAt: expiresAt, topOrder: order }
    await tx.collection('jobs').doc(id).update({ data: { isTop: true, topExpireAt: expiresAt, topOrder: order, updatedAt: now } })
    await tx.collection('wallet').add({ data: { openid: ctx.openid, type: 2, amount: -cost, businessType, businessId: id,
      remark: `${job.title} · ${order.days}天 × ${dailyCost}积分/天`, topOrder: order, relatedSnapshot: snapshot('job', job),
      commandKey: input.idempotencyKey, fingerprint, commandResult: result, createdAt: now } })
    return L.ok(result)
  })
}

module.exports = { command, updateWithSettlement }
