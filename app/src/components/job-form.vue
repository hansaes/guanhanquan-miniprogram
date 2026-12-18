<template>
  <view class="publish" :class="{ 'publish-tab': tab }">
    <cu-custom :isBack="!tab"><template #content>{{ editingId ? '编辑招工' : '发布招工' }}</template></cu-custom>
    <page-state v-if="loading || loadError" :loading="loading" :error="loadError" @retry="initialize" />
    <view v-else class="composer">
      <input :key="titleRevision" class="title-input" aria-label="招工标题" :value="form.title" @input="onTitleInput" @blur="onTitleBlur" maxlength="40" :disabled="busy" placeholder="标题（必填，最多40字）" />
      <textarea :key="bodyRevision" class="post-input" aria-label="招工内容" :value="form.intro" @input="onBodyInput" auto-height maxlength="5000"
        :disabled="busy" :cursor-spacing="80" @blur="onBodyBlur" placeholder="写下招工信息，如项目、工种、待遇和要求…" />
      <text class="word-count">{{ form.intro.length }} / 5000</text>
      <view class="images">
        <view v-for="(image, index) in images" :key="image" class="image-item">
          <button class="image-preview" role="button" :aria-label="'预览图片' + (index + 1)" @tap="preview(index)"><image :src="image" mode="aspectFill" /></button>
          <button class="image-remove" role="button" :aria-label="'删除图片' + (index + 1)" :disabled="busy" @tap="remove(index)"><uni-icons type="closeempty" size="16" color="#fff" /></button>
        </view>
        <button v-if="images.length < 9" class="image-add" role="button" aria-label="添加图片" :disabled="busy" @tap="chooseImages"><uni-icons type="plusempty" size="32" color="#929ba9" /></button>
      </view>
      <view class="post-tools">
        <region-picker v-if="!busy" class="location-picker" :value="region" :address="form.workArea" allow-all label="添加位置" @change="onRegion">
          <view class="tool"><uni-icons type="location-filled" size="18" color="#2563eb" /><text>{{ form.workArea || '添加位置' }}</text></view>
        </region-picker>
        <button v-if="form.workArea" class="tool clear-location" aria-label="移除位置" :disabled="busy" @tap="clearLocation"><uni-icons type="closeempty" size="16" color="#657287" /></button>
        <button class="tool contact-tool" role="button" aria-label="编辑联系方式（必填）" :disabled="busy" @tap="openContact"><uni-icons type="phone" size="18" color="#2563eb" /><text>联系方式<text class="required">*</text></text><text>{{ contactSummary }}</text><uni-icons type="compose" size="16" color="#657287" /></button>
      </view>
      <text v-if="submitError" class="submit-error" role="alert">{{ submitError }}</text>
      <view class="submit-bar">
        <platform-notice />
        <button class="ui-button" role="button" :loading="submitting" :disabled="busy" @tap="submit">{{ editingId ? '保存并提交审核' : '发布招工' }}</button>
      </view>
      <selection-sheet ref="contactSheet" title="联系方式" compact>
        <view class="contact-form">
          <view class="contact-row"><text>联系人<text class="required">*</text></text><input aria-label="联系人（必填）" aria-required="true" v-model="contactDraft.name" maxlength="20" placeholder="请输入联系人" /></view>
          <view class="contact-row"><text>手机号</text><input aria-label="手机号" type="number" v-model="contactDraft.phone" maxlength="11" placeholder="与微信号至少填一项" /></view>
          <view class="contact-row"><text>微信号</text><input aria-label="微信号" v-model="contactDraft.wechat" maxlength="64" placeholder="请输入微信号" /></view>
          <text v-if="contactError" class="submit-error" role="alert">{{ contactError }}</text>
          <button role="button" class="ui-button" @tap="saveContact">确定</button>
        </view>
      </selection-sheet>
    </view>
  </view>
