<template>
  <view class="ui-page detail">
    <cu-custom v-if="!timelinePreview" isBack><template #content>招工详情</template></cu-custom>
    <page-state
      v-if="loading || !job"
      :loading="loading"
      :error="error"
      empty-text="信息不存在或已下架"
      @retry="load"
    />
    <view v-else class="ui-enter">
      <view v-if="job.canManage && !timelinePreview" class="manager-actions">
        <button role="button" :disabled="changingAccess || [5, 7].includes(job.status)" @tap="editRejected"><uni-icons type="compose" size="18" color="#2563eb" /><text>编辑帖子</text></button>
        <button role="button" :loading="changingAccess" :disabled="changingAccess || [5, 7].includes(job.status)" @tap="setContactAccess">{{ job.contactFree ? '取消免费查看' : '设为免费查看' }}</button>
      </view>
      <view v-if="job.canManage && !job.isOwner && job.status !== 1" class="review-notice">
        <text class="review-title">{{ ({ 0: '待审核', 2: '已暂停', 3: '已过期', 4: '审核未通过', 6: '举报待审核', 7: '删除待审核' })[job.status] }}</text>
        <text v-if="job.rejectReason" class="review-reason">{{ job.rejectReason }}</text>
      </view>
      <view v-if="job.isOwner && job.rejectReason" class="review-notice">
        <text class="review-title">{{ job.status === 4 ? '审核未通过' : '删除申请未通过' }}</text>
        <text class="review-reason">{{ job.rejectReason }}</text>
        <button v-if="job.status === 4" role="button" class="ui-button" @tap="editRejected">修改并重新提交</button>
      </view>
      <template v-if="job.contentFormat !== 'post'">
      <view class="detail-section summary">
        <view class="summary-actions">
          <button v-if="!timelinePreview && !job.isOwner && job.status === 1" role="button" class="report" @tap="reportJob">举报</button>
        </view>
        <view class="title-row">
          <text class="job-title">{{ job.title }}</text>
          <text class="amount">{{ salaryText(job) }}</text>
        </view>
        <view class="badges">
          <text v-if="job.isUrgent" class="ui-tag orange">{{ content.badges.urgent }}</text>
          <text v-if="job.employerVerified" class="ui-tag blue">{{ content.badges.verified }}</text>
          <text v-if="job.isTop" class="ui-tag blue">{{ content.badges.top }}</text>
        </view>
        <view class="facts">
          <view>
            <text class="fact-label">工期信息</text>
            <text>{{ job.duration || '面议' }}</text>
          </view>
          <view>
            <text class="fact-label">工作地点</text>
            <text>{{ job.workArea }}</text>
          </view>
        </view>
        <view v-if="job.workAddress" class="address">
          <text class="fact-label">详细地址</text>
          <view>
            <uni-icons type="location-filled" size="18" color="#3981f5" />
            <text>
              {{ job.workAddress }}
            </text>
          </view>
        </view>
      </view>
      <view class="detail-section">
        <view class="section-title">招工介绍</view>
        <text class="job-intro">{{ job.intro || '暂无补充介绍' }}</text>
      </view>
      <view class="detail-section">
        <view class="section-title">岗位要求</view>
        <view class="row">
          <text class="label">工龄要求</text>
          <text class="value">{{ labelFor('jobExperience', job.experienceReq, '不限') }}</text>
        </view>
        <view class="row">
          <text class="label">证书要求</text>
          <text class="value">
            {{ labelFor('certificates', job.certificateReq, job.certificateReq || '不限') }}
          </text>
        </view>
        <view class="row">
          <text class="label">技术要求</text>
          <text class="value">{{ job.techReq || '不限' }}</text>
        </view>
        <view class="row">
          <text class="label">年龄限制</text>
          <text class="value">{{ job.ageLimit || '不限' }}</text>
        </view>
        <view v-if="job.otherReq" class="row">
          <text class="label">其他要求</text>
          <text class="value">{{ job.otherReq }}</text>
        </view>
        <view v-if="job.criminalRecordReq" class="row">
          <text class="label">无犯罪证明</text>
          <text class="value">{{ labelFor('criminalRecordRequirements', job.criminalRecordReq) }}</text>
        </view>
        <view v-if="job.workLanguage" class="row">
          <text class="label">工作语言</text>
          <text class="value">{{ job.workLanguage }}</text>
        </view>
      </view>
      <view class="detail-section">
        <view class="section-title">待遇福利</view>
        <view class="row">
          <text class="label">薪资发放</text>
          <text class="value">{{ payTypeText }}</text>
        </view>
        <view class="row">
          <text class="label">食宿安排</text>
          <text class="value">{{ accommodationText }}</text>
        </view>
        <view class="row">
          <text class="label">路费报销</text>
          <text class="value">{{ travelText }}</text>
        </view>
        <view v-if="job.otherBenefits" class="row">
          <text class="label">其他福利</text>
          <text class="value">{{ job.otherBenefits }}</text>
        </view>
        <view v-if="job.medicalExamCost" class="row">
          <text class="label">体检费</text>
          <text class="value">{{ labelFor('medicalExamCosts', job.medicalExamCost) }}</text>
        </view>
      </view>
      </template>
      <view v-else class="detail-section post-detail">
        <view class="post-heading"><text>{{ job.employerName || job.contactName || '招工方' }}</text><button v-if="!timelinePreview && !job.isOwner && job.status === 1" role="button" class="report" @tap="reportJob">举报</button></view>
        <text class="post-title">{{ job.title }}</text>
        <text class="post-time">{{ timeAgo(job.createdAt) }}</text>
        <text class="job-intro post-body">{{ job.intro }}</text>
        <post-images :images="job.images || []" />
        <view v-if="job.workArea" class="post-location"><uni-icons type="location-filled" size="17" color="#657287" /><text>{{ job.workArea }}</text></view>
      </view>
      <view class="detail-section contact-section">
        <view v-if="job.contentFormat !== 'post'" class="publisher">
          <view class="ui-avatar">
            <uni-icons type="person-filled" size="28" color="#7c94bd" />
          </view>
          <view class="publisher-name">
            <view class="publisher-title">
              <text>{{ job.contactName || job.employerName || '招工方' }}</text>
              <uni-icons
                v-if="job.employerVerified"
                aria-label="企业已认证"
                type="checkbox-filled"
                size="18"
                color="#3981f5"
              />
            </view>
            <text
              v-if="job.employerName && job.employerName !== job.contactName"
              class="publisher-company"
              >{{ job.employerName }}</text
            >
          </view>
        </view>
        <view v-if="job.contactPhone" class="phone-row">
          <text>手机号 {{ job.contactPhone }}</text>
          <button v-if="job.contactUnlocked && !timelinePreview" role="button" @tap="callPhone">拨号</button>
        </view>
        <view v-if="job.contactWechat" class="phone-row">
          <text>微信号 {{ job.contactWechat }}</text>
          <button v-if="job.contactUnlocked && !timelinePreview" role="button" @tap="copyWechat">复制微信号</button>
        </view>
        <button
          role="button"
          v-if="!timelinePreview && !job.isOwner && job.status === 1"
          class="apply"
          :disabled="applied || applying"
          :loading="applying"
          @tap="applyJob"
        >
          {{ applied ? '已报名' : '报名此岗位' }}
        </button>
      </view>
      <view v-if="content.safetyNotice" class="safety">
        <uni-icons type="info" size="15" color="#8b95a5" />
        <text>{{ content.safetyNotice }}</text>
      </view>
      <platform-notice />
    </view>
    <view v-if="job && !timelinePreview" class="bottom-bar">
      <button
        role="button"
        class="icon-action"
        :aria-label="favorited ? '取消收藏' : '收藏'"
        @tap="toggleFavorite"
      >
        <uni-icons
          :type="favorited ? 'star-filled' : 'star'"
          size="25"
          :color="favorited ? '#2563eb' : '#8a94a3'"
        />
        <text>{{ favorited ? '已收藏' : '收藏' }}</text>
      </button>
      <button v-if="shareable" role="button" class="icon-action" @tap="$refs.shareSheet.open()">
        <uni-icons type="redo" size="25" color="#8a94a3" />
        <text>分享</text>
      </button>
      <button
        role="button"
        class="ui-button primary"
        :loading="unlocking"
        :disabled="unlocking"
        @tap="job.isOwner ? goManage() : contact()"
      >
        {{ job.isOwner ? '管理信息' : job.contactUnlocked ? (job.contactPhone ? '一键拨号' : '复制微信号') : job.contactFree ? '免费查看联系方式' : '查看联系方式 · ' + job.unlockCost + '积分' }}
      </button>
    </view>
    <share-sheet v-if="!timelinePreview" ref="shareSheet" :image-url="shareImage" />
    <job-share-cover ref="shareCover" :job="job" @ready="shareImage = $event" />
  </view>
