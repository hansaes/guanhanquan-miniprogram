<template>
  <view class="page">
    <cu-custom is-back><template #content>我的发布</template></cu-custom>
    <auth-gate title="登录后管理岗位" target="/pages/employer/jobManage" @ready="load">
      <view class="tabs">
        <button
          role="button"
          v-for="tab in tabs"
          :key="tab.value"
          :aria-pressed="activeTab === tab.value"
          :class="['tab', { active: activeTab === tab.value }]"
          @tap="activeTab = tab.value"
        >
          <text>{{ tab.label }}</text>
          <text v-if="tab.count" class="count">{{ tab.count }}</text>
        </button>
      </view>

      <view class="list">
        <page-state v-if="loading || error" :loading="loading" :error="error" @retry="load" />
        <template v-else>
          <button v-if="walletError" role="button" class="cost-retry" @tap="load">
            费用加载失败，点击重试
          </button>
          <view class="item" v-for="job in filteredJobs" :key="job.id">
            <button role="button" class="head" @tap="viewJob(job)">
              <text class="title">{{ job.title }}</text>
              <text :class="['status', 's' + job.status]">{{ statusText(job.status) }}</text>
            </button>
            <view v-if="salaryText(job) || job.workArea || job.duration" class="meta">
              <text v-if="salaryText(job)">{{ salaryText(job) }}</text>
              <text v-if="job.workArea">{{ salaryText(job) ? '· ' : '' }}{{ job.workArea }}</text>
              <text v-if="job.duration">· {{ job.duration }}</text>
            </view>
            <view class="stats">
              <text>{{ job.viewCount }} 浏览</text>
              <text>{{ job.applyCount }} 报名</text>
              <text>{{ job.contactViewCount ?? 0 }} 人查看联系方式</text>
              <text>{{ fmt(job.createdAt) }}</text>
            </view>
            <text v-if="job.topOrder?.active" class="top-expiry">置顶至 {{ topDate(job.topOrder.expiresAt) }}</text>
            <view v-if="[0, 4].includes(job.status) && job.rejectReason" class="reason">
              <text class="reason-title">{{ job.status === 4 ? '未通过原因' : '删除申请未通过原因' }}</text>
              <text>{{ job.rejectReason }}</text>
            </view>
            <view class="actions">
              <button v-if="job.topOrder?.active || job.isTop" role="button" class="btn" :disabled="actionBusy" @tap="cancelTop(job)">取消置顶</button>
              <template v-if="job.status === 1">
                <button
                  v-if="!job.topOrder?.active && !job.isTop"
                  role="button"
                  class="btn primary"
                  :disabled="wallet.topCost === null || actionBusy"
                  @tap="promote(job)"
                >
                  置顶 {{ wallet.topCost ?? '—' }} 分/天
                </button>
                <button
                  role="button"
                  class="btn"
                  :disabled="wallet.refreshCost === null || actionBusy"
                  @tap="refresh(job)"
                >
                  刷新 {{ wallet.refreshCost ?? '—' }} 分
                </button>
                <button role="button" class="btn" :disabled="actionBusy" @tap="pause(job)">暂停</button>
                <button role="button" class="btn" @tap="applicants(job)">
                  报名 {{ job.applyCount }}
                </button>
              </template>
              <template v-else-if="job.status === 2">
                <button role="button" class="btn primary" @tap="resume(job)">恢复</button>
              </template>
              <button v-if="job.status !== 7" role="button" :disabled="actionBusy" :class="['btn', { primary: job.status === 4 }]" @tap="edit(job)">{{ job.status === 4 ? '修改并重新提交' : '编辑' }}</button>
              <button v-if="job.status !== 7" role="button" class="btn danger" :disabled="actionBusy" @tap="remove(job)">申请删除</button>
            </view>
          </view>
          <view v-if="!filteredJobs.length" class="empty">
            <page-state :empty-text="activeTab === 'all' ? '还没有发布岗位' : '暂无此状态的岗位'" />
            <button role="button" class="ui-button" @tap="publish">发布招工</button>
          </view>
        </template>
      </view>
    </auth-gate>
    <selection-sheet ref="topSheet" title="置顶帖子" compact>
      <view v-if="topJob" class="top-form">
        <text class="top-title">{{ topJob.title }}</text>
        <picker :range="topDayOptions" :value="selectedTopDays - 1" :disabled="actionBusy" @change="selectedTopDays = Number($event.detail.value) + 1">
          <view class="top-choice"><text>置顶天数</text><text>{{ selectedTopDays }} 天 <uni-icons type="bottom" size="16" /></text></view>
        </picker>
        <view class="top-choice"><text>{{ wallet.topCost }} 积分/天</text><text class="top-total">{{ selectedTopDays * wallet.topCost }} 积分</text></view>
        <text class="top-rule">按24小时计一天，已开始的天数不退，至少扣1天。提前取消退还剩余积分。</text>
        <button class="ui-button" :disabled="actionBusy || !topMaxDays" :loading="actionBusy" @tap="confirmTop">确认置顶</button>
      </view>
    </selection-sheet>
  </view>
