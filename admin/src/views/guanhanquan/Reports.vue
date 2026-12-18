<template>
  <div class="page-card">
    <h3 class="page-title">举报处理</h3>
    <el-form inline>
      <el-form-item label="状态">
        <el-select v-model="query.status" placeholder="全部" clearable style="width: 140px" @change="search">
          <el-option label="待处理" :value="0" />
          <el-option label="处理中" :value="1" />
          <el-option label="已处理" :value="2" />
          <el-option label="已驳回" :value="3" />
        </el-select>
      </el-form-item>
      <el-form-item label="类型">
        <el-select v-model="query.reportType" placeholder="全部" clearable style="width: 210px" @change="search">
          <el-option v-for="item in reportTypes" :key="item.value" :label="item.label" :value="item.value" />
          <el-option label="黑名单申诉" :value="6" />
        </el-select>
      </el-form-item>
      <el-button type="primary" @click="search">查询</el-button>
    </el-form>
    <el-alert v-if="contentError" :title="contentError" type="error" :closable="false"><el-button link @click="loadTypes">重新加载分类</el-button></el-alert>

    <business-table export-name="举报" :export-columns="exportColumns" :data="rows" :loading="loading" border stripe>
      <el-table-column label="关联岗位" min-width="210"><template #default="{ row }"><span v-if="!row.jobId">—</span><span v-else-if="row.jobDeleted">帖子已删除 · {{ row.jobId }}</span><el-button v-else link type="primary" class="job-link" @click="router.push({ path: '/jobs', query: { id: row.jobId } })">{{ row.jobTitle || '查看帖子与审核' }}</el-button></template></el-table-column>
      <el-table-column prop="bossPhone" label="被举报号码" width="140" />
      <el-table-column label="类型" min-width="170">
        <template #default="{ row }">{{ typeText(row.reportType) }}</template>
      </el-table-column>
      <el-table-column prop="reason" label="举报原因" min-width="220" show-overflow-tooltip />
      <el-table-column label="凭证" width="140">
        <template #default="{ row }">
          <el-image v-for="(img, i) in (row.evidenceUrls || [])" :key="i" :src="img"
            :preview-src-list="row.evidenceUrls" :initial-index="i" preview-teleported style="width: 36px; height: 36px; margin-right: 4px" fit="cover" />
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="{ 0: 'warning', 1: 'primary', 2: 'success', 3: 'info' }[row.status]">{{ statusText(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="提交时间" width="170">
        <template #default="{ row }">{{ fmt(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" class-name="table-actions" width="110" fixed="right">
        <template #default="{ row }">
          <el-button size="small" type="primary" @click="open(row)">详情 / 处理</el-button>
        </template>
      </el-table-column>
    </business-table>

    <el-pagination v-model:current-page="query.page" :page-size="query.pageSize" :total="total"
      layout="total, prev, pager, next" style="margin-top: 16px" @current-change="load" />

    <el-dialog v-model="visible" title="举报详情" width="min(640px, 94vw)" :close-on-click-modal="!submitting" :close-on-press-escape="!submitting" :show-close="!submitting">
      <el-descriptions v-if="selected" :column="1" border>
        <el-descriptions-item label="关联帖子">{{ selected.jobTitle || selected.jobId || '—' }}{{ selected.jobId && selected.jobDeleted ? '（已删除）' : '' }}</el-descriptions-item>
        <el-descriptions-item label="举报类型">{{ typeText(selected.reportType) }}</el-descriptions-item>
        <el-descriptions-item label="提交时间">{{ fmt(selected.createdAt) }}</el-descriptions-item>
        <el-descriptions-item label="举报说明"><div class="full-text">{{ selected.reason }}</div></el-descriptions-item>
        <el-descriptions-item v-if="selected.evidenceUrls?.length" label="图片凭证">
          <el-image v-for="(img, i) in selected.evidenceUrls" :key="img" :src="img" :preview-src-list="selected.evidenceUrls" :initial-index="i" preview-teleported class="evidence" fit="cover" />
        </el-descriptions-item>
        <el-descriptions-item label="当前状态">{{ statusText(selected.status) }}</el-descriptions-item>
        <el-descriptions-item v-if="selected.handleTime" label="处理时间">{{ fmt(selected.handleTime) }}</el-descriptions-item>
        <el-descriptions-item v-if="selected.handleRemark" label="处理备注"><div class="full-text">{{ selected.handleRemark }}</div></el-descriptions-item>
      </el-descriptions>
      <el-alert v-if="selected?.jobStatus === 6" title="帖子已隐藏，请在招工审核中统一处理。" type="warning" :closable="false" style="margin-top: 16px" />
      <el-form v-else label-width="80px" :disabled="submitting" style="margin-top: 20px">
        <el-form-item label="结果">
          <el-select v-model="form.status" style="width: 100%">
            <el-option label="处理中" :value="1" />
            <el-option label="已处理（属实）" :value="2" />
            <el-option label="已驳回" :value="3" />
          </el-select>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="3" placeholder="处理说明" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="submitting" @click="visible = false">关闭</el-button>
        <el-button v-if="selected?.jobId && !selected.jobDeleted" :disabled="submitting" @click="router.push({ path: '/jobs', query: { id: selected.jobId } })">查看帖子与审核</el-button>
        <el-button v-if="selected?.jobStatus !== 6" type="primary" :loading="submitting" :disabled="submitting" @click="submit">提交处理</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { reactive, ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { exportDate } from '@/utils/table-export'
import { useRouter } from 'vue-router'
const router = useRouter()

const exportColumns = [ ['记录ID','id'], ['岗位ID','jobId'], ['岗位标题','jobTitle'], ['被举报号码','bossPhone'], ['类型',row => typeText(row.reportType)], ['原因','reason'], ['凭证数量',row => (row.evidence || []).length], ['状态',row => statusText(row.status)], ['处理备注','handleRemark'], ['提交时间',row => exportDate(row.createdAt)], ['处理时间',row => exportDate(row.handleTime)] ].map(([label, value]) => ({ label, value }))
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const query = reactive({ status: 0, reportType: '', page: 1, pageSize: 20 })
const visible = ref(false)
const selected = ref(null)
const submitting = ref(false)
const reportTypes = ref([])
const contentError = ref('')
const form = reactive({ id: '', status: 2, remark: '' })

const typeText = t => Number(t) === 6 ? '黑名单申诉' : (reportTypes.value.find(item => String(item.value) === String(t))?.label || `类型 ${t}`)
const statusText = (s) => ({ 0: '待处理', 1: '处理中', 2: '已处理', 3: '已驳回' }[s] || '未知')
const fmt = (ts) => (ts ? new Date(ts).toLocaleString('zh-CN') : '-')
let requestId = 0

async function loadTypes() {
  contentError.value = ''
  try { reportTypes.value = (await api.content()).dictionaries.reportTypes }
  catch (e) { contentError.value = '举报分类加载失败' }
}

function search() { query.page = 1; load() }

async function load() {
  const current = ++requestId
  loading.value = true
  try {
    const data = await api.reports({ ...query })
    if (current !== requestId) return
    rows.value = data.records
    total.value = data.total
  } catch (e) {
    if (current === requestId) ElMessage.error(e.message)
  } finally {
    if (current === requestId) loading.value = false
  }
}

function open(row) {
  selected.value = row
  form.id = row.id
  form.status = 2
  form.remark = row.handleRemark || ''
  visible.value = true
}

async function submit() {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await api.handleReport(form.id, { status: form.status, remark: form.remark })
    visible.value = false
    ElMessage.success(res && res.revoked ? `已处理，并撤销 ${res.revoked} 条黑名单标记` : '已提交')
    load()
  } catch (e) {
    ElMessage.error(e.message)
  } finally { submitting.value = false }
}

onMounted(() => { load(); loadTypes() })
</script>

<style scoped>
.full-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.evidence { width: 96px; height: 96px; margin: 4px 8px 4px 0; border-radius: 6px; }
.job-link { white-space: normal; text-align: left; height: auto; line-height: 1.6; }
</style>
