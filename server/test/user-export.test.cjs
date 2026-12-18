const test = require('node:test')
const assert = require('node:assert/strict')
const { usersCsv } = require('../../cloudfunctions/api/user-export')

test('user CSV contains full contacts and readable trades with an explicit field allowlist', () => {
  const csv = usersCsv([{ _id:'user-1', nickname:'工友', phone:'13900001111', jobTypes:['pipe'], age:35, wechat:'wx_worker', points:0, status:1,
    city:'厦门', intro:'管道安装', banReason:'重复广告', createdAt:1700000000000, _openid:'secret-openid', token:'secret-token', passwordHash:'secret-hash', balance:9999 }], [{ id:'pipe', name:'管工' }])
  assert.ok(csv.startsWith('\uFEFF"用户ID","昵称","手机号","工种","出生年月","年龄","微信号"'))
  assert.ok(csv.includes('"13900001111","管工","","35","wx_worker","0","已拉黑"'))
  assert.ok(csv.includes('2023/11/15 06:13:20'))
  for(const secret of ['secret-openid','secret-token','secret-hash','9999']) assert.ok(!csv.includes(secret))
})

test('CSV escapes commas, quotes and multiline text; spreadsheet formulas cannot execute', () => {
  const csv = usersCsv([{_id:'1',nickname:'=1+1',intro:'第一行,"双引号"\n第二行',city:'\t@SUM(1)',wechat:'12345678901234567890'}], [])
  assert.ok(csv.includes('"\'=1+1"'))
  assert.ok(csv.includes('"\'\t@SUM(1)"'))
  assert.ok(csv.includes('"\'12345678901234567890"'))
  assert.ok(usersCsv([{wechat:'0012345678'}],[]).includes('"\'0012345678"'))
  assert.ok(csv.includes('"第一行,""双引号""\n第二行"'))
  for(const value of ['+1+1','-1+1',' @SUM(1)','\r=1+1']) assert.ok(usersCsv([{nickname:value}],[]).includes('"\''+value+'"'))
})

test('empty exports have a header and missing profile fields remain blank', () => {
  assert.equal(usersCsv([],[]).split('\r\n').length,2)
  const csv=usersCsv([{_id:'u',createdAt:'invalid'}],[])
  assert.ok(!csv.includes('undefined'));assert.ok(!csv.includes('Invalid Date'));assert.ok(!csv.includes('null'))
})
