<template>
  <view class="page">
    <cu-custom bgColor="bg-white" isBack>
      <template #content>工人简历</template>
    </cu-custom>

    <view v-if="worker" class="content">
      <view class="card head">
        <view class="avatar ui-avatar">
          <image v-if="worker.avatar" :src="worker.avatar" mode="aspectFill" />
          <uni-icons v-else type="person-filled" size="36" color="#7c94bd" />
        </view>
        <view class="head-info">
          <view class="name-row">
            <text class="name">{{ worker.name }}</text>
            <text v-if="worker.certificateInfo" class="verified">持证</text>
          </view>
          <text class="sub">{{ worker.workExperience }}经验 · {{ worker.availableTime }}到岗</text>
        </view>
      </view>

      <view class="card">
        <view class="section-title">技能</view>
        <view class="tags">
          <text class="tag" v-for="(t, i) in worker.jobTypes" :key="i">{{ t }}</text>
        </view>
        <view class="row"><text class="label">证书</text><text class="value">{{ worker.certificateInfo || '未填写' }}</text></view>
        <view class="row"><text class="label">技术</text><text class="value">{{ worker.techDescription || '未填写' }}</text></view>
      </view>

      <view class="card">
        <view class="section-title">求职意向</view>
        <view class="row"><text class="label">期望地区</text><text class="value">{{ worker.expectArea || '不限' }}</text></view>
        <view class="row"><text class="label">期望薪资</text><text class="value">{{ worker.expectSalary || '面议' }}</text></view>
        <view class="row"><text class="label">联系方式</text><text class="value phone">{{ worker.contactPhone || '登录后可见' }}</text></view>
      </view>

      <view class="card" v-if="reviews.length">
        <view class="section-title">雇主评价（{{ average }} 分）</view>
        <view class="review" v-for="(r, i) in reviews" :key="i">
          <view class="review-head">
            <text class="reviewer">{{ r.fromName || '雇主' }}</text>
            <text class="rating">{{ r.rating }} 星</text>
          </view>
          <text class="review-content">{{ r.content }}</text>
        </view>
      </view>

      <view class="card empty" v-if="!reviews.length">
        <text>暂无评价</text>
      </view>
    </view>

    <view v-if="!worker && !loading" class="empty-page">简历不存在或已关闭</view>

    <view class="bottom-bar" v-if="worker">
      <button role="button" class="primary" :disabled="contacting || !worker.contactAvailable" :loading="contacting" @tap="contactWorker">{{ !worker.contactAvailable ? '暂未开放联系方式' : worker.contactUnlocked ? '拨打电话' : '查看电话 · ' + worker.unlockCost + '积分' }}</button>
    </view>
  </view>
</template>

<script>
import api from '@/api/index.js'
import { contactWorker as unlockWorker } from '@/utils/worker-contact'

export default {
  data() {
    return { id: '', worker: null, reviews: [], loading: false, average: 0, contacting: false }
  },
  onLoad(options) {
    this.id = options.id || ''
    if (this.id) this.load()
  },
  methods: {
    async load() {
      this.loading = true
      try {
        const res = await api.getWorkerDetail(this.id)
        this.worker = res.data
        this.loadReviews()
      } catch (e) {
        this.worker = null
      } finally {
        this.loading = false
      }
    },
    async loadReviews() {
      try {
        const res = await api.getReviewsForWorker(this.id)
        this.reviews = res.data.records || []
        this.average = res.data.average || 0
      } catch (e) {
        this.reviews = []
      }
    },
    async contactWorker() {
      if (this.contacting) return
      this.contacting = true
      try {
        const contact = await unlockWorker(this.worker)
        if (contact) Object.assign(this.worker, contact)
      } catch (e) { /* 请求层展示错误 */ }
      finally { this.contacting = false }
    }
  }
}
</script>

<style lang="scss" scoped>
.page { min-height: 100vh; background: var(--canvas); padding-bottom: 140rpx; }
.content { padding: 20rpx; }
.card { background: #fff; border-radius: 24rpx; padding: 28rpx; margin-bottom: 20rpx; }
.head { display: flex; align-items: center; }
.avatar { width: 120rpx; height: 120rpx; border-radius: 50%; margin-right: 24rpx; }
.name-row { display: flex; align-items: center; }
.name { font-size: var(--font-title); font-weight: 600; }
.verified { margin-left: 12rpx; font-size: var(--font-caption); color: #52c41a; border: 1rpx solid #52c41a; border-radius: 4rpx; padding: 0 8rpx; }
.sub { display: block; margin-top: 8rpx; font-size: var(--font-caption); color: var(--muted); }
.section-title { font-size: var(--font-control); font-weight: 600; margin-bottom: 16rpx; }
.tags { display: flex; flex-wrap: wrap; margin-bottom: 12rpx; }
.tag { background: #eaf3ff; color: var(--primary); font-size: var(--font-caption); padding: 6rpx 16rpx; border-radius: 8rpx; margin: 0 12rpx 12rpx 0; }
.row { display: flex; padding: 12rpx 0; font-size: var(--font-body); }
.label { width: 140rpx; color: var(--muted); flex-shrink: 0; }
.value { color: var(--text); flex: 1; }
.value.phone { color: var(--primary); font-weight: 600; }
.review { border-top: 1rpx solid #f0f0f0; padding-top: 16rpx; margin-top: 16rpx; }
.review-head { display: flex; justify-content: space-between; margin-bottom: 8rpx; }
.reviewer { font-size: var(--font-small); color: var(--text); }
.rating { font-size: var(--font-caption); color: #fa8c16; }
.review-content { font-size: var(--font-small); color: var(--muted); line-height: 1.6; }
.empty { text-align: center; color: var(--muted); font-size: var(--font-small); }
.empty-page { text-align: center; color: var(--muted); padding: 160rpx 0; }
.bottom-bar { position: fixed; left: 0; right: 0; bottom: 0; background: #fff; padding: 16rpx 24rpx calc(16rpx + env(safe-area-inset-bottom)); }
.primary { background: var(--primary); color: #fff; border-radius: 20rpx; height: 48px; line-height: 48px; font-size: var(--font-control); }
</style>
