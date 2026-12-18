import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcileSelection, tableCsv, exportDate, describeAudit } from '../src/utils/table-export.js'

test('selection preserves other pages, deduplicates identities and refreshes visible records', () => {
  const first = { id: 'first', title: '旧标题' }, second = { id: 'second' }, updated = { id: 'first', title: '新标题' }
  let chosen = reconcileSelection([first], [second])
  chosen = reconcileSelection([...chosen, second, first], [updated])
  assert.deepEqual(chosen, [updated, second])
  assert.deepEqual(reconcileSelection(chosen.filter(row => row.id !== 'first'), [updated]), [second])
  assert.deepEqual(reconcileSelection([], [updated]), [])
})

test('complete lists drop deleted selections and support legacy _id and numeric IDs', () => {
  const retained = { _id: 'kept', title: '新标题' }
  assert.deepEqual(reconcileSelection([{ _id: 'removed' }, { _id: 'kept' }], [retained], false), [retained])
  assert.deepEqual(reconcileSelection([{ id: 0 }, {}], [{ id: 0 }]), [{ id: 0 }])
})

test('CSV exports only explicit columns with readable formatted values and full multiline text', () => {
  const csv = tableCsv([{ id: 'a', content: '第一行,"备注"\n第二行', enterprise: { companyName: '公司' }, types: ['管工','焊工'], status: 1, openid: 'private-id', token: 'private-token' }], [
    { label: '正文', value: 'content' }, { label: '企业', value: 'enterprise.companyName' }, { label: '工种', value: 'types' }, { label: '状态', value: row => row.status ? '通过' : '待审' }, { label: '空字段', value: 'missing.name' }
  ])
  assert.ok(csv.startsWith('\uFEFF"正文","企业","工种","状态","空字段"\r\n'))
  assert.ok(csv.includes('"第一行,""备注""\n第二行","公司","管工、焊工","通过",""'))
  assert.ok(!csv.includes('private-'))
})

test('CSV guards formulas and preserves identifiers in spreadsheet applications', () => {
  for (const value of ['=1+1', '\t@SUM(1)', '\r+1', '-20', '001234', '123456789012345678']) {
    assert.ok(tableCsv([{ value }], [{ label:'值', value:'value' }]).includes('"\'' + value + '"'))
  }
  assert.equal(exportDate(1700000000000), '2023/11/15 06:13:20')
  assert.equal(exportDate('invalid'), '')
  assert.equal(describeAudit({ path:'/admin/users/export', method:'POST' }), '导出用户')
})
