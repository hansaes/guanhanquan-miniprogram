import { content, labelFor } from './content'
import { salaryText } from './job'
import { cleanContactText } from './contact-text'

const SHARE_IMAGE = '/static/img/brand-logo.png'

export function isTimelinePreview() {
  // #ifdef MP-WEIXIN
  try {
    return Number(uni.getLaunchOptionsSync().scene) === 1154
  } catch (e) {}
  // #endif
  return false
}

export function setPageShareEnabled(enabled = true) {
  // #ifdef MP-WEIXIN
  if (isTimelinePreview()) return
  const method = enabled ? 'showShareMenu' : 'hideShareMenu'
  if (typeof uni[method] === 'function') {
    uni[method]({ menus: ['shareAppMessage', 'shareTimeline'], fail() {} })
  }
  // #endif
}

export function homeShare(timeline = false) {
  return {
    title: content.brandName || '核电海工',
    imageUrl: SHARE_IMAGE,
    ...(timeline ? { query: '' } : { path: '/pages/index/index' })
  }
}

export function canShareJob(job) {
  return !!job?.id && Number(job.status) === 1
}

function shareText(value) {
  return cleanContactText(value).replace(/\s+/g, ' ').trim()
}

export function jobShareCard(job) {
  if (!canShareJob(job)) return null
  const durationLabel = labelFor('durationUnits', job.durationUnit)
  const duration = job.duration || (['day', 'month'].includes(job.durationUnit)
    ? (job.durationValue && durationLabel ? job.durationValue + durationLabel : '') : durationLabel)
  return {
    contentFormat: job.contentFormat,
    brand: content.brandName || '核电海工',
    title: shareText(job.title || job.categoryName),
    salary: salaryText(job),
    area: shareText(job.workArea),
    tags: [labelFor('accommodation', job.accommodation), labelFor('travel', job.travelReimburse), labelFor('payTypes', job.payType)].filter(Boolean),
    requirements: [duration && '工期 ' + duration, job.ageLimit && job.ageLimit !== '不限' && '年龄 ' + job.ageLimit, job.experienceReq && labelFor('jobExperience', job.experienceReq) && '工龄 ' + labelFor('jobExperience', job.experienceReq)].filter(Boolean).map(shareText).join(' · '),
    intro: shareText(job.shareIntro ?? job.intro)
  }
}

export function jobShare(job, timeline = false, imageUrl = '') {
  if (!canShareJob(job)) return homeShare(timeline)
  const query = 'id=' + encodeURIComponent(job.id)
  const card = jobShareCard(job)
  return {
    title: job.contentFormat === 'post' ? [card.title, card.area, (card.intro.startsWith(card.title) ? card.intro.slice(card.title.length).trim() : card.intro).slice(0, 48)].filter(Boolean).join(' · ') : [card.title, card.salary, card.area, ...card.tags.slice(0, 2)].filter(Boolean).join(' · '),
    imageUrl: imageUrl || SHARE_IMAGE,
    ...(timeline ? { query } : { path: '/pages/jobDetail/jobDetail?' + query })
  }
}
