const { loadCategories } = require('./handlers/categories')
const { ageFromBirthMonth } = require('./birth-month.cjs')

const hasPhone = user => typeof user.phone === 'string' && /^\d{6,20}$/.test(user.phone)

function fields(user = {}, now = Date.now()) {
  const jobTypes = Array.isArray(user.jobTypes) ? user.jobTypes.filter(value => typeof value === 'string') : []
  const calculatedAge = ageFromBirthMonth(user.birthMonth, now)
  const birthMonth = calculatedAge === null ? '' : user.birthMonth
  // Legacy age-only accounts remain usable until the owner supplies a birth month.
  const age = birthMonth ? calculatedAge : Number.isInteger(user.age) && user.age >= 16 && user.age <= 100 ? user.age : null
  return { jobTypes, birthMonth, age, isMiniAdmin: require('./mini-admin').isMiniAdmin(user), wechat: typeof user.wechat === 'string' ? user.wechat : '', needsProfile: !jobTypes.length || age === null || !hasPhone(user) }
}

async function validate(data, previous = {}, required = false) {
  const patch = {}
  if (required || data.jobTypes !== undefined) {
    if (!Array.isArray(data.jobTypes) || !data.jobTypes.length || data.jobTypes.length > 5 || data.jobTypes.some(value => typeof value !== 'string' || !value || value.length > 100) || new Set(data.jobTypes).size !== data.jobTypes.length) return { error: '请选择1–5个工种' }
    const categories = await loadCategories()
    const original = fields(previous).jobTypes
    if (data.jobTypes.some(id => !categories.some(row => row.id === id && row.enabled !== false) && !original.includes(id))) return { error: '工种选项已更新，请重新选择' }
    patch.jobTypes = [...data.jobTypes]
  }
  if (required || data.birthMonth !== undefined || data.age !== undefined) {
    const age = ageFromBirthMonth(data.birthMonth)
    if (age === null) return { error: '请选择有效的出生年月' }
    if (age < 16 || age > 100) return { error: '出生年月对应年龄需为16–100周岁' }
    patch.birthMonth = data.birthMonth
    patch.age = age
  }
  if (data.wechat !== undefined) {
    if (typeof data.wechat !== 'string' || (data.wechat.trim() && !/^[a-zA-Z0-9_-]{1,64}$/.test(data.wechat.trim()))) return { error: '微信号仅支持字母、数字、下划线或横线，最多64位' }
    patch.wechat = data.wechat.trim()
  }
  // 手机号只能来自服务端换号后保存的账号资料，不能接受注册请求自报的号码。
  if (required && !hasPhone(previous)) return { error: '请先授权手机号' }
  return { patch }
}

function names(user, categories) {
  return fields(user).jobTypes.map(id => categories.find(row => row.id === id || row.key === id)?.name || id)
}

module.exports = { fields, validate, names }
