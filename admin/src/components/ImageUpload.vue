<template>
  <div class="image-upload">
    <el-image v-if="modelValue" :src="modelValue" :preview-src-list="[modelValue]" preview-teleported fit="contain" class="preview">
      <template #error><span class="image-error">图片暂不可用，请重新上传或刷新列表</span></template>
    </el-image>
    <div class="actions">
      <el-upload action="#" accept="image/png,image/jpeg,image/webp" :show-file-list="false" :disabled="disabled || uploading" :before-upload="validate" :http-request="upload" :on-error="onError">
        <el-button :loading="uploading" :disabled="disabled" type="primary" plain>{{ modelValue ? '更换图片' : '上传图片' }}</el-button>
      </el-upload>
      <el-button v-if="modelValue" :disabled="disabled || uploading" @click="emit('update:modelValue', '')">移除</el-button>
    </div>
    <div class="hint">支持 PNG、JPEG、WebP，每张不超过 5 MB</div>
    <el-input :model-value="modelValue" :disabled="disabled || uploading" maxlength="2000" aria-label="图片地址" placeholder="也可填写 HTTPS 图片地址" @update:model-value="emit('update:modelValue', $event)" />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import api from '@/api/guanhanquan'

const props = defineProps({ modelValue: { type: String, default: '' }, dir: { type: String, default: 'admin' }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'busy'])
const uploading = ref(false)
function validate(file) {
  if (uploading.value || props.disabled) return false
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    ElMessage.warning('请选择 PNG、JPEG 或 WebP 图片')
    return false
  }
  if (!file.size || file.size > 5 * 1024 * 1024) {
    ElMessage.warning('图片需大于 0 字节且不超过 5 MB')
    return false
  }
  uploading.value = true
  emit('busy', true)
  return true
}
async function upload({ file }) {
  try {
    const result = await api.uploadImage(file, props.dir)
    emit('update:modelValue', result.url)
    ElMessage.success('图片已上传，保存后生效')
    return result
  } finally {
    uploading.value = false
    emit('busy', false)
  }
}
function onError(error) { ElMessage.error(error.message || '上传失败，请重试') }
</script>

<style scoped>
.image-upload { width: 100%; }
.preview { display: block; width: 100%; height: 140px; margin-bottom: 12px; border: 1px solid var(--el-border-color); border-radius: 6px; }
.image-error { color: var(--el-text-color-secondary); font-size: 13px; padding: 12px; }
.actions { display: flex; align-items: center; gap: 12px; }
.hint { color: var(--el-text-color-secondary); font-size: 12px; margin: 6px 0; }
</style>
