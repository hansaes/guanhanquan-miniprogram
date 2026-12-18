'use strict'
const { transaction } = require('../../application/transaction.cjs')
const { requireAdmin } = require('../../application/actors.cjs')

/** @param {{pool: import('pg').Pool}} dependencies */
function createFinanceService({ pool }) {
  return {
    /** @param {import('../../application/types').Actor} actor @param {{page?: string, pageSize?: string, asset?: 'points'}} input @returns {Promise<import('../../../contracts/architecture-v1').FinanceResult>} */
    async report(actor, input) {
      return transaction(pool, async client => {
        await requireAdmin(client, actor)
        const page = Number(input.page || 1)
        const pageSize = Number(input.pageSize || 20)
        const filter = input.asset === 'points' ? ' WHERE type IN (1,2)' : ''
        const snapshot = await client.query('SELECT transaction_timestamp() AS at')
        const totals = (await client.query(`SELECT count(*) AS total,
          COALESCE(sum(-amount) FILTER (WHERE type = 2 AND amount < 0), 0) AS points,
          COALESCE(sum(-amount) FILTER (WHERE type = 4 AND amount < 0), 0) AS balance FROM wallet${filter}`)).rows[0]
        const orders = (await client.query("SELECT count(*) AS total, COALESCE(sum(amount), 0) AS amount FROM orders WHERE status = 'paid'")).rows[0]
        const business = await client.query(`SELECT business_type, type, sum(-amount) AS amount FROM wallet
          WHERE amount < 0 AND type IN (2, 4) ${input.asset === 'points' ? 'AND type = 2' : ''} GROUP BY business_type, type ORDER BY amount DESC, business_type, type`)
        const rows = await client.query(`SELECT id, openid, type, amount, business_type, business_id, remark, created_at,
          (SELECT nickname FROM users WHERE users.openid = wallet.openid) AS nickname FROM wallet${filter}
          ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2`, [pageSize, (page - 1) * pageSize])
        const total = Number(totals.total)
        return {
          records: rows.rows.map(row => ({ id: row.id, openid: row.openid, type: Number(row.type), amount: Number(row.amount),
            businessType: row.business_type, businessId: row.business_id || '', nickname: row.nickname || '未设置昵称', remark: row.remark || '', createdAt: row.created_at.getTime() })),
          page, pageSize, total, totalPage: Math.max(1, Math.ceil(total / pageSize)),
          rechargeTotal: Number(orders.amount), paidOrderCount: Number(orders.total),
          pointsConsumed: Number(totals.points), balanceConsumed: Number(totals.balance),
          byBusiness: business.rows.map(row => ({ name: row.business_type || '其他', amount: Number(row.amount),
            asset: Number(row.type) === 2 ? 'points' : 'balance', unit: Number(row.type) === 2 ? '积分' : '元' })),
          asOf: snapshot.rows[0].at.getTime()
        }
      }, { readOnly: true })
    }
  }
}

module.exports = { createFinanceService }
