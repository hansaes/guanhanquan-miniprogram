<template>
  <view class="job-card ui-enter">
    <button class="job-summary" role="button" :aria-label="'查看招工：' + job.title" @tap="goToDetail">
      <view class="title-row"><text v-if="job.isTop" class="ui-tag blue">{{ content.badges.top }}</text><text class="job-title">{{ job.title }}</text><uni-icons type="right" size="16" color="#657287" /></view>
      <text v-if="displayIntro" class="post-body">{{ displayIntro }}</text>
      <view class="job-meta"><text class="location">{{ job.workArea || job.employerName || job.contactName || '招工信息' }}</text><text class="time">{{ timeAgo(job.createdAt) }}</text></view>
    </button>
  </view>
</template>
<script>
import { timeAgo } from '@/utils/job'
import { content } from '@/utils/content'
export default {
  props: { job: { type: Object, default: () => ({}) } },
  data: () => ({ content }),
  computed: {
    displayIntro() {
      const body = String(this.job.intro || '').trim()
      const title = String(this.job.title || '').trim()
      if (title && body === title) return ''
      if (title && body.startsWith(title + '\n')) return body.slice(title.length).trim()
      return body
    }
  },
  methods: {
    timeAgo,
    goToDetail() { uni.navigateTo({ url: '/pages/jobDetail/jobDetail?id=' + encodeURIComponent(this.job.id) }) }
  }
}
</script>
<style scoped>
.job-card { margin-bottom: 10px; border-radius: var(--radius); background: #fff; overflow: hidden; }
.job-summary { display: block; width: 100%; padding: 16px; margin: 0; background: transparent; text-align: left; line-height: 1.5; }
.job-summary::after { border: 0; }
.title-row { display: flex; align-items: flex-start; gap: 8px; }
.title-row .ui-tag { flex-shrink: 0; margin-top: 2px; }
.job-title { flex: 1; min-width: 0; color: var(--ink); font-size: var(--font-heading); line-height: 1.5; font-weight: 600; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.post-body { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--font-body); line-height: 1.7; color: var(--text); margin-top: 10px; }
.job-meta { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 8px; color: var(--muted); font-size: var(--font-caption); }
.location { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.time { flex-shrink: 0; }
</style>