</template>

<script>
import api from '@/api/index.js'
import { salaryText } from '@/utils/job'
import { session } from '@/utils/auth'
import SelectionSheet from '@/components/selection-sheet.vue'

const STATUS_TEXT = { 0: '待审核', 1: '招聘中', 2: '已暂停', 3: '已过期', 4: '已驳回', 6: '举报审核', 7: '删除审核' }

export default {
  components: { SelectionSheet },
  data() {
    return {
      jobs: [],
      session,
      loading: false,
      error: '',
      walletError: false,
      requestId: 0,
      actionBusy: false,
      activeTab: 'all',
      topJob: null, topOwner: '', selectedTopDays: 1,
      wallet: { topCost: null, refreshCost: null, topDays: null }
    }
  },
  computed: {
    topMaxDays() { return this.topJob ? Math.max(0, Math.min(this.wallet.topDays || 0, Math.floor((this.topJob.expireAt - Date.now()) / 86400000))) : 0 },
    topDayOptions() { return Array.from({ length: this.topMaxDays }, (_, i) => (i + 1) + ' 天') },
    tabs() {
      const count = (s) => this.jobs.filter((j) => j.status === s).length
      return [
        { label: '全部', value: 'all', count: this.jobs.length },
        { label: '待审核', value: 0, count: count(0) },
        { label: '招聘中', value: 1, count: count(1) },
        { label: '已暂停', value: 2, count: count(2) },
        { label: '已过期', value: 3, count: count(3) },
        { label: '已驳回', value: 4, count: count(4) },
        { label: '举报审核', value: 6, count: count(6) },
        { label: '删除审核', value: 7, count: count(7) }
      ]
    },
    filteredJobs() {
      if (this.activeTab === 'all') return this.jobs
      return this.jobs.filter((j) => j.status === this.activeTab)
    }
  },
  onShow() {
    if (session.authReady && session.userInfo?.id) this.load()
  },
  onUnload() {
    this.requestId++
  },
  methods: {
    salaryText,
    statusText(s) {
      return STATUS_TEXT[s] || '未知'
    },
    fmt(ts) {
      if (!ts) return ''
      const d = new Date(ts)
      return d.getMonth() + 1 + '-' + d.getDate()
    },
    topDate(ts) { const d = new Date(ts + 8 * 3600000); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` },
    async load() {
      const owner = session.userInfo?.id
      if (!owner) return
      const requestId = ++this.requestId
      this.loading = true
      this.error = ''
      this.walletError = false
      this.wallet = { topCost: null, refreshCost: null, topDays: null }
      try {
        const [res, wallet] = await Promise.allSettled([
          api.getEmployerJobs({ page: 1, pageSize: 50 }),
          api.getWallet()
        ])
        if (requestId !== this.requestId || owner !== session.userInfo?.id) return
        if (res.status === 'fulfilled') {
          this.jobs = res.value.data?.records || []
        } else {
          this.jobs = []
          this.error = '岗位加载失败，请重试'
        }
        const costs = wallet.status === 'fulfilled' ? wallet.value.data : null
        for (const key of ['topCost', 'refreshCost', 'topDays']) {
          const value = costs?.[key]
          if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
            this.wallet[key] = value
          } else {
            this.walletError = true
          }
        }
      } finally {
        if (requestId === this.requestId) this.loading = false
      }
    },
    viewJob(job) {
      uni.navigateTo({ url: '/pages/jobDetail/jobDetail?id=' + job.id })
    },
    applicants(job) {
      uni.navigateTo({ url: '/pages/employer/applicants/list?jobId=' + job.id })
    },
    edit(job) {
      const go = () => uni.navigateTo({ url: '/pages/employer/jobPost?id=' + job.id })
      if (job.topOrder?.active) uni.showModal({ title: '编辑帖子', content: '提交修改后重新审核，并结束本次置顶。至少计费1天，退还未开始天数的积分。', success: r => { if (r.confirm) go() } })
      else go()
    },
    publish() {
      uni.navigateTo({ url: '/pages/employer/jobPost' })
    },
    async setStatus(job, status) {
      try {
        await api.setJobStatus(job.id, status)
        uni.showToast({ title: status === 2 ? '已暂停' : '已恢复', icon: 'success' })
        this.load()
      } catch (e) {}
    },
    pause(job) {
      uni.showModal({
        title: '暂停岗位',
        content: '暂停后帖子隐藏，可随时恢复。正在置顶的帖子同时结束置顶，至少计费1天，退还未开始天数的积分。',
        success: (r) => {
          if (r.confirm) this.setStatus(job, 2)
        }
      })
    },
    resume(job) {
      uni.showModal({
        title: '恢复岗位',
        content: '恢复后岗位重新展示。',
        success: (r) => {
          if (r.confirm) this.setStatus(job, 1)
        }
      })
    },
    promote(job) {
      if (this.wallet.topCost === null || this.wallet.topDays === null || this.actionBusy || !session.userInfo?.id) return
      this.topJob = job; this.topOwner = session.userInfo.id; this.selectedTopDays = 1
      if (!this.topMaxDays) { uni.showToast({ title: '帖子有效期不足1天，请编辑后重新审核', icon: 'none' }); return }
      this.$refs.topSheet.open()
    },
    confirmTop() {
      if (!this.topJob || this.topOwner !== session.userInfo?.id || !this.topMaxDays) return
      const job = this.topJob, days = this.selectedTopDays, dailyCost = this.wallet.topCost
      this.confirmPaidAction(
        '确认扣除积分',
        `置顶 ${days} 天，扣除 ${days * dailyCost} 积分。提前取消至少计费1天，退还未开始天数的积分。`,
        () => api.topJob(job.id, { days, dailyCost }),
        result => { this.$refs.topSheet.close(); return `已置顶，扣除${result.data.cost}积分` }
      )
    },
    cancelTop(job) {
      const order = job.topOrder
      if (!order) return
      this.confirmPaidAction(
        '取消置顶',
        order.legacy ? '取消后恢复普通排序。本次为历史置顶，取消不退积分。' : `取消后恢复普通排序。已开始的天数不退，至少扣1天；预计退还 ${order.refund} 积分，以取消时结算为准。`,
        () => api.cancelTop(job.id, order.id),
        result => `已取消，退还${result.data.refund}积分`
      )
    },
    refresh(job) {
      if (this.wallet.refreshCost === null) return
      this.confirmPaidAction(
        '刷新岗位',
        `将消耗 ${this.wallet.refreshCost} 积分，把岗位排到更前，确认继续？`,
        () => api.refreshJob(job.id),
        '已刷新'
      )
    },
    confirmPaidAction(title, content, action, successTitle) {
      const owner = session.userInfo?.id
      if (!owner || this.actionBusy) return
      this.actionBusy = true
      uni.showModal({
        title,
        content,
        success: async (r) => {
          try {
            if (!r.confirm || owner !== session.userInfo?.id) return
            const result = await action()
            if (owner !== session.userInfo?.id) return
            uni.showToast({ title: typeof successTitle === 'function' ? successTitle(result) : successTitle, icon: 'none' })
            await this.load()
          } catch (e) {
            // 请求层统一展示业务错误。
          } finally {
            this.actionBusy = false
          }
        },
        fail: () => {
          this.actionBusy = false
        }
      })
    },
    remove(job) {
      uni.showModal({
        title: '申请删除岗位',
        content: '帖子立即隐藏，管理员审核后彻底删除；同时结束置顶，至少计费1天，退还未开始天数的积分。',
        confirmColor: '#e54d42',
        success: async (r) => {
          if (!r.confirm) return
          try {
            await api.deleteJob(job.id)
            uni.showToast({ title: '已隐藏，等待审核', icon: 'success' })
            this.load()
          } catch (e) {}
        }
      })
    }
  }
}
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  background: var(--canvas);
  padding-bottom: 40rpx;
}
.tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  background: #fff;
  padding: 12px 32rpx;
}
.tab {
  width: 100%;
  min-height: 44px;
  line-height: 1.4;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 4px;
  margin: 0;
  border-radius: 12px;
  background: var(--canvas);
  font-size: var(--font-small);
  color: var(--text);
}
.tab.active {
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 600;
}
.cost-retry {
  background: transparent;
  color: var(--primary);
  min-height: 44px;
  font-size: var(--font-small);
  margin-bottom: 12px;
}
.count {
  margin-left: 6rpx;
}
.list {
  padding: 32rpx;
}
.item {
  background: #fff;
  border-radius: 24rpx;
  padding: 26rpx;
  margin-bottom: 20rpx;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  background: transparent;
  padding: 0;
  margin: 0;
  line-height: 1.5;
  text-align: left;
}
.title {
  font-size: 16px;
  font-weight: 600;
  overflow-wrap: anywhere;
  color: var(--ink);
}
.status {
  font-size: var(--font-caption);
  padding: 4rpx 12rpx;
  border-radius: 8rpx;
  flex-shrink: 0;
}
.s0 {
  background: #fff7e6;
  color: #fa8c16;
}
.s1 {
  background: #f6ffed;
  color: #52c41a;
}
.s2 {
  background: var(--canvas);
  color: var(--muted);
}
.s3 {
  background: #f0f0f0;
  color: var(--muted);
}
.s4 {
  background: #fff1f0;
  color: #e54d42;
}
.meta {
  margin-top: 12rpx;
  font-size: var(--font-small);
  color: var(--muted);
}
.meta text {
  margin-right: 10rpx;
}
.stats {
  margin-top: 10rpx;
  display: flex;
  gap: 24rpx;
  font-size: var(--font-caption);
  color: var(--muted);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  margin-top: 18rpx;
}
.btn {
  margin: 0 12rpx 12rpx 0;
  font-size: var(--font-caption);
  padding: 0 20rpx;
  height: 44px;
  line-height: 44px;
  border-radius: 30rpx;
  background: var(--canvas);
  color: var(--text);
}
.btn::after {
  border: none;
}
.btn.primary {
  background: var(--primary);
  color: #fff;
}
.btn.danger {
  background: #fff1f0;
  color: #e54d42;
}
.reason {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  margin-top: 20rpx;
  padding: 20rpx 24rpx;
  border-left: 3px solid var(--danger);
  background: var(--canvas);
  font-size: var(--font-body);
  line-height: 1.6;
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.reason-title { color: var(--danger); font-weight: 600; }
.empty .ui-button {
  max-width: 260px;
  margin: 0 auto;
}
</style>
