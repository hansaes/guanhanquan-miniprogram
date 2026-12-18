<template>
  <div class="page-card">
    <h3 class="page-title">用户管理</h3>
    <el-form inline>
      <el-form-item label="关键词">
        <el-input v-model="query.keyword" placeholder="昵称、手机号或微信号" clearable style="width: 240px" @keyup.enter="search" />
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="query.status" clearable placeholder="全部" style="width: 140px" @change="search">
          <el-option label="正常" :value="0" /><el-option label="已拉黑" :value="1" />
        </el-select>
      </el-form-item>
      <el-button type="primary" @click="search">查询</el-button>
    </el-form>

    <business-table :data="rows" :loading="loading" export-name="用户" :exporter="exportSelectedUsers" border stripe>
      <template #actions><el-button :loading="exporting" :disabled="loading || exporting || !total" @click="exportUsers">导出筛选结果</el-button></template>
      <el-table-column prop="nickname" label="昵称" min-width="120" />
      <el-table-column prop="phone" label="手机号" width="130" />
      <el-table-column label="工种" min-width="150"><template #default="{ row }">{{ row.jobTypeNames?.join('、') || '未填写' }}</template></el-table-column>
      <el-table-column label="出生年月" width="110"><template #default="{ row }">{{ row.birthMonth || '未填写' }}</template></el-table-column>
      <el-table-column label="年龄" width="80"><template #default="{ row }">{{ row.age ? row.age + '岁' : '未填写' }}</template></el-table-column>
      <el-table-column label="微信号" min-width="170"><template #default="{ row }">{{ row.wechat || '未填写' }}</template></el-table-column>
      <el-table-column label="小程序权限" width="120"><template #default="{ row }"><el-tag v-if="row.isMiniAdmin" type="warning">管理员</el-tag><span v-else>普通用户</span></template></el-table-column>
      <el-table-column label="认证" width="160">
        <template #default="{ row }">
          <el-tag size="small" style="margin-left: 6px" :type="row.enterpriseStatus === 1 ? 'success' : (row.enterpriseStatus === 0 ? 'warning' : 'info')">
            企业{{ ['待审', '已过', '驳回'][row.enterpriseStatus] || '未提交' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="points" label="积分" width="80" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.status === 1 ? 'danger' : 'success'">{{ row.status === 1 ? '已拉黑' : '正常' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="注册时间" width="170">
        <template #default="{ row }">{{ fmt(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="280" fixed="right" class-name="table-actions">
        <template #default="{ row }">
          <el-button size="small" @click="openDetail(row)">详情</el-button>
          <el-button size="small" :disabled="!!permissionId || row.status === 1" :loading="permissionId === row.id" @click="setPermission(row)">{{ row.isMiniAdmin ? '取消管理员' : '设为管理员' }}</el-button>
          <el-button size="small" :type="row.status === 1 ? 'success' : 'danger'" :disabled="!!changingId" :loading="changingId === row.id" @click="toggle(row)">
            {{ row.status === 1 ? '解除拉黑' : '拉黑' }}
          </el-button>
        </template>
      </el-table-column>
    </business-table>

    <el-pagination v-model:current-page="query.page" :page-size="query.pageSize" :total="total"
      layout="total, prev, pager, next" style="margin-top: 16px" @current-change="load" />

    <el-drawer v-model="detailVisible" title="用户详情" size="min(720px, 95vw)">
      <div v-loading="detailLoading">
      <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" />
      <div v-if="detail" class="detail">
        <p><b>用户 ID：</b>{{ detail.id }}</p>
        <p><b>昵称：</b>{{ detail.nickname }}</p>
        <p><b>手机号：</b>{{ detail.phone }}</p>
        <p><b>工种：</b>{{ detail.jobTypeNames?.join('、') || '未填写' }}</p>
        <p><b>出生年月：</b>{{ detail.birthMonth || '未填写' }}</p>
        <p><b>小程序权限：</b>{{ detail.isMiniAdmin ? '管理员' : '普通用户' }} <el-button size="small" :disabled="!!permissionId || detail.status === 1" :loading="permissionId === detail.id" @click="setPermission(detail)">{{ detail.isMiniAdmin ? '取消管理员' : '设为管理员' }}</el-button></p>
        <p><b>年龄：</b>{{ detail.age ? detail.age + '岁' : '未填写' }}</p>
        <p class="full-text"><b>微信号：</b>{{ detail.wechat || '未填写' }}</p>
        <p><b>积分：</b>{{ detail.points }}</p>
        <p><b>地区：</b>{{ detail.city || '未填写' }}</p>
        <p class="full-text"><b>个人介绍：</b>{{ detail.intro || '未填写' }}</p>
        <p><b>状态：</b>{{ detail.status === 1 ? '已拉黑' : '正常' }}</p>
        <p v-if="detail.banReason"><b>拉黑原因：</b>{{ detail.banReason }}（{{ fmt(detail.bannedAt) }}）</p>
        <el-button :type="detail.status === 1 ? 'success' : 'danger'" :disabled="!!changingId" @click="toggle(detail)">{{ detail.status === 1 ? '解除拉黑' : '拉黑用户' }}</el-button>
        <p><b>企业：</b>{{ detail.enterprise && detail.enterprise.companyName || '未提交' }}</p>
        <p><b>注册 / 最近活跃：</b>{{ fmt(detail.createdAt) }} / {{ fmt(detail.lastLoginAt) }}</p>
        <p><b>发布岗位 / 报名：</b>{{ detail.counts.jobs }} / {{ detail.counts.applications }}</p>
        <h4>最近发布的岗位</h4>
        <el-table :data="detail.jobs" size="small" border>
          <el-table-column prop="title" label="岗位" min-width="100" />
          <el-table-column prop="workArea" label="地区" min-width="120" />
          <el-table-column label="状态" width="100"><template #default="{ row }">{{ jobStatus(row.status) }}</template></el-table-column>
          <el-table-column prop="intro" label="招工介绍" min-width="180" show-overflow-tooltip />
        </el-table>
        <h4>最近报名</h4>
        <el-table :data="detail.applications" size="small" border>
          <el-table-column prop="jobTitle" label="岗位" min-width="120" />
          <el-table-column label="状态" width="100"><template #default="{ row }">{{ applicationStatus(row.status) }}</template></el-table-column>
          <el-table-column prop="coverLetter" label="报名留言" min-width="180" />
        </el-table>
        <h4>最近流水</h4>
        <el-table :data="detail.wallet" size="small" border>
          <el-table-column prop="businessType" label="业务" width="110" />
          <el-table-column prop="amount" label="变动" width="80" />
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ fmt(row.createdAt) }}</template>
          </el-table-column>
        </el-table>
      </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup>
