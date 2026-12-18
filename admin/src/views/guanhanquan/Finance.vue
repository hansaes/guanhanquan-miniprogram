<template>
  <div class="finance-page">
    <header class="finance-heading"><h2>积分记录</h2><el-button :loading="loading" @click="load">刷新</el-button></header>
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false"><el-button link @click="load">重新加载</el-button></el-alert>
    <div class="finance-summary" v-loading="loading">
      <el-card shadow="never" class="metric-card">
        <div class="metric-head"><span>累计消耗积分</span><span class="metric-icon orange"><PointsIcon /></span></div>
        <strong>{{ data ? number(data.pointsConsumed) : '—' }}<small>积分</small></strong>
      </el-card>
      <el-card shadow="never" class="metric-card">
        <div class="metric-head"><span>流水总数</span><span class="metric-icon blue"><RecordsIcon /></span></div>
        <strong>{{ data ? number(data.total) : '—' }}<small>笔</small></strong>
      </el-card>
      <el-card shadow="never" class="business-card">
        <h3>积分消耗分布</h3>
        <div v-for="item in data?.byBusiness || []" :key="item.name" class="business-row">
          <span>{{ item.name }}</span><el-progress :percentage="percentage(item.amount)" :show-text="false" :stroke-width="8" /><b>{{ number(item.amount) }}<small>积分</small></b>
        </div>
        <el-empty v-if="data && !data.byBusiness.length" description="暂无消耗" :image-size="48" />
      </el-card>
    </div>
    <div class="page-card">
      <h3 class="page-title">积分流水</h3>
      <business-table export-name="积分流水" :export-columns="exportColumns" :data="rows" :loading="loading" stripe>
        <el-table-column prop="nickname" label="用户" min-width="120" />
        <el-table-column label="类型" width="100"><template #default="{ row }"><el-tag :type="row.amount > 0 ? 'success' : 'warning'">{{ row.amount > 0 ? '积分增加' : '积分消耗' }}</el-tag></template></el-table-column>
        <el-table-column prop="businessType" label="用途" width="160" />
        <el-table-column label="变动" width="100" align="right"><template #default="{ row }"><b :class="row.amount > 0 ? 'positive' : 'negative'">{{ signed(row.amount) }}</b></template></el-table-column>
        <el-table-column label="关联内容" min-width="220"><template #default="{ row }"><el-button link type="primary" class="record-link" @click="showDetail(row.id)">{{ row.remark || row.businessType }}</el-button></template></el-table-column>
        <el-table-column label="时间" width="180"><template #default="{ row }">{{ fmt(row.createdAt) }}</template></el-table-column>
        <el-table-column label="操作" class-name="table-actions" width="80" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="showDetail(row.id)">详情</el-button></template></el-table-column>
      </business-table>
      <el-pagination v-model:current-page="query.page" :page-size="query.pageSize" :total="data?.total || 0" layout="total, prev, pager, next" @current-change="load" />
    </div>
    <el-drawer v-model="detailVisible" title="积分流水详情" size="720px" @closed="closeDetail">
      <el-skeleton v-if="detailLoading" :rows="8" animated />
      <el-alert v-else-if="detailError" :title="detailError" type="error" show-icon :closable="false"><el-button link @click="showDetail(detailId)">重试</el-button></el-alert>
      <template v-else-if="detail">
        <div class="detail-amount" :class="detail.amount > 0 ? 'positive' : 'negative'">{{ signed(detail.amount) }}<small>积分</small></div>
        <p class="detail-purpose">{{ detail.description }}</p>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="用户">{{ detail.user?.nickname || '用户已注销' }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.user" label="用户编号">{{ detail.user.id }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.user?.phone" label="用户手机">{{ detail.user.phone }}</el-descriptions-item>
          <el-descriptions-item label="用途">{{ detail.businessType }}</el-descriptions-item>
          <el-descriptions-item label="时间">{{ fmt(detail.createdAt) }}</el-descriptions-item>
          <el-descriptions-item label="流水编号">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.businessId" label="业务编号">{{ detail.businessId }}</el-descriptions-item>
          <el-descriptions-item label="备注">{{ detail.remark || '—' }}</el-descriptions-item>
        </el-descriptions>
        <el-alert v-if="detail.relatedMissing" class="related-notice" :title="detail.snapshot ? '关联内容已删除，以下保留历史内容' : '关联内容已删除，原流水备注已保留'" type="info" show-icon :closable="false" />
        <el-tabs v-if="detail.snapshot || detail.current" v-model="detailTab" class="related-tabs">
          <el-tab-pane v-if="detail.snapshot" :label="detail.snapshot.source === 'deletion' ? '删除前内容' : '发生时内容'" name="snapshot" />
          <el-tab-pane v-if="detail.current" label="当前内容" name="current" />
        </el-tabs>
        <section v-if="related" class="related-content">
          <h3>{{ related.title || '关联详情' }}</h3>
          <el-descriptions :column="1" border>
            <el-descriptions-item v-for="field in related.fields" :key="field.label" :label="field.label"><span class="field-value">{{ field.value }}</span></el-descriptions-item>
          </el-descriptions>
        </section>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, computed, onMounted, onBeforeUnmount } from 'vue'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { exportDate } from '@/utils/table-export'
