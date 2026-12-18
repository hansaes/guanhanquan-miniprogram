<template>
  <view class="ui-page ui-tab-page home" :class="{ 'home-timeline': timelinePreview }">
    <view class="home-header">
      <cu-custom v-if="!timelinePreview">
        <template #content><view class="brand-title"><image class="brand-logo" src="/static/img/brand-logo.png" mode="aspectFit" /><text>{{ content.brandName || '核电海工' }}</text></view></template>
        <template #right><button class="home-share" aria-label="分享小程序" @tap="$refs.shareSheet.open()"><uni-icons type="redo" size="22" color="#2563eb" /><text>分享</text></button></template>
      </cu-custom>
      <debug-notice />
      <view v-if="!timelinePreview" class="search-panel">
        <view class="search-field">
          <uni-icons type="search" size="20" color="#929ba9" />
          <input aria-label="搜索关键词" v-model="keyword" :placeholder="content.searchPlaceholder || '搜索'" confirm-type="search" @confirm="reload" />
          <button v-if="keyword" role="button" class="clear" aria-label="清空搜索" @tap="clearSearch"><uni-icons type="clear" size="18" color="#929ba9" /></button>
          <button class="search-submit" role="button" @tap="reload">搜索</button>
        </view>
      </view>
      <platform-notice />
    </view>
    <scroll-view
      class="home-list"
      scroll-y
      :scroll-into-view="scrollTarget"
      :refresher-enabled="!timelinePreview"
      :refresher-triggered="refreshing"
      :lower-threshold="120"
      @refresherrefresh="refreshList"
      @scrolltolower="loadMore"
    >
    <view id="home-list-start" class="ui-body">
      <button v-if="metadataError" role="button" class="metadata-error" @tap="initialize(true)">{{ metadataError }} · 重试</button>
      <view v-if="banners.length" class="banner-wrapper">
        <swiper class="banner" :indicator-dots="banners.length > 1" indicator-color="rgba(255,255,255,.4)" indicator-active-color="#fff" :autoplay="false" circular>
          <swiper-item v-for="item in banners" :key="item.id" @tap="bannerTap(item)">
            <image v-if="item.imageUrl && !failedImages[item.id]" :src="item.imageUrl" mode="aspectFill" class="banner-image" @error="failedImages[item.id] = true" />
            <view v-else class="banner-fallback"><text>{{ item.title }}</text><uni-icons type="staff-filled" size="70" color="rgba(255,255,255,.35)" /></view>
          </swiper-item>
        </swiper>
      </view>
      <view v-if="timelinePreview" class="ui-card timeline-note">招工信息需登录后查看，可在下方“前往小程序”继续使用。</view>
      <auth-gate v-else compact title="登录后查看岗位" incomplete-title="完善资料后查看岗位" target="/pages/index/index" @ready="reload">
        <page-state v-if="!jobs.length" :loading="!metadataReady || loading" :error="error" empty-text="暂无匹配信息，试试其他关键词" @retry="load" />
        <view v-else>
          <job-card v-for="job in jobs" :key="job.id" :job="job" />
          <button v-if="error" role="button" class="retry-more" @tap="load(false)">加载失败，点击重试</button>
          <view v-else class="ui-end">{{ loading ? '正在加载…' : hasMore ? '上拉加载更多' : '已经到底了' }}</view>
        </view>
      </auth-gate>
    </view>
    </scroll-view>
    <app-tabbar v-if="!timelinePreview" :current="0" />
    <share-sheet v-if="!timelinePreview" ref="shareSheet" />
  </view>
