<template>
  <div class="page-card">
    <h3 class="page-title">招工信息审核</h3>

    <el-form inline>
      <el-form-item label="状态">
        <el-select v-model="query.status" placeholder="全部" clearable style="width: 140px" @change="load">
          <el-option label="待审核" :value="0" />
          <el-option label="已通过" :value="1" />
          <el-option label="已下架" :value="2" />
          <el-option label="已过期" :value="3" />
          <el-option label="已驳回" :value="4" />
          <el-option label="举报待审" :value="6" />
          <el-option label="删除待审" :value="7" />
        </el-select>
      </el-form-item>
      <el-form-item label="关键词">
        <el-input v-model="query.keyword" placeholder="岗位名称" clearable style="width: 200px" @keyup.enter="load" />
      </el-form-item>
      <el-button type="primary" @click="load">查询</el-button>
    </el-form>

    <business-table export-name="招工帖子" :export-columns="exportColumns" :data="rows" :loading="loading" border stripe>
      <el-table-column prop="title" label="岗位" width="120" />
      <el-table-column label="薪资" width="120">
        <template #default="{ row }">{{ salaryText(row) }}</template>
      </el-table-column>
      <el-table-column prop="workArea" label="工作地区" min-width="140" />
      <el-table-column prop="contactName" label="联系人" width="100" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="statusType(row.status)">{{ statusText(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="发布时间" width="170">
        <template #default="{ row }">{{ fmt(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" class-name="table-actions" width="250" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="openDetail(row)">详情</el-button>
          <template v-if="[0, 6, 7].includes(row.status)">
            <el-button size="small" type="success" :loading="reviewingId === row.id" :disabled="!!reviewingId" @click="review(row, true)">{{ row.status === 7 ? '批准删除' : row.status === 6 ? '恢复展示' : '通过' }}</el-button>
            <el-button size="small" type="danger" :disabled="!!reviewingId" @click="askReject(row)">驳回</el-button>
          </template>
          <el-button v-else-if="[1, 2, 3].includes(row.status)" size="small" type="danger" :disabled="!!reviewingId" @click="askReject(row)">打回</el-button>
          <span v-else-if="row.status === 4" class="reason">{{ row.rejectReason || '已驳回' }}</span>
        </template>
      </el-table-column>
    </business-table>

    <el-drawer v-model="detailVisible" title="招工详情" size="min(720px, 95vw)">
      <div v-loading="detailLoading">
        <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" />
        <template v-if="detail">
          <h3>{{ detail.title }}<template v-if="detail.contentFormat !== 'post'"> · {{ salaryText(detail) }}</template></h3>
          <el-descriptions :column="2" border class="job-details">
            <el-descriptions-item v-for="field in detailFields" :key="field.label" :label="field.label">{{ field.value === 0 ? 0 : field.value || '未填写' }}</el-descriptions-item>
          </el-descriptions>
          <h4>招工介绍</h4>
          <p class="full-text">{{ detail.intro || '暂无补充介绍' }}</p>
          <div v-if="detail.images?.length" class="post-images"><el-image v-for="image in detail.images" :key="image" :src="image" :preview-src-list="detail.images" preview-teleported fit="cover" style="width: 112px; height: 112px; margin: 0 10px 10px 0" /></div>
          <template v-if="detail.reports?.length">
            <h4>举报记录</h4>
            <div v-for="report in detail.reports" :key="report.id" class="report-record">
              <p>{{ label('reportTypes', report.reportType) }} · {{ fmt(report.createdAt) }} · {{ ({ 0: '待处理', 1: '处理中', 2: '属实', 3: '已驳回' })[report.status] }}</p>
              <p class="full-text">{{ report.reason }}</p>
              <p v-if="report.handleRemark" class="full-text">处理备注：{{ report.handleRemark }}</p>
              <el-image v-for="image in report.evidenceUrls" :key="image" :src="image" :preview-src-list="report.evidenceUrls" preview-teleported style="width: 64px; height: 64px; margin-right: 8px" fit="cover" />
            </div>
          </template>
          <h4>发布者</h4>
          <template v-if="detail.owner">
            <p>{{ detail.owner.nickname || '未填写昵称' }} · {{ detail.owner.phone || '未绑定手机号' }}</p>
            <p>用户 ID：{{ detail.owner.id }}</p>
            <el-tag :type="detail.owner.status === 1 ? 'danger' : 'success'">{{ detail.owner.status === 1 ? '已拉黑' : '正常' }}</el-tag>
            <el-button v-if="detail.owner.status !== 1" class="owner-action" type="danger" :loading="blocking" @click="blockOwner">拉黑发布者</el-button>
          </template>
          <div v-if="[0, 6, 7].includes(detail.status)" class="detail-review">
            <el-button type="success" :loading="reviewingId === detail.id" :disabled="!!reviewingId" @click="review(detail, true)">{{ detail.status === 7 ? '批准删除' : detail.status === 6 ? '恢复展示' : '审核通过' }}</el-button>
            <el-button type="danger" :disabled="!!reviewingId" @click="askReject(detail)">驳回</el-button>
          </div>
          <div v-else-if="[1, 2, 3].includes(detail.status)" class="detail-review"><el-button type="danger" :disabled="!!reviewingId" @click="askReject(detail)">打回</el-button></div>
        </template>
      </div>
    </el-drawer>

    <el-pagination
      v-model:current-page="query.page"
      :page-size="query.pageSize"
      :total="total"
      layout="total, prev, pager, next"
      style="margin-top: 16px"
      @current-change="load"
    />

    <el-dialog v-model="rejectVisible" title="驳回原因" width="420px" :close-on-click-modal="!reviewingId" :close-on-press-escape="!reviewingId" :show-close="!reviewingId">
      <el-input v-model="rejectReason" type="textarea" :rows="4" maxlength="500" show-word-limit placeholder="填写驳回原因，会通知发布者" />
      <template #footer>
        <el-button :disabled="!!reviewingId" @click="rejectVisible = false">取消</el-button>
        <el-button type="danger" :loading="!!reviewingId" @click="confirmReject">确认驳回</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { exportDate } from '@/utils/table-export'
import { useRoute } from 'vue-router'
import type { ReviewableJob, ReviewJobInput } from '../../../../contracts/architecture-v1'

const route = useRoute()
const exportColumns = [ ['记录ID','id'], ['标题','title'], ['薪资',row => salaryText(row)], ['工作地区','workArea'], ['联系人','contactName'], ['状态',row => statusText(row.status)], ['驳回原因','rejectReason'], ['发布时间',row => exportDate(row.createdAt)] ].map(([label, value]) => ({ label, value }))
const rows = ref<ReviewableJob[]>([])
const total = ref(0)
const loading = ref(false)
const query = reactive({ status: 0, keyword: '', page: 1, pageSize: 20 })
const rejectVisible = ref(false)
const rejectReason = ref('')
const current = ref<ReviewableJob | null>(null)
const reviewingId = ref('')
let sequence = 0
const detailVisible = ref(false), detailLoading = ref(false), detailError = ref(''), blocking = ref(false)
const detail = ref<any>(null)
const dictionaries = ref<Record<string, { value: string | number; label: string }[]>>({})
let detailSequence = 0
const label = (key: string, value: unknown) => dictionaries.value[key]?.find(item => String(item.value) === String(value))?.label || value
const detailFields = computed(() => {
  const d = detail.value
  if (!d) return []
  if (d.contentFormat === 'post') return [
    ['状态', statusText(d.status)], ['位置', d.workArea], ['联系人', d.contactName], ['联系电话', d.contactPhone],
    ['微信号', d.contactWechat], ['联系方式查看', d.contactFree ? '免费' : '积分解锁'], ['最近管理员修改', d.lastMiniAdminOperation ? `${d.lastMiniAdminOperation.operatorName} · ${fmt(d.lastMiniAdminOperation.at)}` : '—'], ['联系方式查看人数', d.contactViewCount ?? 0], ['待处理举报', d.pendingReportCount ?? 0],
    ['提交时间', fmt(d.createdAt)], ['有效期至', fmt(d.expireAt)], ['驳回原因', d.rejectReason]
  ].map(([label, value]) => ({ label, value }))
  return [
    ['状态', statusText(d.status)], ['年龄要求', d.ageLimit || '不限'], ['工作地区', d.workArea], ['详细地址', d.workAddress],
    ['工期', d.duration], ['联系人', d.contactName], ['联系电话', d.contactPhone], ['微信号', d.contactWechat], ['联系方式查看', d.contactFree ? '免费' : '积分解锁'],
    ['证书要求', label('certificates', d.certificateReq)], ['技术要求', d.techReq], ['其他要求', d.otherReq],
    ['工龄要求', label('jobExperience', d.experienceReq) || '不限'], ['工作语言', d.workLanguage],
    ['无犯罪证明', label('criminalRecordRequirements', d.criminalRecordReq)], ['体检费', label('medicalExamCosts', d.medicalExamCost)],
    ['发薪方式', label('payTypes', d.payType)], ['食宿安排', label('accommodation', d.accommodation)], ['路费', label('travel', d.travelReimburse)],
    ['其他福利', d.otherBenefits], ['联系方式查看人数', d.contactViewCount ?? 0], ['待处理举报', d.pendingReportCount ?? 0], ['举报隐藏时间', fmt(d.reportHiddenAt)], ['删除申请时间', fmt(d.deletionRequestedAt)], ['浏览 / 报名', `${d.viewCount || 0} / ${d.applyCount || 0}`], ['提交时间', fmt(d.createdAt)], ['有效期至', fmt(d.expireAt)], ['驳回原因', d.rejectReason]
  ].map(([label, value]) => ({ label, value }))
})

const statusText = (s: number) => ({ 0: '待审核', 1: '已通过', 2: '已下架', 3: '已过期', 4: '已驳回', 5: '已删除', 6: '举报待审', 7: '删除待审' }[s] || '未知')
const statusType = (s: number): 'warning' | 'success' | 'info' | 'danger' => ({ 0: 'warning', 1: 'success', 2: 'info', 3: 'info', 4: 'danger', 5: 'info' } as const)[s] || 'info'
const fmt = (ts: number) => (ts ? new Date(ts).toLocaleString('zh-CN') : '-')
const UNITS = { 1: '元/天', 2: '元/小时', 3: '元/月', 4: '面议' }
function salaryText(row: ReviewableJob) {
  if (!row) return ''
  if (row.contentFormat === 'post') return '—'
  const unit = Number(row.salaryUnit || 1)
  if (unit === 4) return '面议'
  return (row.salary || 0) + (UNITS[unit] || '元/天')
}

async function load() {
  const request = ++sequence
  loading.value = true
  try {
    const data = await api.jobs(query)
    if (request !== sequence) return
    rows.value = data.records
    total.value = data.total
  } catch (e) {
    if (request === sequence) ElMessage.error(e instanceof Error ? e.message : '加载失败')
  } finally {
    if (request === sequence) loading.value = false
  }
}

async function review(row: ReviewableJob, pass: boolean, reason = '') {
  if (reviewingId.value) return
  reviewingId.value = row.id
  try {
    if (pass && row.status === 7) {
      try { await ElMessageBox.confirm(`批准后将彻底删除「${row.title}」，历史报名和审核记录保留。`, '批准删除', { type: 'warning', confirmButtonText: '彻底删除', cancelButtonText: '取消' }) } catch { return }
    }
    const input: ReviewJobInput = { pass, expectedVersion: row.version, ...(pass ? {} : { reason: reason.trim() }) }
    await api.reviewJob(row.id, input)
    ElMessage.success(pass && row.status === 7 ? '帖子已彻底删除' : pass ? '已通过' : '已驳回')
    rejectVisible.value = false
    await load()
    if (row.status === 7 && pass) detailVisible.value = false
    else if (detailVisible.value && detail.value?.id === row.id) await openDetail(row)
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '审核失败')
    if (Number((e as { code?: number })?.code) === 409) {
      rejectVisible.value = false
      current.value = null
      await load()
    }
  } finally {
    reviewingId.value = ''
  }
}

function askReject(row: ReviewableJob) {
  if (reviewingId.value) return
  current.value = { ...row }
  rejectReason.value = ''
  rejectVisible.value = true
}

async function openDetail(row: { id: string }) {
  const request = ++detailSequence
  detailVisible.value = true; detailLoading.value = true; detailError.value = ''; detail.value = null
  try {
    const data = await api.jobDetail(row.id)
    if (request === detailSequence) detail.value = data
  } catch (error) {
    if (request === detailSequence) detailError.value = error instanceof Error ? error.message : '详情加载失败'
  } finally {
    if (request === detailSequence) detailLoading.value = false
  }
}

async function blockOwner() {
  if (!detail.value?.owner || blocking.value) return
  const jobId = detail.value.id, userId = detail.value.owner.id
  try {
    const { value } = await ElMessageBox.prompt('拉黑后该用户无法登录和操作，已发布岗位将暂停。请填写原因。', '拉黑发布者', { inputType: 'textarea', inputValidator: value => !!value?.trim() && value.trim().length <= 300 || '请填写1–300字的原因', confirmButtonText: '确认拉黑' })
    blocking.value = true
    await api.setUserStatus(userId, 1, value.trim())
    ElMessage.success('已拉黑发布者')
    await load()
    await openDetail({ id: jobId })
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error instanceof Error ? error.message : '操作失败')
  } finally { blocking.value = false }
}

async function confirmReject() {
  if (!current.value || reviewingId.value) return
  if (!rejectReason.value.trim()) {
    ElMessage.warning('请填写驳回原因')
    return
  }
  await review(current.value, false, rejectReason.value)
}

onMounted(() => { if (route.query.id) openDetail({ id: String(route.query.id) }); load(); api.content().then(data => { dictionaries.value = data.dictionaries || {} }).catch(() => {}) })
onBeforeUnmount(() => { sequence++; detailSequence++ })
</script>

<style scoped>
.reason { color: #909399; font-size: 12px; }
.job-details { margin: 20px 0; }
.full-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; margin: 12px 0 24px; }
.owner-action { margin-left: 12px; }
.detail-review { margin-top: 24px; }
.report-record { padding: 12px 0; border-bottom: 1px solid var(--el-border-color-lighter); }
</style>
