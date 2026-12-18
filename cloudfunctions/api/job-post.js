const L = require('./lib')
const { cleanContactText } = require('./contact-text.cjs')

function maskPhones(text) {
  return String(text || '').replace(/(^|[^\d])((?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8})(?!\d)/g, (_, prefix, value) => {
    const phone = value.replace(/\D/g, '').slice(-11)
    return prefix + L.maskPhone(phone)
  })
}

function contacts(job, unlocked = true) {
  const phone = L.decryptText(job.contactPhoneEnc)
  const wechat = job.contactWechatEnc === undefined ? (job.wechatSame ? phone : '') : L.decryptText(job.contactWechatEnc)
  return { contactPhone: unlocked ? phone : L.maskPhone(phone), contactWechat: unlocked ? wechat : (wechat ? '***' : '') }
}

function text(job, field) {
  return cleanContactText(job[field], contacts(job).contactWechat)
}

function body(job) {
  const original = job.contentFormat === 'post' && job.postBodyEnc ? L.decryptText(job.postBodyEnc) : job.intro || ''
  return cleanContactText(original, contacts(job).contactWechat)
}

function title(job) {
  return text(job, 'title') || (body(job).split(/\n/).find(line => line.trim()) || '招工信息').trim().slice(0, 40)
}

function normalize(data, previous = {}, user = {}, isHttp = false) {
  const intro = data.intro === undefined ? body(previous, true) : data.intro
  if (typeof intro !== 'string' || !intro.trim() || intro.trim().length > 5000) return { error: '请填写1–5000字的招工内容' }
  const images = data.images === undefined ? previous.images || [] : data.images
  if (!Array.isArray(images) || images.length > 9 || new Set(images).size !== images.length || images.some(value =>
    typeof value !== 'string' || !(isHttp ? /^ghq:\/\/[0-9a-f-]{36}$/ : /^(?:cloud:\/\/|ghq:\/\/)/).test(value) || value.length > 1000)) return { error: '最多上传9张有效图片' }
  const rawPhone = data.contactPhone === undefined ? previous.contactPhone ?? user.phone ?? '' : data.contactPhone
  const rawWechat = data.contactWechat === undefined ? (data.wechatSame === true ? rawPhone : previous.contactWechat ?? (previous.wechatSame ? rawPhone : user.wechat) ?? '') : data.contactWechat
  if (typeof rawPhone !== 'string' || typeof rawWechat !== 'string') return { error: '联系方式格式不正确' }
  const phone = rawPhone.trim(), wechat = rawWechat.trim()
  if (!phone && !wechat) return { error: '手机号或微信号至少填写一项' }
  if (phone && !/^1\d{10}$/.test(phone)) return { error: '请填写正确的联系电话' }
  if (wechat && !/^[a-zA-Z0-9_-]{1,64}$/.test(wechat)) return { error: '微信号仅支持字母、数字、下划线或横线，最多64位' }
  const location = data.workArea === undefined ? previous.workArea || '' : data.workArea
  if (typeof location !== 'string' || location.length > 100) return { error: '位置最多100字' }
  const name = data.contactName === undefined ? previous.contactName || user.nickname || '招工方' : data.contactName
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 20) return { error: '请填写1–20字的联系人' }
  const clean = cleanContactText(intro, wechat)
  if (!clean) return { error: '清理联系方式后内容为空，请填写招工内容' }
  // Older clients omit title; retain their first-line title until explicitly edited.
  const rawTitle = data.title === undefined ? previous.title || clean.split(/\r?\n/)[0].slice(0, 40) : data.title
  if (typeof rawTitle !== 'string' || rawTitle.trim().length > 40) return { error: '请填写1–40字的标题' }
  const cleanTitle = cleanContactText(rawTitle, wechat).replace(/\s+/g, ' ').trim()
  if (!cleanTitle) return { error: '请填写1–40字的标题' }
  return {
    contentFormat: 'post', intro: clean, postBodyEnc: L.encryptText(clean), images: [...images],
    title: cleanTitle,
    categoryId: null, jobType: '', salary: 0, salaryUnit: 4,
    workArea: cleanContactText(location, wechat), workAddress: '', contactName: name.trim(), contactPhoneEnc: L.encryptText(phone), contactWechatEnc: L.encryptText(wechat),
    duration: '', durationUnit: '', durationValue: null, certificateReq: '', ageLimit: '', minAge: null, maxAge: null,
    experienceReq: '', medicalExamCost: '', criminalRecordReq: '', workLanguage: '', techReq: '', otherReq: '',
    payType: null, accommodation: null, travelReimburse: null, otherBenefits: '', latitude: null, longitude: null,
    wechatSame: !!phone && wechat === phone
  }
}

async function images(ctx, values = []) {
  if (ctx.isHttp || !values.some(value => value.startsWith('cloud://'))) return values
  const result = await ctx.cloud.getTempFileURL({ fileList: values })
  return values.map(value => result.fileList.find(file => file.fileID === value)?.tempFileURL || value)
}

module.exports = { normalize, body, title, text, maskPhones, images, contacts }
