const test = require('node:test')
const assert = require('node:assert/strict')
const { cleanContactText: clean } = require('../../cloudfunctions/api/contact-text.cjs')

test('removes labelled and plain contact spans while keeping recruitment prose', () => {
  const contacts = [
    '13800138000', '电话 138 0013 8000', '手机：+86 139-0000-1111', '联系电话：１３８００１３８０００',
    '电\u200b话：1\u200b3800138000', '微信号：Hehai_2026', '加微信：worker-a', '加我VX：work_123',
    'wx=another_wx', 'V信：wx_test', 'wechat:job_2026', '微信：ＡＢＣ_１２３', '微\u200b信：w\u200bx_123',
    '联系方式：微信wx_123', 'QQ：123456789', '扣扣1234567', '邮箱：jobs@example.com',
    '0592-12345678', '座机：(010)12345678', '电话：87654321', '13800138000（微信同号）'
  ]
  for (const contact of contacts) {
    assert.equal(clean('厦门招聘\n' + contact + '\n日薪500元，工期90天'), '厦门招聘\n\n日薪500元，工期90天', contact)
    assert.equal(clean(contact), '', contact)
  }
  assert.equal(clean('管工，微信abc_123，包吃住'), '管工，包吃住')
  assert.equal(clean('🙂管工 联系电话13800138000 月薪15000元'), '🙂管工 月薪15000元')
  assert.equal(clean('厦门安装\n电话 13800138000 或 +86 139-0000-1111'), '厦门安装')
})

test('retains salary, age, dates, addresses, model names and ordinary English without contact context', () => {
  const prose = '需要30人，年龄20–55岁，工龄3–5年\n日薪500元，月薪15000，工资400–600元\n2026-11-16开工，工期90天，每天8小时\n厦门市海沧区123号，图纸ABC123，型号wx-2026，使用WeChat沟通\n微信支付工资，QQ空间通知\nＡＢＣ１２３，日薪５００元'
  assert.equal(clean(prose), prose)
  assert.equal(clean('工资500元，型号ABC123', '500'), '工资500元，型号ABC123')
  assert.equal(clean('代号abc1234、xxabc123yy', 'abc123'), '代号abc1234、xxabc123yy')
  assert.equal(clean('联系abc123，日薪500元', 'ABC123'), '日薪500元')
})

test('redaction merges overlapping spans and is idempotent', () => {
  const prose = '电话：13800138000 微信同号\n微信：known_wx\nQQ:123456789 邮箱test@example.com\n日薪500'
  const result = clean(prose, 'known_wx')
  assert.equal(result, '日薪500')
  assert.equal(clean(result, 'known_wx'), result)
  assert.equal(clean('w'.repeat(5000)), 'w'.repeat(5000))
})

test('stored and legacy post bodies stay clean for every viewer while contacts remain encrypted', () => {
  process.env.CONTACT_KEY = 'c'.repeat(40)
  const L = require('../../cloudfunctions/api/lib')
  const post = require('../../cloudfunctions/api/job-post')
  const draft = { intro:'微信：other_wx\n厦门工地，日薪500\n联系电话13800138000', contactName:'张', contactPhone:'13900001111', contactWechat:'confirmed_wx' }
  const saved = post.normalize(draft)
  assert.equal(saved.intro, '厦门工地，日薪500')
  assert.equal(saved.title, saved.intro)
  assert.equal(L.decryptText(saved.postBodyEnc), saved.intro)
  assert.deepEqual(post.contacts(saved), { contactPhone:'13900001111', contactWechat:'confirmed_wx' })
  const legacy = { ...saved, intro:draft.intro, title:'微信：other_wx', postBodyEnc:L.encryptText(draft.intro) }
  for (const unlocked of [false, true]) assert.equal(post.body(legacy, unlocked), saved.intro)
  assert.equal(post.title(legacy), saved.intro)
  assert.match(post.normalize({ ...draft, intro:'微信：only_wx\n电话13800138000' }).error, /内容为空/)
  const edited = post.normalize({ intro:'新项目\nwx:edit_wx' }, { ...saved, ...post.contacts(saved) })
  assert.equal(edited.intro, '新项目')
  assert.equal(post.contacts(edited).contactWechat, 'confirmed_wx')
})
