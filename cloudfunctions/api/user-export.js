const L = require('./lib')
const profile = require('./user-profile')

const MAX_USERS = 10000

function userFilter(data) {
  const where = {}
  if (data.status !== undefined && data.status !== '') where.status = Number(data.status)
  if (['worker', 'employer'].includes(data.userType)) where.userType = data.userType
  return data.keyword ? L.withKeyword(where, ['nickname', 'phone', 'wechat'], data.keyword) : where
}

function csvCell(value) {
  let text = String(value ?? '')
  // Spreadsheet applications must treat user-entered text as data, not formulas.
  if (/^[\s\u0000-\u001f\u200b-\u200f]*[=+@-]/.test(text) || /^(?:\d{15,}|0\d+)$/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

function dateText(value) {
  const date = new Date(Number(value))
  return !value || !Number.isFinite(date.getTime()) ? '' : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

function usersCsv(users, categories) {
  const rows = [['用户ID', '昵称', '手机号', '工种', '出生年月', '年龄', '微信号', '积分', '状态', '地区', '个人介绍', '企业名称', '拉黑原因', '注册时间', '最近登录时间']]
  for (const user of users) {
    const fields = profile.fields(user)
    rows.push([user._id, user.nickname || '', user.phone || '', profile.names(user, categories).join('、'), fields.birthMonth, fields.age ?? '', fields.wechat,
      user.points || 0, user.status === 1 ? '已拉黑' : '正常', user.city || '', user.intro || '',
      user.enterprise?.companyName || '', user.banReason || '', dateText(user.createdAt), dateText(user.lastLoginAt)])
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

async function exportUsers(ctx) {
  const data = ctx.data || {}
  if ((data.keyword !== undefined && (typeof data.keyword !== 'string' || data.keyword.length > 100)) ||
    (data.status !== undefined && data.status !== '' && !['0', '1'].includes(String(data.status)))) return L.fail('筛选条件无效')
  const selected = Object.prototype.hasOwnProperty.call(data, 'ids')
  if (selected && (!Array.isArray(data.ids) || !data.ids.length || data.ids.length > MAX_USERS ||
    data.ids.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)))) return L.fail('请选择1–10000位有效用户')
  const ids = selected ? [...new Set(data.ids)] : null
  const coll = L.db().collection('users').where(selected ? { _id: L.cmd().in(ids) } : userFilter(data)).orderBy('createdAt', 'desc').orderBy('_id', 'asc')
  // PostgreSQL exports use one bounded query; cloud database reads are limited to 100 rows each.
  const users = []
  const batchSize = ctx.isHttp ? MAX_USERS + 1 : 100
  for (let offset = 0; ; offset += batchSize) {
    const batch = (await coll.skip(offset).limit(batchSize).get()).data
    users.push(...batch)
    if (users.length > MAX_USERS) return L.fail('用户超过10000人，请缩小筛选范围后导出')
    if (batch.length < batchSize) break
  }
  if (selected && users.length !== ids.length) return L.fail('部分所选用户已不存在，请刷新列表后重新选择', 409)
  const categories = await require('./handlers/categories').loadCategories()
  const stamp = dateText(Date.now()).replace(/\D/g, '')
  return L.ok({ filename: '核电海工-用户-' + stamp + '.csv', count: users.length, content: usersCsv(users, categories) })
}

module.exports = { userFilter, exportUsers, usersCsv }
