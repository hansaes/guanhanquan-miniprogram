<template>
  <view class="page">
    <cu-custom isBack><template #content>举报帖子</template></cu-custom>
    <page-state v-if="loading || error" :loading="loading" :error="error" @retry="load" />
    <view v-else-if="submitted" class="result">
      <uni-icons type="checkbox-filled" size="52" color="#19a55a" />
      <text class="result-title">{{ alreadyReported ? '该帖举报正在处理中' : '举报已提交' }}</text>
      <button role="button" class="ui-button ui-button-primary" @tap="back">返回帖子</button>
    </view>
    <template v-else-if="job">
      <view class="card job-summary">
        <text class="job-title">{{ job.title }}</text>
        <view class="job-meta"><text>{{ salaryText(job) }}</text><text>{{ job.workArea }}</text></view>
      </view>
      <view class="card">
        <text class="section-title">举报类型</text>
        <view class="types">
          <button role="button" v-for="item in reportTypes" :key="item.value" class="type-option"
            :class="{ selected: reportType === item.value }" :aria-pressed="reportType === item.value"
            :disabled="submitting" @tap="selectType(item.value)">
            <text class="type-label">{{ item.label }}</text>
            <text class="selection-mark" aria-hidden="true">{{ reportType === item.value ? '✓' : '' }}</text>
          </button>
        </view>
      </view>
      <view class="card">
        <view class="section-heading"><text class="section-title">举报说明</text><text class="counter">{{ reason.length }}/500</text></view>
        <textarea aria-label="举报说明" class="textarea" v-model="reason" maxlength="500" :disabled="submitting"
          placeholder="请描述遇到的问题、发生时间等（至少5个字）" />
        <view class="section-heading evidence-heading"><text class="section-title">图片凭证（选填）</text><text class="counter">{{ images.length }}/3</text></view>
        <view class="images">
          <view class="image-item" v-for="(img, i) in images" :key="img">
            <button role="button" class="image-preview" :aria-label="'预览凭证' + (i + 1)" @tap="preview(i)"><image :src="img" mode="aspectFill" /></button>
            <button role="button" class="remove" :disabled="submitting" :aria-label="'删除凭证' + (i + 1)" @tap="remove(i)">删除</button>
          </view>
          <button role="button" class="image-add" v-if="images.length < 3" :disabled="submitting || choosing" aria-label="添加图片凭证" @tap="choose">
            <uni-icons type="plusempty" size="28" color="#657287" />
          </button>
        </view>
      </view>
      <view class="submit-area"><button role="button" class="ui-button ui-button-primary" :loading="submitting" :disabled="submitting || choosing" @tap="submit">{{ submitting ? '正在提交' : '提交举报' }}</button></view>
    </template>
  </view>
</template>

<script>
import api from '@/api/index.js'
import { content, loadContent, dictionary } from '@/utils/content'
import { salaryText } from '@/utils/job'
import { requireLogin } from '@/utils/auth'

