'use strict'

// A month-only birth date advances age on the first day of that month in China.
function currentMonth(now = Date.now()) {
  return new Date(Number(now) + 8 * 60 * 60 * 1000).toISOString().slice(0, 7)
}

function ageFromBirthMonth(value, now = Date.now()) {
  if (typeof value !== 'string' || value.length !== 7 || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)) return null
  const today = currentMonth(now)
  if (value > today) return null
  return Number(today.slice(0, 4)) - Number(value.slice(0, 4)) - (today.slice(5) < value.slice(5) ? 1 : 0)
}

function birthMonthRange(now = Date.now()) {
  const today = currentMonth(now)
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5))
  const format = (y, m) => y + '-' + String(m).padStart(2, '0')
  return {
    start: format(year - 101 + (month === 12 ? 1 : 0), month === 12 ? 1 : month + 1),
    end: format(year - 16, month)
  }
}

module.exports = { currentMonth, ageFromBirthMonth, birthMonthRange }
