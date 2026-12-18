const L = require('../lib')
const userProfile = require('../user-profile')

const statusOf = (verified, status) => {
  if (status !== undefined && status !== null) return status
  return verified ? 1 : -1
}

const publicUser = (u) => ({
  id: u._id,
  nickname: u.nickname,
  avatar: u.avatar,
  phone: u.phone,
  userType: u.userType,
  ...userProfile.fields(u),
  points: u.points || 0,
  realName: u.realName ? String(u.realName).charAt(0) + '**' : '',
  realNameStatus: statusOf(!!u.realNameVerified, u.realNameStatus),
  realNameVerified: !!u.realNameVerified,
  realNameRejectReason: u.realNameRejectReason || '',
  enterprise: u.enterprise || null,
  enterpriseStatus: statusOf(!!u.enterpriseVerified, u.enterpriseStatus),
  enterpriseVerified: !!u.enterpriseVerified,
  enterpriseRejectReason: u.enterpriseRejectReason || '',
  showPhone: u.showPhone !== false,
  createdAt: u.createdAt,
  lastLoginAt: u.lastLoginAt || 0
})

exports.publicUser = publicUser

function profileError(data, isHttp) {
  if (data.userType !== undefined && !['worker', 'employer'].includes(data.userType)) return '请选择有效账号身份'
  if (data.nickname !== undefined &&
    (typeof data.nickname !== 'string' || !data.nickname.trim() || data.nickname.trim().length > 20)) {
    return '昵称需为 1–20 个字'
  }
  if (data.avatar !== undefined) {
    if (typeof data.avatar !== 'string' || data.avatar.length > 2048) return '头像格式无效'
    const allowed = isHttp ? /^ghq:\/\/[0-9a-f-]{36}$/ : /^(cloud:\/\/|https:\/\/)/
    if (data.avatar && !allowed.test(data.avatar)) return '请重新选择并上传头像'
  }
  return ''
}

exports.login = async (ctx) => {
  const user = await L.ensureUser(ctx.openid)
  if (user.status === 1) return L.fail('账号已被封禁', 403)
  await L.db().collection('users').doc(user._id).update({ data: { lastLoginAt: Date.now() } })
  return L.ok({ user: publicUser(Object.assign(user, { lastLoginAt: Date.now() })), openid: ctx.openid })
}

exports.register = async (ctx) => {
  const error = profileError(ctx.data, ctx.isHttp)
  if (error) return L.fail(error)
  const { nickname, avatar, userType } = ctx.data
  const user = await L.ensureUser(ctx.openid)
  if (user.status === 1) return L.fail('账号已被封禁', 403)
  const profile = await userProfile.validate(ctx.data, user, true)
  if (profile.error) return L.fail(profile.error)
  const patch = { ...profile.patch, updatedAt: Date.now(), lastLoginAt: Date.now() }
  if (nickname) patch.nickname = nickname.trim()
  if (avatar) patch.avatar = avatar
  if (userType === 'employer' || userType === 'worker') patch.userType = userType
  await L.db().collection('users').doc(user._id).update({ data: patch })
  return L.ok(publicUser(Object.assign(user, patch)))
}

/**
 * 绑定手机号：前端用 button open-type="getPhoneNumber" 拿到 code，
 * 服务端换号。云开发调用 openapi 需要小程序已认证。
 */
exports.bindPhone = async (ctx) => {
  const { code } = ctx.data
  if (!code) return L.fail('缺少手机号授权凭证')
  let phone = ''
  try {
    const res = await ctx.cloud.openapi.phonenumber.getPhoneNumber({ code })
    phone = res.phoneInfo && res.phoneInfo.purePhoneNumber
  } catch (e) {
    return L.fail('手机号解析失败：' + e.message, e.statusCode || 400)
  }
  if (!phone) return L.fail('未获取到手机号')
  await L.db().collection('users').doc(ctx.user._id).update({ data: { phone, updatedAt: Date.now() } })
  return L.ok({ phone })
}

exports.profile = async (ctx) => {
  const now = Date.now()
  await L.db().collection('users').doc(ctx.user._id).update({ data: { lastLoginAt: now } })
  return L.ok(publicUser(Object.assign(ctx.user, { lastLoginAt: now })))
}

