// 积分凭证只保存业务内容，不复制手机号、令牌或加密联系方式。
const { cleanContactText } = require('./contact-text.cjs')
const fields = {
  job: ['title', 'intro', 'categoryId', 'salary', 'salaryUnit', 'workArea', 'workAddress', 'duration', 'ageLimit', 'certificateReq', 'techReq', 'otherReq', 'payType', 'accommodation', 'travelReimburse', 'medicalExamCost', 'experienceReq', 'criminalRecordReq', 'workLanguage', 'otherBenefits', 'contactName', 'employerName', 'status'],
  resume: ['name', 'jobTypes', 'certificateInfo', 'workExperience', 'techDescription', 'expectArea', 'expectSalary', 'availableTime', 'status', 'reviewStatus', 'gender', 'age', 'experience', 'certificates', 'expectedSalary', 'workArea', 'city', 'intro', 'availability'],
  application: ['jobId', 'jobTitle', 'workerName', 'coverLetter', 'status']
}
/** @param {'job'|'resume'|'application'} kind @param {Record<string, any>} source */
function snapshot(kind, source) {
  const row = { ...source.attrs, ...source }
  const data = Object.fromEntries((fields[kind] || []).flatMap(key => {
    if (kind === 'job' && row.contentFormat === 'post' && ['salary', 'salaryUnit'].includes(key)) return []
    const value = row[key] ?? row[key.replace(/[A-Z]/g, c => '_' + c.toLowerCase())]
    return value === undefined || value === null ? [] : [[key, kind === 'job' && typeof value === 'string' ? cleanContactText(value) : value]]
  }))
  return { kind, id: row._id || row.id, title: data.title || data.name || data.jobTitle || data.workerName || '', capturedAt: Date.now(), data }
}
module.exports = { snapshot }
