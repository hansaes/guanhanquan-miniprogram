export const rowIdentity = row => String(row.id ?? row._id ?? '')

export function reconcileSelection(selected, rows, paginated = true) {
  const latest = new Map(rows.map(row => [rowIdentity(row), row]))
  const unique = new Map()
  for (const row of selected) {
    const id = rowIdentity(row)
    if (id && (paginated || latest.has(id))) unique.set(id, latest.get(id) || row)
  }
  return [...unique.values()]
}

function csvCell(value) {
  let text = Array.isArray(value) ? value.join('、') : String(value ?? '')
  if (/^[\s\u0000-\u001f\u200b-\u200f]*[=+@-]/.test(text) || /^(?:\d{15,}|0\d+)$/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

export function tableCsv(rows, columns) {
  const values = [columns.map(column => column.label), ...rows.map(row => columns.map(column =>
    typeof column.value === 'function' ? column.value(row) : column.value.split('.').reduce((value, key) => value?.[key], row)
  ))]
  return '\uFEFF' + values.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function downloadCsv(content, filename) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url; link.download = filename
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportFilename(name) {
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).replace(/\D/g, '')
  return `核电海工-${name}-${stamp}.csv`
}

export function exportDate(value) {
  const date = new Date(value)
  return !value || !Number.isFinite(date.getTime()) ? '' : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

export function describeAudit(row) {
  const resource = String(row.path || '').split('/')[2]
  const name = { jobs: '招工信息', users: '用户', verifications: '认证资料', resumes: '简历', blacklist: '黑老板标记', appeals: '申诉', reports: '举报', announcements: '公告', banners: '轮播图', content: '页面内容', categories: '工种', trainings: '培训课程', insurances: '保险产品', settings: '费用与奖励', feedback: '客服反馈' }[resource] || '记录'
  if (row.path?.endsWith('/export')) return '导出' + name
  if (row.path?.endsWith('/mini-admin')) return '设置小程序管理员权限'
  if (row.path?.endsWith('/review')) return '审核' + name
  if (row.path?.endsWith('/handle')) return '处理' + name
  if (row.path?.endsWith('/status')) return '更新' + name + '状态'
  if (row.method === 'DELETE') return (['trainings', 'insurances'].includes(resource) ? '下架' : '删除') + name
  if (row.method === 'PUT' || ['content', 'categories', 'banners', 'announcements', 'settings'].includes(resource)) return '保存' + name
  return '新增' + name
}