export default {
  data() {
    return { jobId: '', job: null, content, reportType: null, reason: '', images: [], uploaded: {}, loading: true, error: '', choosing: false, submitting: false, submitted: false, alreadyReported: false }
  },
  computed: { reportTypes() { return dictionary('reportTypes') } },
  onLoad(options) { this.jobId = options.id || ''; this.load() },
  methods: {
    salaryText,
    async load() {
      if (!this.jobId) { this.loading = false; this.error = '未找到要举报的帖子'; return }
      this.loading = true
      this.error = ''
      try {
        const [, res] = await Promise.all([loadContent(true), api.getJobDetail(this.jobId)])
        if (!this.reportTypes.length) throw new Error('举报类型加载失败')
        if (!res.data || res.data.isOwner || res.data.status !== 1) throw new Error('该帖子当前无法举报')
        this.job = res.data
      } catch (e) {
        this.error = e.message || '加载失败，请重试'
      } finally { this.loading = false }
    },
    selectType(value) { if (!this.submitting) this.reportType = value },
    choose() {
      if (this.submitting || this.choosing) return
      this.choosing = true
      uni.chooseImage({
        count: 3 - this.images.length,
        sizeType: ['compressed'],
        success: res => { this.images = this.images.concat(res.tempFilePaths).slice(0, 3) },
        complete: () => { this.choosing = false }
      })
    },
    preview(index) { uni.previewImage({ current: this.images[index], urls: this.images }) },
    remove(index) { if (!this.submitting) this.images.splice(index, 1) },
    back() { uni.navigateBack({ fail: () => uni.redirectTo({ url: '/pages/jobDetail/jobDetail?id=' + encodeURIComponent(this.jobId) }) }) },
    async submit() {
      if (this.submitting || this.submitted || this.choosing || this.loading || this.error || !this.job) return
      if (!requireLogin()) return
      if (!this.reportTypes.some(item => item.value === this.reportType)) {
        uni.showToast({ title: '请选择举报类型', icon: 'none' }); return
      }
      const reason = this.reason.trim()
      if (reason.length < 5 || reason.length > 500) {
        uni.showToast({ title: '请填写5–500字的举报说明', icon: 'none' }); return
      }
      this.submitting = true
      try {
        const evidence = []
        for (const p of this.images) {
          if (!this.uploaded[p]) this.uploaded[p] = await api.uploadFile(p, 'report')
          evidence.push(this.uploaded[p])
        }
        const res = await api.submitReport({ jobId: this.jobId, reportType: this.reportType, reason, evidence })
        this.alreadyReported = !!res.data?.alreadyReported
        this.submitted = true
      } catch (e) {
        // 请求层提示；保留文字、图片和已上传凭证以便重试。
      } finally { this.submitting = false }
    }
  }
}
</script>

<style lang="scss" scoped>
.page { min-height: 100vh; background: var(--canvas); padding-bottom: calc(24rpx + env(safe-area-inset-bottom)); }
.card { background: #fff; margin: 20rpx 24rpx; border-radius: var(--radius); padding: 28rpx; }
.job-title { display: block; color: var(--ink); font-size: var(--font-heading); font-weight: 600; overflow-wrap: anywhere; }
.job-meta { display: flex; flex-wrap: wrap; gap: 12rpx 24rpx; margin-top: 16rpx; font-size: var(--font-body); color: var(--muted); }
.job-meta text:first-child { color: var(--salary); font-weight: 600; }
.section-title { color: var(--ink); font-size: var(--font-control); font-weight: 600; }
.section-heading { display: flex; justify-content: space-between; align-items: center; gap: 16rpx; }
.counter { font-size: var(--font-caption); color: var(--muted); flex-shrink: 0; }
.types { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16rpx; margin-top: 24rpx; }
.type-option { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; min-height: 48px; width: 100%; margin: 0; padding: 18rpx; line-height: 1.5; text-align: left; font-size: var(--font-body); border: 1px solid var(--line); border-radius: 14rpx; background: #fff; color: var(--text); }
.type-label { min-width: 0; overflow-wrap: anywhere; }
.selection-mark { flex-shrink: 0; width: 16px; height: 16px; border: 1px solid #b7c2d2; border-radius: 50%; text-align: center; line-height: 14px; font-size: 11px; }
.type-option.selected { color: var(--primary); border-color: var(--primary); background: var(--primary-soft); font-weight: 600; }
.selected .selection-mark { background: var(--primary); border-color: var(--primary); color: #fff; }
.textarea { width: 100%; height: 176rpx; min-height: 104px; font-size: var(--font-body); line-height: 1.65; margin-top: 20rpx; background: var(--canvas); border-radius: 12rpx; padding: 20rpx; }
.evidence-heading { margin-top: 32rpx; }
.images { display: flex; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.image-item, .image-add { width: 160rpx; }
.image-preview, .image-add { height: 160rpx; padding: 0; margin: 0; border-radius: 12rpx; overflow: hidden; }
.image-preview image { width: 100%; height: 100%; display: block; }
.image-add { display: flex; align-items: center; justify-content: center; border: 1px dashed #a1adc1; background: var(--canvas); }
.remove { margin: 0; padding: 0; min-height: 44px; line-height: 44px; font-size: var(--font-small); color: var(--muted); background: transparent; }
.submit-area { padding: 12rpx 24rpx; }
.result { padding: 100rpx 32rpx; display: flex; flex-direction: column; align-items: center; gap: 32rpx; }
.result-title { font-size: var(--font-heading); color: var(--ink); }
.result button { min-width: 220rpx; }
</style>
