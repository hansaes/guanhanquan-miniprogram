import { labelFor } from './content'
import { salaryText } from './job'

export function editablePost(job) {
  if (job.contentFormat === 'post') return job.intro || ''
  const details = [
    ['薪资', salaryText(job)], ['工期', job.duration], ['工作地点', [job.workArea, job.workAddress].filter(Boolean).join(' ')],
    ['工龄', labelFor('jobExperience', job.experienceReq)], ['年龄', job.ageLimit],
    ['证书', labelFor('certificates', job.certificateReq, job.certificateReq)], ['技术要求', job.techReq],
    ['其他要求', job.otherReq], ['工作语言', job.workLanguage],
    ['无犯罪证明', labelFor('criminalRecordRequirements', job.criminalRecordReq)],
    ['发薪', labelFor('payTypes', job.payType)], ['食宿', labelFor('accommodation', job.accommodation)],
    ['路费', labelFor('travel', job.travelReimburse)], ['体检费', labelFor('medicalExamCosts', job.medicalExamCost)], ['其他福利', job.otherBenefits]
  ].filter(([, value]) => value).map(([label, value]) => label + '：' + value)
  return [job.title, job.intro, ...details].filter(Boolean).join('\n')
}