</template>
<script>
import api from '@/api/index.js'
import { loadContent } from '@/utils/content'
import { editablePost } from '@/utils/post'
import { cleanContactText } from '@/utils/contact-text'
import SelectionSheet from './selection-sheet.vue'
import PlatformNotice from './platform-notice.vue'
export default {
  components: { SelectionSheet, PlatformNotice },
  props: { jobId: { type: String, default: '' }, tab: Boolean },
  data() {
    return {
      loading: true, loadError: '', editingId: '', submitting: false, choosing: false, submitError: '',
      region: [], images: [], uploaded: {}, editingVersion: undefined, managingOther: false, contactError: '', bodyBlurAt: -1, bodyRevision: 0, titleBlurAt: -1, titleRevision: 0,
      contactDraft: { name: '', phone: '', wechat: '' },
      form: { title: '', intro: '', workArea: '', contactName: '', contactPhone: '', contactWechat: '' }
    }
  },
  computed: {
    busy() { return this.submitting || this.choosing },
    phone() { return this.form.contactPhone },
    contactValid() { return !this.contactValidation(this.form.contactName, this.phone, this.form.contactWechat) },
    contactSummary() {
      const phone = this.phone ? this.phone.slice(0, 3) + '****' + this.phone.slice(-4) : ''
      return [phone, this.form.contactWechat ? '微信号' : ''].filter(Boolean).join(' · ') || '请填写'
    }
  },
  mounted() { this.initialize() },
  methods: {
    onTitleInput(event) { if (event.timeStamp > this.titleBlurAt) this.form.title = event.detail.value },
    onTitleBlur(event) { this.titleBlurAt = event.timeStamp; this.form.title = event.detail.value; this.cleanTitle() },
    cleanTitle() {
      const clean = cleanContactText(this.form.title, this.form.contactWechat).replace(/\s+/g, ' ').trim()
      if (clean !== this.form.title.trim()) { this.form.title = clean; this.titleRevision++; uni.showToast({ title: '标题中的联系方式已清理', icon: 'none' }) }
    },
    onBodyInput(event) {
      // uni-app throttles input events; ignore an input queued before the last blur.
      if (event.timeStamp <= this.bodyBlurAt) return
      this.form.intro = event.detail.value
    },
    onBodyBlur(event) {
      this.bodyBlurAt = event.timeStamp
      this.form.intro = event.detail.value
      this.cleanBody()
    },
    cleanBody() {
      const clean = cleanContactText(this.form.intro, this.form.contactWechat)
      if (clean !== this.form.intro.trim()) {
        this.form.intro = clean
        // Recreate the blurred native field so its queued value sync cannot restore the old text.
        this.bodyRevision++
        uni.showToast({ title: '正文中的联系方式已清理', icon: 'none' })
      }
    },
    async initialize() {
      this.loading = true; this.loadError = ''
      try {
        const [, profile] = await Promise.all([loadContent(), api.getUserProfile()])
        this.form.contactName = profile.data.nickname || ''
        this.form.contactPhone = profile.data.phone || ''
        this.form.contactWechat = profile.data.wechat || ''
        if (this.jobId) { this.editingId = this.jobId; await this.loadJob(this.jobId) }
      } catch (e) { this.loadError = e.message || '发布信息加载失败，请重试' }
      finally { this.loading = false }
      if (!this.loadError && !this.contactValid) { await this.$nextTick(); this.openContact() }
    },
    async loadJob(id) {
      const job = (await api.getJobDetail(id)).data
      if (!job.isOwner && !job.canManage) throw new Error('无权编辑该帖子')
      this.editingVersion = job.version
      this.managingOther = !!job.canManage && !job.isOwner
      this.form = { title: job.title || '', intro: editablePost(job), workArea: job.workArea || '', contactName: job.contactName || '', contactPhone: job.contactPhone || '', contactWechat: job.contactWechat ?? (job.wechatSame ? job.contactPhone || '' : '') }
      this.images = [...(job.images || [])]
      this.uploaded = Object.fromEntries(this.images.map(image => [image, image]))
    },
    onRegion(event) { this.region = event.detail.value || []; this.form.workArea = [...new Set(this.region.filter(Boolean))].join(' ') },
    clearLocation() { this.region = []; this.form.workArea = '' },
    openContact() { this.contactError = ''; this.contactDraft = { name: this.form.contactName, phone: this.phone, wechat: this.form.contactWechat }; this.$refs.contactSheet.open() },
    contactValidation(name, phone, wechat) {
      if (!name.trim()) return '请填写联系人'
      if (!phone.trim() && !wechat.trim()) return '手机号或微信号至少填写一项'
      if (phone.trim() && !/^1\d{10}$/.test(phone.trim())) return '请填写正确的11位手机号'
      if (wechat.trim() && !/^[a-zA-Z0-9_-]{1,64}$/.test(wechat.trim())) return '微信号仅支持字母、数字、下划线或横线，最多64位'
      return ''
    },
    saveContact() {
      const name = this.contactDraft.name.trim(), phone = this.contactDraft.phone.trim(), wechat = this.contactDraft.wechat.trim()
      this.contactError = this.contactValidation(name, phone, wechat)
      if (this.contactError) return
      Object.assign(this.form, { contactName: name, contactPhone: phone, contactWechat: wechat })
      this.submitError = ''; this.$refs.contactSheet.close()
    },
    chooseImages() {
      if (this.busy) return
      this.choosing = true
      uni.chooseImage({ count: 9 - this.images.length, sizeType: ['compressed'],
        success: result => { this.images = [...new Set([...this.images, ...result.tempFilePaths])].slice(0, 9) },
        fail: error => { if (!/cancel/i.test(error.errMsg || '')) this.submitError = '图片选择失败，请重试' },
        complete: () => { this.choosing = false }
      })
    },
    preview(index) { uni.previewImage({ current: this.images[index], urls: this.images }) },
    remove(index) { if (!this.busy) this.images.splice(index, 1) },
    validate() {
      if (!this.form.title.trim() || this.form.title.trim().length > 40) return '请填写1–40字的标题'
      if (!this.form.intro.trim() || this.form.intro.trim().length > 5000) return '请填写1–5000字的招工内容'
      if (!this.contactValid) return '请填写联系方式'
      return ''
    },
    async submit() {
      if (this.busy || this.loading || this.loadError) return
      this.cleanTitle()
      this.cleanBody()
      this.submitError = this.validate()
      if (this.submitError) { if (!this.contactValid) this.openContact(); return }
      this.submitting = true
      try {
        const images = []
        for (const image of this.images) {
          if (!this.uploaded[image]) this.uploaded[image] = await api.uploadFile(image, 'job')
          images.push(this.uploaded[image])
        }
        const payload = { ...this.form, intro: this.form.intro.trim(), contactPhone: this.phone, contentFormat: 'post', images }
        if (this.editingId) await api.updateJob(this.editingId, { ...payload, expectedVersion: this.editingVersion })
        else {
          await api.publishJob(payload)
          this.form.title = ''; this.form.intro = ''; this.clearLocation(); this.images = []; this.uploaded = {}
        }
        await new Promise(resolve => uni.showModal({ title: this.editingId ? '修改已提交审核' : '已提交审核', content: '审核通过后会在首页展示。', showCancel: false, confirmText: this.managingOther ? '查看帖子' : '查看发布', complete: resolve }))
        uni.navigateTo({ url: this.managingOther ? '/pages/jobDetail/jobDetail?id=' + encodeURIComponent(this.editingId) : '/pages/employer/jobManage' })
      } catch (e) { this.submitError = e.message || '发布失败，请重试' }
      finally { this.submitting = false }
    }
  }
}
</script>
<style scoped>
.publish { min-height: 100vh; background: #fff; padding-bottom: calc(156px + env(safe-area-inset-bottom)); }
.publish-tab { padding-bottom: calc(156px + var(--tabbar-height) + env(safe-area-inset-bottom)); }
.composer { padding: 24px 20px; }
.title-input { width: 100%; min-height: 52px; padding-bottom: 12px; margin-bottom: 18px; border-bottom: 1px solid var(--line); font-size: var(--font-heading); font-weight: 600; color: var(--ink); }
.post-input { width: 100%; min-height: 200px; font-size: var(--font-control); line-height: 1.7; color: var(--ink); }
.word-count { display: block; text-align: right; color: var(--muted); font-size: var(--font-caption); margin: 8px 0 20px; }
.images { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.image-item { position: relative; min-width: 0; }
.image-preview, .image-add { margin: 0; padding: 0; width: 100%; height: 104px; border-radius: 8px; background: var(--canvas); overflow: hidden; }
.image-preview image { width: 100%; height: 100%; }
.image-add { border: 1px solid var(--line); display: flex; align-items: center; justify-content: center; }
.image-remove { position: absolute; top: 0; right: 0; margin: 0; width: 40px; height: 40px; padding: 0; display: flex; align-items: center; justify-content: center; background: rgba(24,33,49,.7); border-radius: 0 8px 0 12px; }
.post-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
.location-picker { max-width: 100%; }
.tool { display: flex; align-items: center; gap: 6px; max-width: 100%; min-height: 44px; padding: 8px 12px; margin: 0; border: 1px solid var(--line); border-radius: 24px; background: #fff; font-size: var(--font-body); line-height: 1.4; }
.tool text { overflow-wrap: anywhere; }
.contact-tool { flex-wrap: wrap; }
.required { color: var(--danger); margin-left: 3px; }
.clear-location { padding: 8px; }
button::after { border: 0; }
.submit-error { display: block; margin-top: 16px; font-size: var(--font-body); color: var(--danger); }
.submit-bar { position: fixed; z-index: 10; left: 0; right: 0; bottom: 0; padding: 0 20px calc(14px + env(safe-area-inset-bottom)); background: #fff; border-top: 1px solid var(--line); }
.publish-tab .submit-bar { bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom)); padding-bottom: 12px; }
.contact-form { padding: 8px 24px 24px; }
.contact-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 58px; border-bottom: 1px solid var(--line); font-size: var(--font-body); }
.contact-row > text { flex-shrink: 0; width: 72px; color: var(--muted); }
.contact-row input { flex: 1; min-width: 0; height: 48px; }
.contact-form > button { margin-top: 20px; }
@media (min-width: 600px) { .submit-bar { max-width: 560px; margin: 0 auto; } }
</style>