exports.updateProfile = async (ctx) => {
  const error = profileError(ctx.data, ctx.isHttp)
  if (error) return L.fail(error)
  const profile = await userProfile.validate(ctx.data, ctx.user)
  if (profile.error) return L.fail(profile.error)
  const allow = ['nickname', 'avatar', 'gender', 'city', 'intro', 'showPhone', 'userType']
  const patch = { ...profile.patch, updatedAt: Date.now() }
  allow.forEach((k) => {
    if (ctx.data[k] !== undefined) patch[k] = ctx.data[k]
  })
  if (patch.nickname !== undefined) patch.nickname = patch.nickname.trim()
  if (patch.showPhone !== undefined) patch.showPhone = !!patch.showPhone
  await L.db().collection('users').doc(ctx.user._id).update({ data: patch })
  return L.ok(publicUser(Object.assign(ctx.user, patch)))
}

exports.employerProfile = async (ctx) => {
  const enterprise = ctx.user.enterprise || {}
  return L.ok({
    id: ctx.user._id,
    contactName: enterprise.contactName || ctx.user.nickname || '',
    contactPhone: enterprise.contactPhone || ctx.user.phone || '',
    companyName: enterprise.companyName || '',
    creditCode: enterprise.creditCode || '',
    license: enterprise.license || '',
    address: enterprise.address || '',
    region: enterprise.region || '',
    addressDetail: enterprise.addressDetail || '',
    scale: enterprise.scale || '',
    description: enterprise.description || '',
    logo: enterprise.logo || '',
    enterpriseStatus: statusOf(!!ctx.user.enterpriseVerified, ctx.user.enterpriseStatus),
    enterpriseVerified: !!ctx.user.enterpriseVerified,
    rejectReason: ctx.user.enterpriseRejectReason || '',
    verified: !!ctx.user.enterpriseVerified,
    points: ctx.user.points || 0
  })
}

exports.updateEmployerProfile = async (ctx) => {
  const d = ctx.data || {}
  if (d.contactPhone && !/^1\d{10}$/.test(String(d.contactPhone))) return L.fail('请填写正确的联系电话')
  const enterprise = {
    companyName: d.companyName || '',
    creditCode: d.creditCode || '',
    license: d.license || '',
    address: d.address || '',
    contactName: d.contactName || '',
    contactPhone: String(d.contactPhone || ctx.user.phone || '').slice(0, 11),
    region: String(d.region || '').slice(0, 100),
    addressDetail: String(d.addressDetail || '').slice(0, 200),
    scale: String(d.scale || '').slice(0, 40),
    description: String(d.description || '').slice(0, 200),
    logo: String(d.logo || '').slice(0, 1000)
  }
  await L.db().collection('users').doc(ctx.user._id).update({
    data: {
      enterprise,
      enterpriseStatus: 0,
      enterpriseVerified: false,
      enterpriseRejectReason: '',
      updatedAt: Date.now()
    }
  })
  return L.ok(Object.assign({}, enterprise, { status: 0 }))
}

/** 实名认证提交：进入待审核，管理端核验通过后置真 */
exports.submitRealName = async (ctx) => {
  if (ctx.user.realNameVerified) return L.fail('已通过实名认证，无需重复提交')
  const name = String((ctx.data && ctx.data.realName) || '').trim()
  const idCard = String((ctx.data && ctx.data.idCard) || '').trim()
  if (name.length < 2) return L.fail('请填写真实姓名')
  if (!/^\d{17}[\dXx]$/.test(idCard)) return L.fail('身份证号格式不正确')
  await L.db().collection('users').doc(ctx.user._id).update({
    data: {
      realName: name,
      idCardEnc: L.encryptText(idCard),
      idCardMasked: idCard.slice(0, 4) + '**********' + idCard.slice(-4),
      realNameStatus: 0,
      realNameVerified: false,
      realNameRejectReason: '',
      updatedAt: Date.now()
    }
  })
  return L.ok({ status: 0 })
}

/** 账号注销：软删除并禁止后续登录；保留历史数据用于审计 */
exports.deleteAccount = async (ctx) => {
  await L.db().collection('users').doc(ctx.user._id).update({
    data: {
      status: 1,
      deletedAt: Date.now(),
      phone: '',
      nickname: '已注销用户',
      avatar: '',
      wechat: '', jobTypes: [], birthMonth: '', age: null, isMiniAdmin: false,
      updatedAt: Date.now()
    }
  })
  return L.ok({ deleted: true })
}
