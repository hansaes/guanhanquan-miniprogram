<template>
  <div class="page-card">
    <h3 class="page-title">平台公告</h3>
    <el-button type="primary" style="margin-bottom: 16px" @click="open()">新增公告</el-button>
    <el-alert v-if="error" :title="error" type="error" :closable="false"><el-button link @click="load">重试</el-button></el-alert>

    <business-table export-name="公告" :export-columns="exportColumns" :paginated="false" :data="rows" :loading="loading" :empty-text="error ? '加载失败' : '暂无公告'" border stripe>
      <el-table-column prop="title" label="标题" min-width="180" />
      <el-table-column prop="content" label="内容" min-width="260" show-overflow-tooltip />
      <el-table-column label="置顶" width="80">
        <template #default="{ row }">
          <el-tag v-if="row.pinned" type="warning">置顶</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="发布时间" width="170">
        <template #default="{ row }">{{ fmt(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" class-name="table-actions" width="150" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="open(row)">编辑</el-button>
          <el-button size="small" type="danger" :loading="deleting === row.id" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </business-table>

    <el-dialog v-model="visible" class="ghq-editor-dialog" :title="form.id ? '编辑公告' : '新增公告'" width="min(520px, 94vw)" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving">
      <el-form label-width="80px" :disabled="saving">
        <el-form-item label="标题">
          <el-input v-model="form.title" maxlength="50" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="form.content" type="textarea" :rows="5" maxlength="2000" show-word-limit />
        </el-form-item>
        <el-form-item label="置顶">
          <el-switch v-model="form.pinned" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="form.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { reactive, ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { exportDate } from '@/utils/table-export'

const exportColumns = [ ['记录ID','id'], ['标题','title'], ['内容','content'], ['置顶',row => row.pinned ? '是' : '否'], ['状态',row => row.enabled === false ? '停用' : '启用'], ['发布时间',row => exportDate(row.createdAt)] ].map(([label, value]) => ({ label, value }))
const rows = ref([])
const loading = ref(false)
const visible = ref(false)
const saving = ref(false), error = ref(''), deleting = ref('')
const form = reactive({ id: '', title: '', content: '', pinned: false, enabled: true })
const fmt = (ts) => (ts ? new Date(ts).toLocaleString('zh-CN') : '-')

async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = await api.announcements()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}

function open(row) {
  Object.assign(form, { id: '', title: '', content: '', pinned: false, enabled: true })
  if (row) for (const key of Object.keys(form)) form[key] = key === 'id' ? (row.id || row._id) : row[key]
  visible.value = true
}

async function save() {
  if (saving.value) return
  if (!form.title.trim() || !form.content.trim()) {
    ElMessage.warning('请填写标题和内容')
    return
  }
  saving.value = true
  try {
    await api.saveAnnouncement({ ...form })
    visible.value = false
    ElMessage.success('已保存')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    saving.value = false
  }
}

async function remove(row) {
  if (deleting.value) return
  try { await ElMessageBox.confirm('删除后小程序不再展示，确认？', '提示', { type: 'warning' }) } catch { return }
  deleting.value = row.id || row._id
  try {
    await api.deleteAnnouncement(row.id || row._id)
    ElMessage.success('已删除')
    await load()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    deleting.value = ''
  }
}

onMounted(load)
</script>
