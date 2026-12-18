<template>
  <view class="page">
    <cu-custom bgColor="bg-white" isBack><template #content>我的积分</template></cu-custom>
    <debug-notice />

    <auth-gate title="登录后查看账户" target="/pages/wallet/index" @ready="load">
      <view class="points-card" :aria-busy="loading">
        <view class="item">
          <text class="num">{{ info ? info.points : '—' }}</text>
          <text class="label">积分</text>
        </view>
      </view>

      <page-state
        v-if="err || (!info && loading)"
        :loading="loading && !info"
        :error="err"
        @retry="load"
      />

      <view class="card">
        <view class="section-title">最近积分流水</view>
        <page-state
          v-if="recordsLoading || recordsError"
          :loading="recordsLoading"
          :error="recordsError"
          @retry="load"
        />
        <view v-for="r in records" v-else :key="r.id" class="record">
          <view class="record-detail">
            <text class="biz">{{ r.businessType || '其他' }}</text>
            <text v-if="r.remark && r.remark !== r.businessType" class="remark">{{ r.remark }}</text>
            <text class="time">{{ formatRecordTime(r.createdAt) }}</text>
          </view>
          <text class="amount" :class="r.amount >= 0 ? 'plus' : 'minus'"
            >{{ r.amount > 0 ? '+' : '' }}{{ r.amount }}</text
          >
        </view>
        <view v-if="!recordsLoading && !recordsError && !records.length" class="empty"
          >暂无积分流水</view
        >
      </view>
    </auth-gate>
  </view>
</template>

<script>
import api from '@/api/index.js'
import { session } from '@/utils/auth'
export default {
  data() {
    return {
      err: '',
      info: null,
      loading: true,
      recordsLoading: true,
      recordsError: '',
      requestId: 0,
      walletOwner: '',
      records: []
    }
  },
  methods: {
    async load() {
      const owner = session.userInfo?.id
      if (!owner) return
      if (this.walletOwner !== owner) {
        this.info = null
        this.records = []
        this.walletOwner = owner
      }
      const requestId = ++this.requestId
      this.loading = true
      this.recordsLoading = true
      this.err = ''
      this.recordsError = ''
      const [wallet, records] = await Promise.allSettled([
        api.getWallet(),
        api.getWalletRecords({ page: 1, pageSize: 30 })
      ])
      if (requestId !== this.requestId || owner !== session.userInfo?.id) return
      if (wallet.status === 'fulfilled') this.info = wallet.value.data
      else this.err = '账户加载失败，请重试'
      if (records.status === 'fulfilled') this.records = records.value.data?.records || []
      else this.recordsError = '积分流水加载失败，请重试'
      this.loading = false
      this.recordsLoading = false
    },

    formatRecordTime(value) {
      if (value === undefined || value === null || value === '') return '—'
      const timestamp = new Date(value).getTime()
      if (!Number.isFinite(timestamp)) return '—'
      // 与签到自然日一致，流水统一显示北京时间。
      const date = new Date(timestamp + 8 * 3600 * 1000)
      const pad = number => String(number).padStart(2, '0')
      return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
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
.points-card {
  background: var(--primary);
  margin: 24rpx 32rpx;
  border-radius: 28rpx;
  display: flex;
  padding: 28rpx;
}
.item {
  flex: 1;
  min-width: 0;
  padding: 0 12px;
  display: flex;
  align-items: baseline;
  gap: 12rpx;
  color: #fff;
}
.num {
  font-size: var(--font-display);
  font-weight: 700;
  display: block;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.label {
  font-size: var(--font-caption);
  opacity: 0.8;
}
.card {
  background: #fff;
  margin: 0 32rpx 24rpx;
  border-radius: 24rpx;
  padding: 28rpx;
}
.section-title {
  font-size: var(--font-control);
  font-weight: 600;
  margin-bottom: 16rpx;
}
.record {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
}
.record:last-child {
  border-bottom: 0;
}
.record-detail {
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.biz {
  font-size: var(--font-body);
  display: block;
}
.remark,
.time {
  display: block;
  font-size: var(--font-caption);
  color: var(--muted);
}
.amount {
  flex-shrink: 0;
  font-size: var(--font-control);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.plus {
  color: var(--success);
}
.minus {
  color: var(--danger);
}
.empty {
  text-align: center;
  color: var(--muted);
  font-size: var(--font-small);
  padding: 30rpx 0;
}
</style>
