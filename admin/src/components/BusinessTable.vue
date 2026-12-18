<template>
  <div class="business-table">
    <div class="table-toolbar">
      <div class="table-selection" aria-live="polite">
        <span>已选 {{ selection.length }} 项</span>
        <el-button v-if="selection.length" link type="primary" :disabled="loading || exporting" @click="clearSelection">清空选择</el-button>
      </div>
      <div class="table-export-actions">
        <slot name="actions" />
        <el-button type="primary" plain :disabled="!selection.length || loading" :loading="exporting" @click="exportSelected">导出所选{{ selection.length ? `（${selection.length}）` : '' }}</el-button>
      </div>
    </div>
    <el-table ref="table" v-bind="$attrs" v-loading="loading" :data="data" :row-key="rowIdentity" @selection-change="onSelectionChange">
      <el-table-column type="selection" width="48" fixed="left" align="center" :reserve-selection="true" :selectable="() => !loading && !exporting" />
      <slot />
    </el-table>
  </div>
</template>

<script setup>
import { ref, watch, nextTick } from 'vue'
import { ElMessage } from 'element-plus'
import { rowIdentity, reconcileSelection, tableCsv, downloadCsv, exportFilename } from '@/utils/table-export'

defineOptions({ inheritAttrs: false })
const props = defineProps({
  data: { type: Array, default: () => [] },
  loading: Boolean,
  exportName: { type: String, required: true },
  exportColumns: { type: Array, default: () => [] },
  exporter: Function,
  paginated: { type: Boolean, default: true }
})
const table = ref(null), selection = ref([]), exporting = ref(false)
function onSelectionChange(rows) { selection.value = reconcileSelection(rows, props.data, props.paginated) }
function clearSelection() { table.value?.clearSelection(); selection.value = [] }
watch(() => props.data, async rows => {
  selection.value = reconcileSelection(selection.value, rows, props.paginated)
  await nextTick()
  // Complete datasets can remove records; paginated datasets retain other pages.
  if (!props.paginated) {
    for (const row of table.value?.getSelectionRows() || []) {
      if (!rows.some(current => rowIdentity(current) === rowIdentity(row))) table.value.toggleRowSelection(row, false)
    }
  }
})
async function exportSelected() {
  if (exporting.value || props.loading || !selection.value.length) return
  const rows = reconcileSelection(selection.value, props.data, props.paginated)
  exporting.value = true
  try {
    const result = props.exporter ? await props.exporter(rows) : {
      count: rows.length, filename: exportFilename(props.exportName), content: tableCsv(rows, props.exportColumns)
    }
    if (!result.count) { ElMessage.info('没有可导出的记录'); return }
    downloadCsv(result.content, result.filename)
    ElMessage.success('已导出 ' + result.count + ' 条记录')
  } catch (e) { ElMessage.error(e.message || '导出失败，请重试') }
  finally { exporting.value = false }
}
</script>
