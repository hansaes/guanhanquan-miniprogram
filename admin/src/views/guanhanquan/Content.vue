<template>
  <div class="page-card content-editor" v-loading="loading">
    <div class="editor-heading">
      <div>
        <h3 class="page-title">小程序内容</h3>
      </div>
      <el-button type="primary" :loading="saving" :disabled="!form || !!error" @click="save">
        保存配置
      </el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false">
      <el-button link @click="load">重新加载</el-button>
    </el-alert>
    <el-tabs v-if="form" v-model="active" :class="{ 'is-saving': saving }">
      <el-tab-pane label="页面内容" name="copy">
        <el-form label-width="100px" class="copy-form">
          <el-form-item label="小程序名称">
            <el-input v-model="form.brandName" maxlength="20" />
          </el-form-item>
          <el-form-item label="搜索提示">
            <el-input v-model="form.searchPlaceholder" maxlength="40" />
          </el-form-item>
          <el-form-item label="安全提示">
            <el-input v-model="form.safetyNotice" type="textarea" maxlength="200" show-word-limit />
          </el-form-item>
          <el-form-item label="平台提示">
            <el-input v-model="form.platformNotice" type="textarea" maxlength="200" show-word-limit />
          </el-form-item>
          <el-form-item v-for="(name, key) in badgeNames" :key="key" :label="name">
            <el-input v-model="form.badges[key]" maxlength="8" />
          </el-form-item>
          <el-form-item v-for="(_, i) in form.tabs" :key="i" :label="'底栏 ' + (i + 1)">
            <el-input v-model="form.tabs[i]" maxlength="6" />
          </el-form-item>
        </el-form>
      </el-tab-pane>
      <el-tab-pane label="标签选项" name="dictionaries">
        <div class="dictionary-toolbar">
          <el-select v-model="dictionaryKey" class="dictionary-select" aria-label="选项分类">
            <el-option v-for="(name, key) in dictionaryNames" :key="key" :label="name" :value="key" />
          </el-select>
          <el-button type="primary" plain :disabled="saving || visibleOptions.length >= 40 || (systemDictionary && !removedOptions.length)" @click="addOption">新增选项</el-button>
          <el-button v-if="removedOptions.length" :disabled="saving" @click="restoreVisible = true">已删除（{{ removedOptions.length }}）</el-button>
        </div>
        <el-table :data="visibleOptions" row-key="value">
          <el-table-column label="显示名称">
            <template #default="{ row }"><el-input v-model="row.label" maxlength="40" /></template>
          </el-table-column>
          <el-table-column v-if="dictionaryKey === 'salaryRanges'" label="最低日薪" width="150">
            <template #default="{ row }">
              <el-input-number v-model="row.min" :min="0" :controls="false" />
            </template>
          </el-table-column>
          <el-table-column
            v-if="dictionaryKey === 'salaryRanges'"
            label="最高日薪（0不限）"
            width="170"
          >
            <template #default="{ row }">
              <el-input-number v-model="row.max" :min="0" :controls="false" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="210">
            <template #default="{ row, $index }">
              <el-button
                link
                :disabled="$index === 0"
                @click="moveOption($index, -1)"
              >
                上移
              </el-button>
              <el-button
                link
                :disabled="$index === visibleOptions.length - 1"
                @click="moveOption($index, 1)"
              >
                下移
              </el-button>
              <el-button link type="danger" :disabled="visibleOptions.length <= 1" @click="removeOption(row)">
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-dialog v-model="restoreVisible" :title="dictionaryNames[dictionaryKey] + ' · 已删除'" width="520px">
          <el-table :data="removedOptions">
            <el-table-column prop="label" label="名称" />
            <el-table-column label="操作" width="90"><template #default="{ row }"><el-button link type="primary" :disabled="visibleOptions.length >= 40" @click="row.enabled = true">恢复</el-button></template></el-table-column>
          </el-table>
        </el-dialog>
      </el-tab-pane>
      <el-tab-pane label="快捷入口" name="entries">
        <div v-for="group in ['services']" :key="group">
          <h4>常用服务</h4>
          <el-table :data="form[group]">
            <el-table-column label="名称">
              <template #default="{ row }">
                <el-input v-model="row.label" maxlength="12" />
              </template>
            </el-table-column>
            <el-table-column label="显示" width="100">
              <template #default="{ row }"><el-switch v-model="row.enabled" /></template>
            </el-table-column>
            <el-table-column label="排序" width="160">
              <template #default="{ $index }">
                <el-button link :disabled="$index === 0" @click="move(form[group], $index, -1)">
                  上移
                </el-button>
                <el-button
                  link
                  :disabled="$index === form[group].length - 1"
                  @click="move(form[group], $index, 1)"
                >
                  下移
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api/guanhanquan'
const form = ref(null),
  loading = ref(false),
  saving = ref(false),
  error = ref(''),
  active = ref('copy'),
  dictionaryKey = ref('payTypes'),
  restoreVisible = ref(false)
