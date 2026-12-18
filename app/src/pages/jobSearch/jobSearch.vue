<template>
  <view class="ui-page">
    <cu-custom isBack><template #content>搜索招工</template></cu-custom>
    <view class="search-row">
      <view class="search-input"><uni-icons type="search" size="20" color="#929ba9" /><input aria-label="搜索关键词" v-model="keyword" :placeholder="content.searchPlaceholder || '搜索'" confirm-type="search" @confirm="reload" /><button v-if="keyword" class="clear-search" role="button" aria-label="清空搜索" @tap="clearKeyword"><uni-icons type="clear" size="18" color="#929ba9" /></button></view>
      <button class="search-submit" role="button" @tap="reload">搜索</button>
    </view>
    <platform-notice />
    <view class="ui-body"><auth-gate title="登录后查看岗位" @ready="reload">
      <page-state v-if="!list.length" :loading="loading" :error="error" empty-text="暂无匹配信息，试试其他关键词" @retry="reload" />
      <view v-else><job-card v-for="job in list" :key="job.id" :job="job" /><button v-if="error" role="button" class="retry-more" @tap="loadMore">加载失败，点击重试</button><view v-else class="ui-end">{{ loading ? '正在加载…' : hasMore ? '上拉加载更多' : '已经到底了' }}</view></view>
    </auth-gate></view>
  </view>
</template>
<script>
import api from '@/api/index.js'
import { content, loadContent } from '@/utils/content'
import { session } from '@/utils/auth'
export default {
  data: () => ({ session, content, error: '', requestId: 0, keyword: '', submittedKeyword: '', list: [], page: 1, pageSize: 20, total: 0, loading: false, hasMore: true }),
  computed: { authenticated() { return this.session.authReady && !!this.session.userInfo?.id && this.session.userInfo.needsProfile !== true } },
  watch: { authenticated(value) { if (!value) this.clearJobs() } },
  onLoad(options) { this.keyword = options.keyword || ''; loadContent().catch(() => {}) },
  async onPullDownRefresh() { try { await this.reload() } finally { uni.stopPullDownRefresh() } },
  onReachBottom() { this.loadMore() },
  methods: {
    clearJobs() { this.requestId++; this.list = []; this.total = 0; this.page = 1; this.hasMore = true; this.loading = false; this.error = '' },
    clearKeyword() { this.keyword = ''; this.reload() },
    params(page) { return { page, pageSize: this.pageSize, keyword: this.submittedKeyword } },
    async reload() { this.hasMore = true; await this.fetch(true) },
    async loadMore() { if (!this.hasMore || this.loading) return; await this.fetch(false) },
    async fetch(reset) {
      if (!this.authenticated) return this.clearJobs()
      const requestId = ++this.requestId, nextPage = reset ? 1 : this.page + 1
      this.loading = true; this.error = ''
      if (reset) { this.list = []; this.submittedKeyword = this.keyword.trim() }
      try {
        const result = await api.getJobList(this.params(nextPage))
        if (requestId !== this.requestId || !this.authenticated) return
        const data = result.data || {}
        this.page = nextPage; this.total = data.total || 0
        this.list = reset ? data.records || [] : this.list.concat(data.records || [])
        this.hasMore = this.list.length < this.total
      } catch (e) { if (requestId === this.requestId && this.authenticated) this.error = '信息加载失败，请重试' }
      finally { if (requestId === this.requestId) this.loading = false }
    }
  }
}
</script>
<style scoped>
.search-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #fff; }
.search-input { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; padding: 0 12px; border-radius: 24px; height: 46px; background: var(--canvas); }
.search-input input { flex: 1; min-width: 0; height: 44px; font-size: var(--font-control); }
.clear-search { width: 32px; height: 44px; padding: 0; margin: 0; background: transparent; display: flex; align-items: center; justify-content: center; }
.search-submit, .retry-more { min-height: 44px; padding: 0 8px; margin: 0; line-height: 44px; color: var(--primary); background: transparent; font-size: var(--font-control); }
button::after { border: 0; }
</style>
