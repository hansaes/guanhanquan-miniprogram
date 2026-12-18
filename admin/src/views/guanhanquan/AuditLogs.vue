<template>
  <div class="page-card">
    <div class="heading"><h3 class="page-title">操作日志</h3><el-button :loading="loading" @click="load(1)">刷新</el-button></div>
    <el-alert v-if="error" :title="error" type="error" :closable="false"><el-button link @click="load()">重试</el-button></el-alert>
    <business-table export-name="操作日志" :export-columns="exportColumns" :data="rows" :loading="loading" :empty-text="error ? '加载失败' : '暂无操作日志'">
      <el-table-column prop="username" label="管理员" min-width="120" />
      <el-table-column label="操作内容" min-width="240"><template #default="{ row }">{{ describe(row) }}</template></el-table-column>
      <el-table-column prop="targetId" label="记录标识" min-width="160" show-overflow-tooltip />
      <el-table-column label="操作时间" min-width="180"><template #default="{ row }">{{ row.createdAt ? new Date(row.createdAt).toLocaleString('zh-CN') : '—' }}</template></el-table-column>
    </business-table>
    <el-pagination :current-page="page" :page-size="pageSize" :total="total" layout="total, prev, pager, next" class="pagination" @current-change="load" />
  </div>
</template>
<script setup>
import { onMounted } from 'vue'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { exportDate, describeAudit as describe } from '@/utils/table-export'
import { usePagedList } from '@/composables/usePagedList'
const exportColumns = [ ['记录ID','id'], ['管理员','username'], ['操作内容',row => describe(row)], ['记录标识','targetId'], ['操作时间',row => exportDate(row.createdAt)] ].map(([label, value]) => ({ label, value }))
const { rows, total, page, pageSize, loading, error, load } = usePagedList((paging) => api.auditLogs(paging))

onMounted(() => load())
</script>
<style scoped>
.heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 20px; }
.heading .page-title { margin: 0; }
.pagination { margin-top: 20px; max-width: 100%; overflow: auto; }
.el-alert { margin-bottom: 16px; }
</style>
