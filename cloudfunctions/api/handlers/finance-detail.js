const L = require('../lib')
const { snapshot } = require('../finance-context')
const { load } = require('./content')
const { loadCategories } = require('./categories')

const labels = { title: '岗位名称', intro: '介绍', categoryId: '工种', salary: '薪资', salaryUnit: '薪资单位', workArea: '工作地区', workAddress: '详细地址', duration: '工期', ageLimit: '年龄要求', certificateReq: '证书要求', techReq: '技术要求', otherReq: '其他要求', payType: '发薪方式', accommodation: '食宿安排', travelReimburse: '路费', medicalExamCost: '体检费', experienceReq: '工龄要求', criminalRecordReq: '无犯罪证明', workLanguage: '工作语言', otherBenefits: '其他待遇', contactName: '联系人', employerName: '发布方', name: '姓名', gender: '性别', age: '年龄', jobTypes: '工种', experience: '工作年限', certificates: '证书', expectedSalary: '期望薪资', city: '所在城市', availability: '到岗时间', jobId: '关联岗位编号', jobTitle: '岗位名称', workerName: '报名人', coverLetter: '报名说明', status: '状态' }
const dictionaries = { salaryUnit: 'salaryUnits', certificateReq: 'certificates', payType: 'payTypes', accommodation: 'accommodation', travelReimburse: 'travel', medicalExamCost: 'medicalExamCosts', experienceReq: 'jobExperience', criminalRecordReq: 'criminalRecordRequirements', experience: 'experience', availability: 'availability' }
Object.assign(labels, { certificateInfo: '证书', workExperience: '工作年限', techDescription: '技术说明', expectArea: '意向地区', expectSalary: '期望薪资', availableTime: '到岗时间', reviewStatus: '审核状态' })
Object.assign(dictionaries, { certificateInfo: 'certificates', workExperience: 'experience', availableTime: 'availability', certificates: 'certificates' })
function display(snap, content, categories) {
  if (!snap) return null
  if (snap.kind === 'job') {
    const { cleanContactText } = require('../contact-text.cjs')
    snap = { ...snap, title: cleanContactText(snap.title), data: Object.fromEntries(Object.entries(snap.data).map(([key, value]) => [key, typeof value === 'string' ? cleanContactText(value) : value])) }
  }
  const status = snap.kind === 'job' ? { 0: '待审核', 1: '已通过', 2: '已下架', 3: '已过期', 4: '已驳回', 5: '已删除', 6: '举报待审', 7: '删除待审' }
    : snap.kind === 'application' ? { pending: '待处理', accepted: '已录用', rejected: '未录用', cancelled: '已取消' } : { 0: '在找工作', 1: '暂不找工作' }
  const valueLabel = (key, value) => {
    if (key === 'categoryId' || key === 'jobTypes') return categories.find(row => [row.id, row.key, row.name].includes(String(value)))?.name || String(value)
    if (key === 'status') return status[value] || String(value)
    if (key === 'reviewStatus') return { 0: '待审核', 1: '已通过', 2: '已驳回' }[value] || String(value)
    return dictionaries[key] ? content.dictionaries[dictionaries[key]]?.find(row => String(row.value) === String(value))?.label || String(value) : String(value)
  }
  return { ...snap, fields: Object.entries(snap.data).filter(([, value]) => value !== '').map(([key, value]) => ({
    label: labels[key] || key,
    value: Array.isArray(value) ? value.map(item => valueLabel(key, item)).join('、') : valueLabel(key, value)
  })) }
}
exports.detail = async ctx => {
  const found = await L.db().collection('wallet').where({ _id: ctx.params.id }).limit(1).get()
  const record = found.data[0]
  if (!record) return L.fail('积分流水不存在', 404)
  const users = await L.db().collection('users').where({ _openid: record.openid }).limit(1).get()
  const user = users.data[0]
  const kind = ['查看联系方式', '置顶', '置顶退还', '刷新'].includes(record.businessType) ? 'job'
    : record.businessType === '查看简历联系方式' ? 'resume'
      : record.businessType === '查看报名联系方式' ? 'application' : ''
  let current = null
  if (kind && record.businessId) {
    const result = await L.db().collection({ job: 'jobs', resume: 'resumes', application: 'applications' }[kind]).where({ _id: record.businessId }).limit(1).get()
    if (result.data[0]) current = snapshot(kind, result.data[0])
  } else if (record.businessType === '任务' && record.businessId === 'profile') {
    const resumes = await L.db().collection('resumes').where({ _openid: record.openid }).limit(1).get()
    if (resumes.data[0]) current = snapshot('resume', resumes.data[0])
  }
  const [content, categories] = await Promise.all([load(), loadCategories()])
  const descriptions = { '签到': '每日签到奖励', '测试额度': '独立测试环境的初始积分', '任务': '完成资料或简历任务获得积分', '查看联系方式': '解锁招工帖的联系电话', '查看简历联系方式': '解锁简历联系方式', '查看报名联系方式': '解锁报名人的联系方式', '置顶': '为招工帖购买置顶', '刷新': '刷新招工帖的展示时间', '置顶退还': '置顶结束，退还未开始天数的积分' }
  return L.ok({
    id: record._id, type: record.type, amount: record.amount, businessType: record.businessType,
    businessId: record.businessId || '', remark: record.remark || '', createdAt: record.createdAt,
    description: descriptions[record.businessType] || record.remark || record.businessType,
    user: user ? { id: user._id, nickname: user.nickname || '未设置昵称', phone: user.phone || '', status: user.status || 0 } : null,
    relatedKind: kind, relatedMissing: !!kind && !current,
    current: display(current, content, categories), snapshot: display(record.relatedSnapshot, content, categories)
  })
}