const badgeNames = { urgent: '急招标签', top: '置顶标签', verified: '认证标签' }
const dictionaryNames = {
  salaryUnits: '薪资单位',
  payTypes: '发薪方式',
  accommodation: '食宿安排',
  travel: '路费报销',
  medicalExamCosts: '体检费',
  durationUnits: '工期',
  jobExperience: '招工工龄',
  criminalRecordRequirements: '无犯罪证明',
  certificates: '证书',
  companyScales: '企业规模',
  reportTypes: '举报类型',
  experience: '工作年限',
  availability: '到岗时间',
  salaryRanges: '薪资筛选',
  timeRanges: '时间筛选'
}
const systemDictionary = computed(() => ['salaryUnits', 'durationUnits'].includes(dictionaryKey.value))
const visibleOptions = computed(() => (form.value?.dictionaries[dictionaryKey.value] || []).filter(row => row.enabled !== false))
const removedOptions = computed(() => (form.value?.dictionaries[dictionaryKey.value] || []).filter(row => row.enabled === false))
async function load() {
  loading.value = true
  error.value = ''
  try {
    form.value = await api.content()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    form.value = await api.saveContent(form.value)
    ElMessage.success('已保存，小程序下次刷新时生效')
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    saving.value = false
  }
}
function move(rows, index, delta) {
  const [row] = rows.splice(index, 1)
  rows.splice(index + delta, 0, row)
}
async function addOption() {
  if (systemDictionary.value) { restoreVisible.value = true; return }
  const dictionary = dictionaryKey.value
  try {
    const { value } = await ElMessageBox.prompt(
      dictionary === 'timeRanges' ? '请输入小时数（0 为不限）' : '请输入选项名称',
      '新增选项',
      { inputValidator: v => dictionary === 'timeRanges'
        ? (/^\d+$/.test(v?.trim()) && Number(v) <= 8760) || '请输入0–8760的整数'
        : (v?.trim().length > 0 && v.trim().length <= 40) || '请输入1–40个字' }
    )
    const rows = form.value.dictionaries[dictionary]
    if (rows.some(x => x.label === value.trim() && x.enabled !== false)) return ElMessage.warning('选项已存在')
    const numeric = ['payTypes', 'accommodation', 'travel', 'reportTypes'].includes(dictionary)
    const key = dictionary === 'timeRanges' ? Number(value) : numeric
      ? Math.max(dictionary === 'reportTypes' ? 6 : 0, ...rows.map(row => Number(row.value))) + 1
      : value.trim()
    const existing = rows.find(x => String(x.value) === String(key))
    if (existing) { existing.enabled = true; return }
    rows.push({
      value: key,
      label: dictionary === 'timeRanges' ? (key === 0 ? '时间不限' : key + '小时内') : value.trim(),
      ...(dictionary === 'salaryRanges' ? { min: 0, max: 0 } : {})
    })
  } catch (e) {
    /* 用户取消 */
  }
}
function moveOption(index, delta) {
  const rows = [...visibleOptions.value]
  move(rows, index, delta)
  form.value.dictionaries[dictionaryKey.value] = [...rows, ...removedOptions.value]
}
async function removeOption(row) {
  try {
    await ElMessageBox.confirm(`删除“${row.label}”后，发布时不再提供此选项，历史记录仍保留。`, '删除选项', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
    row.enabled = false
  } catch { /* 用户取消 */ }
}
onMounted(load)
</script>
<style scoped>
.editor-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
}
.page-title {
  margin-bottom: 6px;
}
.muted {
  color: #7c8798;
  font-size: 13px;
}
.copy-form {
  max-width: 680px;
  padding-top: 16px;
}
.dictionary-select {
  width: 240px;
}
.dictionary-toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 12px 0 20px; }
.dictionary-toolbar .el-button + .el-button { margin-left: 0; }
.is-saving { pointer-events: none; opacity: .7; }
.faq-editor {
  display: grid;
  gap: 12px;
  padding: 20px 0;
  border-bottom: 1px solid #edf0f4;
}
.faq-editor .el-button {
  justify-self: end;
}
.add-option {
  margin-top: 20px;
}
.el-input-number {
  width: 100%;
}
</style>