</template>
<script>
import api from '@/api/index.js'
import { salaryText, timeAgo } from '@/utils/job'
import { content, loadContent, labelFor } from '@/utils/content'
import { session, isLoggedIn, requireLogin } from '@/utils/auth'
import ShareSheet from '@/components/share-sheet.vue'
import JobShareCover from '@/components/job-share-cover.vue'
import PostImages from '@/components/post-images.vue'
import { jobShare, canShareJob, isTimelinePreview, setPageShareEnabled } from '@/utils/share'

export default {
  components: { ShareSheet, JobShareCover, PostImages },
  data() {
    return {
      content,
      timelinePreview: isTimelinePreview(),
      error: '',
      session,
      applying: false,
      jobId: '',
      job: null,
      shareImage: '',
      loading: true,
      applied: false,
      favorited: false,
      unlocking: false,
      changingAccess: false
    }
  },
  computed: {
    shareable() {
      return canShareJob(this.job)
    },
    payTypeText() {
      return labelFor('payTypes', this.job && this.job.payType, '面议')
    },
    accommodationText() {
      return labelFor('accommodation', this.job && this.job.accommodation, '面议')
    },
    travelText() {
      return labelFor('travel', this.job && this.job.travelReimburse, '面议')
    }
  },
  onLoad(options) {
    setPageShareEnabled(false)
    this.jobId = options.id || options.jobId || ''
    if (!this.jobId) {
      this.loading = false
      return
    }
    loadContent().catch(() => {})
    if (this.timelinePreview || session.authReady) this.load()
  },
  onShareAppMessage() {
    this.$refs.shareSheet?.close()
    const job = this.job
    const cover = this.$refs.shareCover
    const payload = jobShare(job, false, cover?.currentImage())
    if (canShareJob(job) && cover) {
      payload.promise = cover.prepare().then(image => jobShare(this.job, false, image))
    }
    return payload
  },
  onShareTimeline() {
    // 朋友圈使用方形品牌缩略图；具体待遇由同一份岗位分享标题展示。
    return jobShare(this.job, true)
  },
  onShow() {
    setPageShareEnabled(canShareJob(this.job))
    if (this.job && session.authReady) this.load()
  },
  watch: {
    'session.authReady'(ready) {
      if (ready && this.jobId) this.load()
    }
  },
  methods: {
    salaryText,
    timeAgo,
    labelFor,
    editRejected() {
      uni.navigateTo({ url: '/pages/employer/jobPost?id=' + encodeURIComponent(this.jobId) })
    },
    setContactAccess() {
      if (this.changingAccess || !this.job?.canManage) return
      const free = !this.job.contactFree
      uni.showModal({
        title: free ? '免费查看联系方式' : '取消免费查看',
        content: free ? '所有用户查看此帖联系方式将不扣积分，已扣积分不退还。确认设置？' : '尚未解锁的用户将按积分规则查看，已解锁的用户不重复扣费。确认取消？',
        success: async result => {
          if (!result.confirm || this.changingAccess) return
          this.changingAccess = true
          try {
            await api.setJobContactAccess(this.jobId, free)
            await this.load()
            uni.showToast({ title: '已更新', icon: 'success' })
          } catch { await this.load() }
          finally { this.changingAccess = false }
        }
      })
    },
    async load() {
      const request = this._loadSequence = (this._loadSequence || 0) + 1
      this.loading = true
      this.error = ''
      try {
        const res = await api.getJobDetail(this.jobId)
        if (request !== this._loadSequence) return
        this.job = res.data
        setPageShareEnabled(canShareJob(this.job))
        await Promise.all([this.checkApplied(), this.checkFavorite()])
      } catch (e) {
        if (request !== this._loadSequence) return
        this.job = null
        setPageShareEnabled(false)
        this.error = e && e.code === 404 ? '信息不存在或已下架' : '招工信息加载失败'
      } finally {
        if (request === this._loadSequence) this.loading = false
      }
    },
    async checkApplied() {
      if (!session.authReady || !isLoggedIn()) {
        this.applied = false
        return
      }
      try {
        const res = await api.checkJobApplication(this.jobId)
        this.applied = res.data.applied
      } catch (e) {
        this.applied = false
      }
    },
    async checkFavorite() {
      if (!session.authReady || !isLoggedIn()) {
        this.favorited = false
        return
      }
      try {
        const res = await api.checkFavorite(this.jobId)
        this.favorited = res.data.favorited
      } catch (e) {
        this.favorited = false
      }
    },
    unlock() {
      if (!requireLogin()) return
      if (this.job.contactFree && this.job.unlockCost === 0) return this.doUnlock()
      uni.showModal({
        title: '解锁联系方式',
        content: `将消耗 ${this.job.unlockCost} 积分查看联系方式，确认继续？`,
        success: (r) => {
          if (r.confirm) this.doUnlock()
        }
      })
    },
    async doUnlock() {
      if (this.unlocking) return
      this.unlocking = true
      try {
        const res = await api.unlockContact(this.jobId, this.job.unlockCost)
        this.job.contactPhone = res.data.contactPhone
        this.job.contactWechat = res.data.contactWechat || ''
        this.job.contactUnlocked = true
        if (this.job.contentFormat === 'post') {
          try { this.job = (await api.getJobDetail(this.jobId)).data } catch {}
        }
        uni.showToast({ title: '已解锁', icon: 'success' })
      } catch (e) {
        if (e.code === 409) await this.load()
      } finally {
        this.unlocking = false
      }
    },
    contact() {
      if (this.job.contactUnlocked) this.job.contactPhone ? this.callPhone() : this.copyWechat()
      else this.unlock()
    },
    callPhone() {
      if (!this.job.contactUnlocked || !this.job.contactPhone) return
      uni.makePhoneCall({ phoneNumber: this.job.contactPhone })
    },
    copyWechat() {
      if (!this.job.contactUnlocked || !this.job.contactWechat) return
      uni.setClipboardData({ data: this.job.contactWechat, fail: () => uni.showToast({ title: '复制失败，请重试', icon: 'none' }) })
    },
    async applyJob() {
      if (!requireLogin()) return
      if (this.applied || this.applying) return
      this.applying = true
      try {
        await api.applyForJob(this.jobId, {})
        this.applied = true
        uni.showToast({ title: '报名成功', icon: 'success' })
      } catch (e) {
        // 请求层展示错误
      } finally {
        this.applying = false
      }
    },
    async toggleFavorite() {
      if (!requireLogin()) return
      try {
        const res = await api.toggleFavorite(this.jobId)
        this.favorited = res.data.favorited
      } catch (e) {}
    },
    reportJob() {
      if (!requireLogin()) return
      uni.navigateTo({ url: '/pages/report/report?id=' + encodeURIComponent(this.jobId) })
    },
    goManage() {
      uni.navigateTo({ url: '/pages/employer/jobManage' })
    }
  }
}
</script>
<style scoped>
.manager-actions { display: flex; gap: 12px; padding: 12px 16px; background: var(--primary-soft); }
.manager-actions button { display: flex; align-items: center; justify-content: center; gap: 6px; flex: 1; min-height: 44px; margin: 0; padding: 8px; background: #fff; color: var(--primary); font-size: var(--font-body); }
.manager-actions button::after { border: 0; }
.post-title { display: block; font-size: var(--font-title); font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; margin: 16px 0; }
.post-heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; font-size: var(--font-heading); font-weight: 600; }
.post-time { display: block; margin: 4px 0 20px; font-size: var(--font-caption); color: var(--muted); }
.post-body { display: block; font-size: var(--font-control); }
.post-location { display: flex; align-items: center; gap: 6px; margin-top: 20px; color: var(--muted); font-size: var(--font-body); }
.review-notice { display: flex; flex-direction: column; gap: 20rpx; margin: 24rpx 32rpx; padding: 28rpx; border-left: 3px solid var(--danger); border-radius: 12rpx; background: var(--canvas); }
.review-title { color: var(--danger); font-size: var(--font-heading); font-weight: 600; }
.review-reason { color: var(--text); font-size: var(--font-body); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
.review-notice .ui-button { width: 100%; }
.job-intro { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
.detail {
  padding-bottom: calc(150rpx + env(safe-area-inset-bottom));
}
.detail-section {
  background: #fff;
  padding: 40rpx 32rpx;
  margin-bottom: 22rpx;
}
.summary {
  padding-top: 42rpx;
  padding-bottom: 48rpx;
}
.title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 20rpx;
}
.job-title {
  font-size: var(--font-display);
  font-weight: 700;
  flex: 1;
  min-width: 0;
}
.amount {
  font-size: var(--font-display);
  font-weight: 700;
  color: var(--salary);
  flex-shrink: 0;
}
.badges {
  display: flex;
  gap: 12rpx;
  margin: 22rpx 0 32rpx;
}
.facts {
  border-top: 1rpx solid var(--line);
  padding-top: 28rpx;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 32rpx;
  font-size: var(--font-control);
  color: var(--text);
}
.fact-label {
  display: block;
  font-size: var(--font-small);
  color: var(--muted);
  margin-bottom: 10rpx;
}
.address {
  margin-top: 28rpx;
  color: var(--text);
  font-size: var(--font-control);
  line-height: 1.6;
}
.section-title {
  display: flex;
  align-items: center;
  font-size: var(--font-heading);
  font-weight: 650;
  margin-bottom: 26rpx;
}
.section-title::before {
  content: '';
  width: 7rpx;
  height: 30rpx;
  border-radius: 6rpx;
  background: var(--primary);
  margin-right: 16rpx;
}
.row {
  display: flex;
  gap: 24rpx;
  padding: 14rpx 0;
  line-height: 1.75;
  font-size: var(--font-body);
}
.label {
  color: var(--muted);
  width: 155rpx;
  flex-shrink: 0;
}
.value {
  color: var(--text);
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.publisher {
  display: flex;
  align-items: center;
  gap: 20rpx;
}
.publisher-name {
  flex: 1;
  min-width: 0;
  font-size: var(--font-control);
  font-weight: 600;
}
.publisher-title {
  display: flex;
  align-items: center;
  gap: 6px;
}
.publisher-title text {
  min-width: 0;
  overflow-wrap: anywhere;
}
.publisher-title :deep(.uni-icons) {
  flex-shrink: 0;
  line-height: 1;
}
.publisher-company {
  display: block;
  font-size: var(--font-caption);
  font-weight: 400;
  color: var(--muted);
  margin-top: 8rpx;
}
.summary-actions { display: flex; justify-content: flex-end; }
.report {
  border: 0;
  padding: 0 12rpx;
  color: var(--muted);
  min-height: 44px;
  line-height: 44px;
  font-size: var(--font-small);
  background: #fff;
  margin: 0;
}
.phone-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin-top: 22rpx;
  color: var(--muted);
  font-size: var(--font-small);
}
.phone-row button {
  flex-shrink: 0;
  min-height: 44px;
  background: transparent;
  padding: 8rpx 0;
  margin: 0;
  color: var(--primary);
  font-size: var(--font-small);
}
.phone-row > text { flex: 1; min-width: 0; overflow-wrap: anywhere; margin-right: 12px; }
.apply {
  margin-top: 20rpx;
  color: var(--primary);
  background: var(--primary-soft);
  font-size: var(--font-body);
  min-height: 48px;
  line-height: 48px;
  border-radius: 24rpx;
}
.safety {
  display: flex;
  gap: 10rpx;
  padding: 24rpx 40rpx 40rpx;
  font-size: var(--font-caption);
  line-height: 1.65;
  color: #7c8798;
}
.bottom-bar {
  position: fixed;
  z-index: 80;
  bottom: 0;
  left: 0;
  right: 0;
  background: #fff;
  border-top: 1rpx solid var(--line);
  padding: 20rpx 32rpx calc(20rpx + env(safe-area-inset-bottom));
  display: flex;
  align-items: center;
  gap: 20rpx;
}
.icon-action {
  display: flex;
  align-items: center;
  flex-direction: column;
  background: transparent;
  color: #778293;
  font-size: var(--font-caption);
  line-height: 1.7;
  padding: 0;
  min-width: 44px;
  min-height: 44px;
  justify-content: center;
  margin: 0;
}
.primary {
  flex: 1;
  box-shadow: 0 8rpx 20rpx rgba(37, 99, 235, 0.18);
}
.icon-action :deep(.uni-icons) {
  line-height: 1;
}
@media (max-width: 360px) {
  .amount {
    font-size: var(--font-title);
  }
  .job-title {
    font-size: 21px;
  }
}
</style>
