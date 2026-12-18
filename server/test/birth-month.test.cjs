const test = require('node:test')
const assert = require('node:assert/strict')
const { ageFromBirthMonth, birthMonthRange } = require('../../cloudfunctions/api/birth-month.cjs')
const profile = require('../../cloudfunctions/api/user-profile')
const { usersCsv } = require('../../cloudfunctions/api/user-export')

test('age advances at the start of the birth month in China, including year rollover', () => {
  assert.equal(ageFromBirthMonth('1990-12', Date.parse('2026-11-30T15:59:59Z')), 35)
  assert.equal(ageFromBirthMonth('1990-12', Date.parse('2026-11-30T16:00:00Z')), 36)
  assert.equal(ageFromBirthMonth('1990-01', Date.parse('2026-12-31T15:59:59Z')), 36)
  assert.equal(ageFromBirthMonth('1990-01', Date.parse('2026-12-31T16:00:00Z')), 37)
  assert.equal(ageFromBirthMonth('2000-02', Date.parse('2024-02-28T16:00:00Z')), 24)
})

test('only canonical year-month values are accepted, without future dates or coerced types', () => {
  const now = Date.parse('2026-11-17T00:00:00Z')
  for (const value of ['', null, undefined, 199001, {}, '1990-1', '1990-00', '1990-13', '1990-02-01', ' 1990-02', '1990-02\n', '0000-01', '2026-12']) {
    assert.equal(ageFromBirthMonth(value, now), null, JSON.stringify(value))
  }
  assert.equal(ageFromBirthMonth('2026-11', now), 0)
})

test('picker range covers all ages 16 through 100 at month boundaries', () => {
  for (const [date, expected] of [
    ['2026-11-17', { start: '1925-12', end: '2010-11' }],
    ['2026-12-17', { start: '1926-01', end: '2010-12' }],
    ['2027-01-17', { start: '1926-02', end: '2011-01' }]
  ]) {
    const now = Date.parse(date + 'T00:00:00Z')
    assert.deepEqual(birthMonthRange(now), expected)
    assert.equal(ageFromBirthMonth(expected.start, now), 100)
    assert.equal(ageFromBirthMonth(expected.end, now), 16)
  }
})

test('profile reads recalculate stored birth months, while legacy ages do not fabricate dates', () => {
  const user = { jobTypes: ['guandao'], phone: '13800000000', age: 18, birthMonth: '1990-12' }
  assert.equal(profile.fields(user, Date.parse('2026-12-01')).age, 36)
  assert.equal(profile.fields(user, Date.parse('2027-12-01')).age, 37)
  const old = profile.fields({ ...user, age: 35, birthMonth: '' })
  assert.equal(old.birthMonth, '')
  assert.equal(old.age, 35)
  assert.equal(old.needsProfile, false)
  assert.equal(profile.fields({ ...user, birthMonth: '1920-01' }, Date.parse('2026-12-01')).age, 106)
})

test('profile writes enforce derived age and never accept an age-only override', async () => {
  const { end, start } = birthMonthRange()
  assert.equal((await profile.validate({ birthMonth: end, age: 99 })).patch.age, 16)
  assert.equal((await profile.validate({ birthMonth: start })).patch.age, 100)
  for (const birthMonth of ['2020-01', '1900-01', '2099-01', null, '1990-13']) {
    assert.ok((await profile.validate({ birthMonth })).error)
  }
  assert.ok((await profile.validate({ age: 32 }, { birthMonth: '1990-01' })).error)
  assert.deepEqual((await profile.validate({ nickname: '工友' }, { age: 35 })).patch, {})
})

test('user exports contain the saved month and the current calculated age', () => {
  const csv = usersCsv([{ _id: 'birth-month-user', birthMonth: '1990-12', age: 18 }], [])
  assert.ok(csv.includes('"出生年月","年龄"'))
  assert.ok(csv.includes('"1990-12","' + ageFromBirthMonth('1990-12') + '"'))
})
