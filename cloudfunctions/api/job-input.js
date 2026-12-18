function ageRange(data = {}) {
  const structured = data.minAge != null || data.maxAge != null
  if (structured) {
    const minAge = data.minAge === '' || data.minAge == null ? 0 : Number(data.minAge)
    const maxAge = data.maxAge === '' || data.maxAge == null ? 100 : Number(data.maxAge)
    if (!Number.isInteger(minAge) || !Number.isInteger(maxAge) || minAge < 0 || maxAge > 100 || maxAge < 1 || minAge > maxAge) {
      return { error: '请填写有效年龄范围，最低年龄不能大于最高年龄' }
    }
    return { minAge, maxAge, ageLimit: !minAge && maxAge === 100 ? '不限' : !minAge ? `${maxAge}岁及以下` : maxAge === 100 ? `${minAge}岁及以上` : `${minAge}–${maxAge}岁` }
  }
  const text = String(data.ageLimit || '').trim()
  if (!text || /^(不限|年龄不限|无)$/.test(text)) return { minAge: 0, maxAge: 100, ageLimit: '不限' }
  const range = text.match(/^(\d+)\s*(?:岁)?\s*[-–—~至到]\s*(\d+)\s*(?:岁)?$/)
  if (range) return ageRange({ minAge: range[1], maxAge: range[2] })
  const upper = text.match(/^(?:不超|不超过)?\s*(\d+)\s*(?:周岁|虚岁|岁)?\s*(?:及以下|以下|以内)?$/)
  if (upper) return ageRange({ maxAge: upper[1] })
  const lower = text.match(/^(\d+)\s*(?:岁)?\s*(?:及以上|以上)$/)
  if (lower) return ageRange({ minAge: lower[1] })
  return { minAge: null, maxAge: null, ageLimit: text }
}

function jobContent(data, previous = {}) {
  const intro = data.intro === undefined ? previous.intro : data.intro
  if (typeof intro !== 'string' || !intro.trim() || intro.trim().length > 2000) return { error: '请填写1–2000字的招工介绍' }
  const age = ageRange({ ...previous, ...data })
  if (age.error) return age
  return { intro: intro.trim(), ...age }
}

// 与页面使用同一份后台字典；缺省的待遇不能当作发布者的承诺。
function jobConditions(data, previous = {}, dictionaries = require('./content').defaults.dictionaries) {
  const d = { ...previous, ...data }
  const out = {}
  const numeric = value => ['number', 'string'].includes(typeof value) && String(value).trim() !== '' && Number.isFinite(Number(value))
  const allowed = (item, field) => item.enabled !== false || (previous[field] != null && String(previous[field]) === String(item.value))
  for (const [field, key, message, fallback] of [
    ['payType', 'payTypes', '请选择发薪方式', 1],
    ['accommodation', 'accommodation', '请选择食宿安排'],
    ['travelReimburse', 'travel', '请选择路费报销方式'],
    ['medicalExamCost', 'medicalExamCosts', '请选择体检费承担方式'],
    ['experienceReq', 'jobExperience', '请选择有效的工龄要求', 'any'],
    ['criminalRecordReq', 'criminalRecordRequirements', '请选择有效的无犯罪证明要求', 'not_required']
  ]) {
    const value = d[field] == null || d[field] === '' ? fallback : d[field]
    const option = (dictionaries[key] || []).find(item => allowed(item, field) && ['number', 'string'].includes(typeof value) && String(item.value) === String(value))
    if (!option) return { error: message }
    out[field] = option.value
  }
  for (const [field, label, max, required] of [
    ['workArea', '工作地区', 100, true], ['workAddress', '详细地址', 100, true],
    ['contactName', '联系人', 20, true], ['workLanguage', '工作语言', 60, false]
  ]) {
    const value = d[field] == null ? '' : d[field]
    if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) return { error: `请填写${required ? '1–' : '不超过'}${max}字的${label}` }
    out[field] = value.trim()
  }
  if (!/^1\d{10}$/.test(d.contactPhone || '')) return { error: '请填写正确的手机号' }
  const salaryUnit = d.salaryUnit == null ? 1 : d.salaryUnit
  if (!numeric(salaryUnit) || !dictionaries.salaryUnits.some(item => allowed(item, 'salaryUnit') && item.value === Number(salaryUnit))) return { error: '请选择薪资单位' }
  out.salaryUnit = Number(salaryUnit)
  if (out.salaryUnit !== 4 && (!numeric(d.salary) || Number(d.salary) <= 0 || Number(d.salary) > 99999999 || Math.abs(Number(d.salary) * 100 - Math.round(Number(d.salary) * 100)) > 0.00001)) return { error: '请填写有效薪资，最多两位小数' }
  out.salary = out.salaryUnit === 4 ? 0 : Number(d.salary)
  const unit = dictionaries.durationUnits.find(item => allowed(item, 'durationUnit') && item.value === d.durationUnit)
  if (!unit) {
    // 老帖的自由文本工期可原样保留；一旦选择新工期则使用结构化字段。
    if (!d.durationUnit && !previous.durationUnit && typeof previous.duration === 'string' && previous.duration.trim() && d.duration === previous.duration) {
      out.duration = previous.duration
      out.durationUnit = ''
      out.durationValue = null
    } else return { error: '请选择工期' }
  } else {
    out.durationUnit = unit.value
    if (['day', 'month'].includes(unit.value)) {
      if (!numeric(d.durationValue) || !Number.isInteger(Number(d.durationValue)) || Number(d.durationValue) < 1 || Number(d.durationValue) > 9999) return { error: '请填写1–9999之间的整数工期' }
      out.durationValue = Number(d.durationValue)
      out.duration = `${out.durationValue}${unit.label}`
    } else {
      out.durationValue = null
      out.duration = unit.label
    }
  }
  return out
}

module.exports = { ageRange, jobContent, jobConditions }