import PointsIcon from '~icons/ri/coin-line'
import RecordsIcon from '~icons/ri/file-list-3-line'
import type { FinanceRecord, FinanceResult } from '../../../../contracts/architecture-v1'

const exportColumns = [ ['记录ID','id'], ['用户','nickname'], ['类型',row => row.amount > 0 ? '积分增加' : '积分消耗'], ['用途','businessType'], ['变动','amount'], ['关联内容','remark'], ['时间',row => exportDate(row.createdAt)] ].map(([label, value]) => ({ label, value }))
const rows = ref<FinanceRecord[]>([]), loading = ref(false), error = ref('')
const data = ref<FinanceResult | null>(null)
const query = reactive({ page: 1, pageSize: 20, asset: 'points' })
const detailVisible = ref(false), detailLoading = ref(false), detailError = ref(''), detailId = ref(''), detailTab = ref('current')
const detail = ref<any>(null)
const related = computed(() => detail.value?.[detailTab.value])
let sequence = 0, detailSequence = 0
const number = (value: number) => value.toLocaleString('zh-CN')
const signed = (value: number) => (value > 0 ? '+' : '') + number(value)
const fmt = (ts: number) => ts ? new Date(ts).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—'
function percentage(amount: number) { return Math.round(amount / Math.max(1, data.value?.pointsConsumed || 0) * 100) }
async function load() {
  const request = ++sequence
  loading.value = true; error.value = ''
  try {
    const result: FinanceResult = await api.finance(query)
    if (request !== sequence) return
    rows.value = result.records; data.value = result
  } catch (e) { if (request === sequence) error.value = e instanceof Error ? e.message : '加载失败' }
  finally { if (request === sequence) loading.value = false }
}
async function showDetail(id: string) {
  const request = ++detailSequence
  detailId.value = id; detailVisible.value = true; detailLoading.value = true; detailError.value = ''; detail.value = null
  try {
    const result = await api.financeDetail(id)
    if (request !== detailSequence) return
    detail.value = result; detailTab.value = result.snapshot ? 'snapshot' : 'current'
  } catch (e) { if (request === detailSequence) detailError.value = e instanceof Error ? e.message : '详情加载失败' }
  finally { if (request === detailSequence) detailLoading.value = false }
}
function closeDetail() { detailSequence++; detail.value = null }
onMounted(load)
onBeforeUnmount(() => { sequence++; detailSequence++ })
</script>
<style scoped>
.finance-page { display: grid; gap: 20px; }
.finance-heading { display: flex; justify-content: space-between; align-items: center; }
h2 { font-size: 22px; font-weight: 600; }
h3 { font-size: 16px; font-weight: 600; margin: 0 0 20px; }
.finance-summary { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(180px, 1fr) minmax(300px, 2fr); gap: 20px; align-items: stretch; }
.el-card { border-radius: 10px; }
.metric-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; color: var(--el-text-color-regular); }
.metric-icon { width: 42px; height: 42px; display: grid; place-items: center; border-radius: 12px; font-size: 22px; }
.orange { background: var(--el-color-warning-light-9); color: var(--el-color-warning); }
.blue { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.metric-card strong { display: block; margin-top: 22px; font-size: 34px; font-weight: 600; font-variant-numeric: tabular-nums; }
small { font-size: 13px; font-weight: 400; color: var(--el-text-color-secondary); margin-left: 8px; }
.business-row { display: grid; grid-template-columns: minmax(90px, 1.2fr) minmax(50px, 1fr) auto; align-items: center; gap: 14px; margin-top: 14px; font-size: 14px; }
.business-row b { font-weight: 500; font-variant-numeric: tabular-nums; }
.positive { color: var(--el-color-success); }
.negative { color: var(--el-color-warning-dark-2); }
.record-link { white-space: normal; text-align: left; height: auto; line-height: 1.6; }
.el-pagination { margin-top: 20px; }
.detail-amount { font-size: 32px; font-weight: 600; }
.detail-purpose { color: var(--el-text-color-secondary); margin: 8px 0 24px; }
.related-tabs, .related-notice { margin-top: 24px; }
.field-value { white-space: pre-wrap; overflow-wrap: anywhere; }
:deep(.el-descriptions__label) { width: 112px; }
@media (max-width: 1200px) { .finance-summary { grid-template-columns: 1fr 1fr; } .business-card { grid-column: 1 / -1; } }
@media (max-width: 600px) { .finance-summary { grid-template-columns: 1fr; } .business-card { grid-column: auto; } .business-row { grid-template-columns: 1fr 1fr auto; } }
</style>