</template>
<script>
import api from '@/api/index.js'
import { content, loadContent } from '@/utils/content'
import { navigate } from '@/utils/navigation'
import { session } from '@/utils/auth'
import ShareSheet from '@/components/share-sheet.vue'
import { homeShare, isTimelinePreview, setPageShareEnabled } from '@/utils/share'
export default {
  components: { ShareSheet },
  data: () => ({ session, content, timelinePreview: isTimelinePreview(), keyword: '', submittedKeyword: '', banners: [], metadataError: '', metadataReady: false, failedImages: {}, jobs: [], loading: false, refreshing: false, scrollTarget: '', error: '', page: 1, total: 0, hasMore: true, requestId: 0 }),
  computed: { authenticated() { return this.session.authReady && !!this.session.userInfo?.id && this.session.userInfo.needsProfile !== true } },
  watch: { authenticated(value) { if (!value) this.clearJobs() } },
  onLoad() { this.initialize() },
  onShow() { if (!this.timelinePreview) uni.hideTabBar({ animation: false }); setPageShareEnabled(); loadContent().catch(() => {}) },
  onShareAppMessage() { this.$refs.shareSheet?.close(); return homeShare() },
  onShareTimeline() { return homeShare(true) },
  methods: {
    async refreshList() {
      if (this.refreshing) return
      this.refreshing = true
      try { await this.initialize(true) } finally { this.refreshing = false }
    },
    loadMore() { if (!this.refreshing && !this.loading && this.hasMore) return this.load(false) },
    clearJobs() { this.requestId++; this.jobs = []; this.total = 0; this.page = 1; this.hasMore = true; this.loading = false; this.error = '' },
    clearSearch() { this.keyword = ''; this.reload() },
    async initialize(force) {
      const results = await Promise.allSettled([loadContent(force), api.getBanners().then(result => { this.banners = result.data || [] })])
      this.metadataError = results.some(result => result.status === 'rejected') ? '页面内容加载失败' : ''
      this.metadataReady = true
      await this.load(true)
    },
    async load(reset = true) {
      if (!this.authenticated || !this.metadataReady) return this.clearJobs()
      const requestId = ++this.requestId, page = reset ? 1 : this.page + 1
      this.loading = true; this.error = ''
      if (reset) { this.jobs = []; this.submittedKeyword = this.keyword.trim() }
      try {
        const res = await api.getJobList({ page, pageSize: 15, keyword: this.submittedKeyword })
        if (requestId !== this.requestId || !this.authenticated) return
        this.jobs = reset ? res.data.records : this.jobs.concat(res.data.records)
        this.page = page; this.total = res.data.total; this.hasMore = this.jobs.length < this.total
      } catch (e) { if (requestId === this.requestId && this.authenticated) this.error = '信息加载失败，请重试' }
      finally { if (requestId === this.requestId) this.loading = false }
    },
    reload() {
      this.scrollTarget = ''
      this.$nextTick(() => { this.scrollTarget = 'home-list-start' })
      return this.load(true)
    },
    bannerTap(item) { if (!this.timelinePreview) navigate(item.link) }
  }
}
</script>
<style scoped>
.home { --platform-notice-margin: 24rpx 32rpx 0; display: flex; flex-direction: column; height: 100vh; min-height: 0; overflow: hidden; padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom)); }
/* #ifdef H5 */
.home { height: 100dvh; }
/* #endif */
.home.home-timeline { padding-bottom: env(safe-area-inset-bottom); }
.home-header { flex-shrink: 0; overflow: hidden; background: var(--canvas); }
.home-list { flex: 1; height: 0; min-height: 0; width: 100%; }
.home-list .ui-body { padding-top: 24rpx; }
.brand-title { display: flex; align-items: center; justify-content: center; height: 100%; gap: 6px; }
.home .brand-title .brand-logo { width: 28px; height: 28px; flex-shrink: 0; }
.brand-title text { white-space: nowrap; }
.home-share { margin: 0 0 0 12px; padding: 0 8px; min-height: 44px; display: flex; align-items: center; gap: 4px; background: transparent; color: var(--primary); font-size: var(--font-body); line-height: 1.5; }
button::after { border: 0; }
.search-panel { background: #fff; padding: 16rpx 32rpx; }
.search-field { display: flex; align-items: center; min-height: 44px; padding-left: 24rpx; border-radius: var(--radius); background: var(--canvas); }
.search-field input { flex: 1; min-width: 0; margin-left: 16rpx; font-size: var(--font-control); height: 44px; }
.clear, .search-submit { flex-shrink: 0; min-width: 44px; min-height: 44px; margin: 0; background: transparent; }
.clear { display: flex; align-items: center; justify-content: center; padding: 0; }
.search-submit { display: flex; align-items: center; padding: 0 24rpx 0 0; font-size: var(--font-control); font-weight: 600; color: var(--primary); line-height: 1.4; }
.search-submit::before { content: ''; width: 1px; height: 16px; margin: 0 24rpx 0 8rpx; background: var(--line); }
.timeline-note { padding: 24px; color: var(--muted); line-height: 1.7; }
.retry-more { background: transparent; color: var(--primary); font-size: var(--font-small); line-height: 48px; }
.metadata-error { padding: 12px; margin-bottom: 16px; background: var(--primary-soft); color: var(--primary); font-size: var(--font-small); }
.banner-wrapper { margin-bottom: 24rpx; border-radius: var(--radius); overflow: hidden; }
.banner { height: 260rpx; }
.banner-image { width: 100%; height: 100%; }
.banner-fallback { height: 100%; display: flex; align-items: center; justify-content: space-between; padding: 24px; background: var(--primary); color: #fff; font-size: var(--font-heading); }
</style>
