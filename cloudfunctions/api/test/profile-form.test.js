const assert = require('node:assert/strict')
const mock = require('./mock-cloud')
const { handle } = require('../router')
const { ageFromBirthMonth } = require('../birth-month.cjs')
const call = (method, path, data = {}) =>
  handle({ method, path, data, openid: 'profile-form-test', token: '', cloud: mock.fakeSdk })

async function main() {
  mock.reset()
  await call('POST', '/auth/login')
  assert.equal((await call('GET', '/users/profile')).data.needsProfile, true)
  assert.equal((await call('POST', '/auth/register', { nickname: '工友' })).success, false)
  const registration = { nickname: '工友', jobTypes: ['guandao'], birthMonth: '1991-06', wechat: 'worker_35' }
  assert.equal((await call('POST', '/auth/register', { ...registration, phone: '13912345678' })).success, false)
  assert.equal((await call('POST', '/auth/bind-phone', { code: 'phone' })).data.phone, '13800000000')
  assert.equal((await call('POST', '/auth/register', { ...registration, birthMonth: '1991-13' })).success, false)
  assert.equal((await call('POST', '/auth/register', { ...registration, jobTypes: ['not-a-trade'] })).success, false)
  const registered = (await call('POST', '/auth/register', registration)).data
  assert.equal(registered.needsProfile, false)
  assert.equal(registered.birthMonth, '1991-06')
  assert.equal(registered.age, ageFromBirthMonth('1991-06'))
  assert.equal(registered.phone, '13800000000')
  assert.deepEqual(registered.jobTypes, ['guandao'])
  assert.equal((await call('POST', '/auth/login')).data.user.wechat, 'worker_35')
  assert.equal((await call('PUT', '/users/profile', { birthMonth: '1990-06', wechat: '' })).data.age, ageFromBirthMonth('1990-06'))
  assert.equal((await call('GET', '/users/profile')).data.wechat, '')
  const form = {
    companyName: '测试工程公司',
    creditCode: '123456789012345678',
    license: 'cloud://test/license',
    address: '浙江省 杭州市 上城区 项目路1号',
    contactName: '测试联系人',
    contactPhone: '13800000000',
    region: '浙江省 杭州市 上城区',
    addressDetail: '项目路1号',
    scale: '50-99人',
    description: '设备安装',
    logo: 'cloud://test/logo'
  }
  assert.equal((await call('PUT', '/employers/profile', form)).success, true)
  assert.equal((await call('GET', '/users/profile')).data.userType, 'worker')
  const saved = (await call('GET', '/employers/profile')).data
  for (const [key, value] of Object.entries(form)) assert.equal(saved[key], value, key)
  assert.equal(saved.enterpriseStatus, 0)
  assert.equal(saved.verified, false)
  assert.equal(
    (await call('PUT', '/employers/profile', { ...form, contactPhone: '123' })).success,
    false
  )
  assert.equal((await call('GET', '/employers/profile')).data.contactPhone, form.contactPhone)
  console.log(
    'Enterprise form complete save/read-back, review status and invalid-phone rejection: passed'
  )
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
