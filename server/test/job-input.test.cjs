const test = require('node:test')
const assert = require('node:assert/strict')
const { ageRange, jobContent, jobConditions } = require('../../cloudfunctions/api/job-input')
const conditions = require('../../cloudfunctions/api/test/job-fixture')
const valid = { ...conditions, salary: 550, salaryUnit: 1, workArea: '福建省 厦门市 集美区', contactName: '张', contactPhone: '13900001111' }

test('custom choices are accepted, retired choices only survive on their existing posts', () => {
  const dictionaries = structuredClone(require('../../cloudfunctions/api/content').defaults.dictionaries)
  dictionaries.payTypes.push({ value: 20, label: '周结' })
  assert.equal(jobConditions({ ...valid, payType: 20 }, {}, dictionaries).payType, 20)
  dictionaries.accommodation[0].enabled = false
  assert.ok(jobConditions(valid, {}, dictionaries).error)
  assert.equal(jobConditions({}, valid, dictionaries).accommodation, 1)
  assert.ok(jobConditions({ accommodation: 1 }, { ...valid, accommodation: 2 }, dictionaries).error)
})

test('job introductions are required and normalized while existing text survives partial updates', () => {
  for (const intro of [undefined, null, '', '   ', {}, 'a'.repeat(2001)]) assert.ok(jobContent({ intro }).error)
  assert.equal(jobContent({ intro: ' 项目介绍\n第二行 ' }).intro, '项目介绍\n第二行')
  assert.equal(jobContent({ title: '修改名称' }, { intro: '原介绍' }).intro, '原介绍')
})

test('required choices and detailed location cannot be omitted or forged', () => {
  for (const field of ['accommodation', 'travelReimburse', 'medicalExamCost', 'durationUnit', 'workAddress']) {
    for (const value of [undefined, null, '', '   ', {}, true]) assert.ok(jobConditions({ ...valid, [field]: value }).error, `${field}: ${value}`)
  }
  for (const field of ['accommodation', 'travelReimburse', 'medicalExamCost', 'experienceReq', 'criminalRecordReq']) assert.ok(jobConditions({ ...valid, [field]: 'unknown' }).error)
  for (const salary of [-1, 0, 'abc', Infinity, true, '1.001']) assert.ok(jobConditions({ ...valid, salary }).error)
  assert.equal(jobConditions({ ...valid, salaryUnit: 4, salary: '' }).salary, 0)
  assert.equal(jobConditions({ ...valid, accommodation: 5 }).accommodation, 5)
})

test('structured duration round-trips and nonnumeric modes clear their count', () => {
  assert.equal(jobConditions(valid).duration, '3个月')
  assert.equal(jobConditions({ ...valid, durationUnit: 'day', durationValue: '20' }).duration, '20天')
  for (const durationValue of [0, -1, 1.5, 10000, 'abc', true]) assert.ok(jobConditions({ ...valid, durationValue }).error)
  const saved = jobConditions(valid)
  const changed = jobConditions({ durationUnit: 'long_term' }, { ...valid, ...saved })
  assert.equal(changed.duration, '长期')
  assert.equal(changed.durationValue, null)
  const legacy = { ...valid, durationUnit: undefined, duration: '工期到年底' }
  assert.equal(jobConditions({}, legacy).duration, '工期到年底')
  assert.ok(jobConditions({ duration: '任意改动' }, legacy).error)
  assert.ok(jobConditions(legacy).error)
})

test('optional defaults are neutral and partial edits preserve chosen conditions', () => {
  const saved = { ...valid, ...jobConditions(valid) }
  assert.deepEqual(jobConditions({ workLanguage: '' }, saved), { ...jobConditions(valid), workLanguage: '' })
  const neutral = jobConditions({ ...valid, experienceReq: '', criminalRecordReq: undefined })
  assert.equal(neutral.experienceReq, 'any')
  assert.equal(neutral.criminalRecordReq, 'not_required')
  assert.equal(jobContent({}, { intro: '旧介绍', ageLimit: '以项目要求为准', minAge: null, maxAge: null }).ageLimit, '以项目要求为准')
})

test('age bounds validate numeric ranges and retain interpretable legacy requirements', () => {
  for (const input of [{ minAge: 60, maxAge: 40 }, { minAge: -1 }, { maxAge: 101 }, { minAge: 22.5 }, { maxAge: 'abc' }]) assert.ok(ageRange(input).error)
  assert.deepEqual(ageRange({}), { minAge: 0, maxAge: 100, ageLimit: '不限' })
  assert.equal(ageRange({ ageLimit: '55岁以下' }).maxAge, 55)
  assert.equal(ageRange({ ageLimit: '不超 55 虚岁' }).maxAge, 55)
  assert.equal(ageRange({ ageLimit: '20–50岁' }).minAge, 20)
  assert.equal(ageRange({ ageLimit: '30岁以上' }).maxAge, 100)
  assert.equal(ageRange({ ageLimit: '以项目要求为准' }).maxAge, null)
})
