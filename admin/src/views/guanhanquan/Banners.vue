<template>
  <div class="page-card">
    <h3 class="page-title">首页轮播图</h3>
    <el-button type="primary" style="margin-bottom: 16px" @click="open()">新增</el-button>
    <el-alert v-if="error" :title="error" type="error" :closable="false"><el-button link @click="load">重试</el-button></el-alert>

    <business-table export-name="轮播图" :export-columns="exportColumns" :paginated="false" :data="rows" :loading="loading" :empty-text="error ? '加载失败' : '暂无轮播图'" border stripe>
      <el-table-column label="预览" width="160">
        <template #default="{ row }">
          <el-image :src="row.imageUrl" style="width: 120px; height: 48px" fit="cover" />
        </template>
      </el-table-column>
      <el-table-column prop="title" label="标题" min-width="140" />
      <el-table-column prop="link" label="跳转链接" min-width="180" show-overflow-tooltip />
      <el-table-column prop="sort" label="排序" width="80" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" class-name="table-actions" width="160" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="open(row)">编辑</el-button>
          <el-button size="small" type="danger" :loading="deleting === row.id" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </business-table>

    <el-dialog v-model="visible" class="ghq-editor-dialog" :title="form.id ? '编辑轮播图' : '新增轮播图'" width="min(520px, 94vw)" :close-on-click-modal="!saving && !uploading" :close-on-press-escape="!saving && !uploading" :show-close="!saving && !uploading" destroy-on-close>
      <el-form label-width="90px" :disabled="saving">
        <el-form-item label="轮播图片" required>
          <ImageUpload v-model="form.imageUrl" dir="banners" :disabled="saving" @busy="uploading = $event" />
        </el-form-item>
        <el-form-item label="标题">
          <el-input v-model="form.title" maxlength="100" />
        </el-form-item>
        <el-form-item label="跳转链接">
          <el-input v-model="form.link" maxlength="500" placeholder="/pages/... 或留空" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sort" :min="0" :max="100000" :precision="0" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="form.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving || uploading" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="uploading" @click="save">保存</el-button>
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
import ImageUpload from '@/components/ImageUpload.vue'

const exportColumns = [ ['记录ID','id'], ['标题','title'], ['跳转链接','link'], ['排序','sort'], ['状态',row => row.enabled === false ? '停用' : '启用'] ].map(([label, value]) => ({ label, value }))
const rows = ref([])
const loading = ref(false)
const visible = ref(false)
const saving = ref(false), uploading = ref(false), error = ref(''), deleting = ref('')
const form = reactive({ id: '', imageUrl: '', title: '', link: '', sort: 0, enabled: true })

async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = await api.banners()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}

function open(row) {
  Object.assign(form, { id: '', imageUrl: '', title: '', link: '', sort: 0, enabled: true })
  if (row) for (const key of Object.keys(form)) form[key] = key === 'id' ? (row.id || row._id) : row[key]
  visible.value = true
}

async function save() {
  if (saving.value || uploading.value) return
  if (!form.imageUrl) {
    ElMessage.warning('请上传图片或填写图片地址')
    return
  }
  saving.value = true
  try {
    await api.saveBanner({ ...form })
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
  try { await ElMessageBox.confirm('确认删除该轮播图？', '提示', { type: 'warning' }) } catch { return }
  deleting.value = row.id || row._id
  try {
    await api.deleteBanner(row.id || row._id)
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