import { reactive, ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api from '@/api/guanhanquan'
import BusinessTable from '@/components/BusinessTable.vue'
import { downloadCsv } from '@/utils/table-export'

const rows = ref([])
const total = ref(0)
const loading = ref(false)
const exporting = ref(false)
const appliedFilters = ref({ keyword: '', status: '' })
const query = reactive({ keyword: '', status: '', page: 1, pageSize: 20 })
const exportSelectedUsers = rows => api.exportUsers({ ids: rows.map(row => row.id) })
const permissionId = ref('')
async function setPermission(user) {
  if (permissionId.value) return
  const enabled = !user.isMiniAdmin
  try {
    await ElMessageBox.confirm(enabled ? '该用户将能在小程序编辑他人帖子，并设置帖子联系方式免费查看。确认授予权限？' : '取消后，该用户将不能再管理他人的帖子或设置免费查看。确认取消？', enabled ? '设为小程序管理员' : '取消管理员', { type: 'warning', confirmButtonText: '确认' })
    permissionId.value = user.id
    await api.setMiniAdmin(user.id, enabled)
    if (detail.value?.id === user.id) detail.value.isMiniAdmin = enabled
    ElMessage.success(enabled ? '已设为小程序管理员' : '已取消管理员')
    await load()
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(e.message || '设置失败，请重试')
  } finally { permissionId.value = '' }
}
const detailVisible = ref(false)
const detail = ref(null)
const detailLoading = ref(false), detailError = ref(''), changingId = ref('')
let detailSequence = 0
let listSequence = 0
const jobStatus = status => ({ 0: '待审核', 1: '招聘中', 2: '已暂停', 3: '已过期', 4: '已驳回', 5: '已删除' }[status] || '未知')
const applicationStatus = status => ({ pending: '待处理', accepted: '已录用', rejected: '已拒绝', cancelled: '已取消' }[status] || status)
const fmt = (ts) => (ts ? new Date(ts).toLocaleString('zh-CN') : '-')

function search() { query.page = 1; return load(true) }
async function load(applyFilters = false) {
  const request = ++listSequence
  const filters = applyFilters === true ? { keyword: query.keyword.trim(), status: query.status } : appliedFilters.value
  const params = { ...filters, page: query.page, pageSize: query.pageSize }
  loading.value = true
  try {
    const data = await api.users(params)
    if (request !== listSequence) return
    rows.value = data.records
    total.value = data.total
    appliedFilters.value = { keyword: params.keyword, status: params.status }
  } catch (e) {
    if (request === listSequence) ElMessage.error(e.message)
  } finally {
    if (request === listSequence) loading.value = false
  }
}

async function exportUsers() {
  if (exporting.value || loading.value || !total.value) return
  exporting.value = true
  try {
    const data = await api.exportUsers({ ...appliedFilters.value })
    if (!data.count) { ElMessage.info('没有可导出的用户'); return }
    downloadCsv(data.content, data.filename)
    ElMessage.success('已导出 ' + data.count + ' 位用户')
  } catch (e) { ElMessage.error(e.message || '导出失败，请重试') }
  finally { exporting.value = false }
}

async function openDetail(row) {
  const request = ++detailSequence
  detailVisible.value = true; detailLoading.value = true; detailError.value = ''; detail.value = null
  try {
    const data = await api.userDetail(row.id)
    if (request === detailSequence) detail.value = data
  } catch (e) {
    if (request === detailSequence) detailError.value = e.message || '详情加载失败'
  } finally { if (request === detailSequence) detailLoading.value = false }
}

async function toggle(row) {
  if (changingId.value) return
  const next = row.status === 1 ? 0 : 1
  try {
    let reason = ''
    if (next === 1) {
      const result = await ElMessageBox.prompt('拉黑后无法登录和操作，已发布岗位将暂停。请填写原因。', '拉黑用户', { inputType: 'textarea', inputValidator: value => !!value?.trim() && value.trim().length <= 300 || '请填写1–300字的原因', confirmButtonText: '确认拉黑' })
      reason = result.value.trim()
    } else await ElMessageBox.confirm('确认解除拉黑？该用户将恢复账号访问，岗位保持暂停状态。', '解除拉黑', { type: 'warning' })
    changingId.value = row.id
    await api.setUserStatus(row.id, next, reason)
    ElMessage.success('操作成功')
    await load()
    if (detailVisible.value && detail.value?.id === row.id) await openDetail(row)
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') ElMessage.error(e.message || '操作失败')
  } finally { changingId.value = '' }
}

onMounted(load)
</script>

<style scoped>
.detail p { margin: 6px 0; color: #606266; font-size: 13px; }
.detail h4 { margin: 16px 0 8px; }
.full-text { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
