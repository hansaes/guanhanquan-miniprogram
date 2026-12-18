const DAY = 86400000

/** @typedef {{id: string, days: number, dailyCost: number, cost: number, startedAt: number, expiresAt: number, cancelledAt?: number, billedDays?: number, refund?: number}} TopOrder */
/** @param {TopOrder | null | undefined} order */
function settlement(order, now = Date.now()) {
  if (!order) return { billedDays: 0, refund: 0 }
  if (order.cancelledAt) return { billedDays: order.billedDays || 0, refund: order.refund || 0 }
  const billedDays = Math.min(order.days, Math.max(1, Math.ceil((now - order.startedAt) / DAY)))
  return { billedDays, refund: (order.days - billedDays) * order.dailyCost }
}

/** @param {TopOrder | null | undefined} order */
function active(order, now = Date.now()) {
  return !!order && !order.cancelledAt && order.expiresAt > now
}

/** @param {{topOrder?: TopOrder, topExpireAt?: number}} job */
function orderId(job) {
  return job.topOrder?.id || 'legacy-' + Number(job.topExpireAt || 0)
}

/** @param {{topOrder?: TopOrder, topExpireAt?: number, isTop?: boolean}} job */
function quote(job, now = Date.now()) {
  const order = job.topOrder
  if (order) return { ...order, ...settlement(order, now), active: active(order, now) }
  return job.isTop && Number(job.topExpireAt) > now
    ? { id: orderId(job), expiresAt: Number(job.topExpireAt), active: true, refund: 0, legacy: true } : null
}

module.exports = { DAY, settlement, active, orderId, quote }
