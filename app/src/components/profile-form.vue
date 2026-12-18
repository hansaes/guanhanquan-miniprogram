<template>
  <form class="profile-form" @submit="save">
    <view class="avatar-field">
      <!-- #ifdef MP-WEIXIN -->
      <button role="button"
        class="avatar-button"
        open-type="chooseAvatar"
        :disabled="busy"
        aria-label="选择头像"
        @chooseavatar="chooseAvatar"
      >
        <image v-if="avatar" :src="avatar" mode="aspectFill" />
        <uni-icons v-else type="person-filled" size="46" color="#7c94bd" />
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <button role="button" class="avatar-button" :disabled="busy" aria-label="选择头像" @tap="chooseImage">
        <image v-if="avatar" :src="avatar" mode="aspectFill" />
        <uni-icons v-else type="person-filled" size="46" color="#7c94bd" />
      </button>
      <!-- #endif -->
      <text class="avatar-label">{{ uploading ? '上传中…' : '点击选择头像' }}</text>
    </view>
    <view class="nickname-field">
      <text class="field-label">昵称</text>
      <!-- #ifdef MP-WEIXIN -->
      <input
        name="nickname"
        type="nickname"
        :value="nickname"
        maxlength="20"
        placeholder="填写昵称"
        aria-label="昵称"
        :disabled="busy"
      />
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <input
        name="nickname"
        :value="nickname"
        maxlength="20"
        placeholder="填写昵称"
        aria-label="昵称"
        :disabled="busy"
      />
      <!-- #endif -->
    </view>
    <button role="button" class="field-trigger" aria-label="选择工种" :disabled="busy" @tap="openJobs">
      <selection-field label="工种" required :value="jobTypeText" />
    </button>
    <view v-if="categoryError" class="category-error">
      <text>{{ categoryError }}</text><button role="button" class="retry" @tap="loadCategories">重试</button>
    </view>
    <picker mode="date" fields="month" :start="birthRange.start" :end="birthRange.end"
      :value="birthMonth || birthRange.end" :disabled="busy" @change="birthMonth = $event.detail.value">
      <button role="button" class="field-trigger" aria-label="选择出生年月" :disabled="busy">
        <selection-field label="出生年月" required :value="birthMonth ? birthMonth.replace('-', '年') + '月' : ''" />
      </button>
    </picker>
    <view class="nickname-field phone-field">
      <text class="field-label">手机号<text class="required">*</text></text>
      <text v-if="phone" class="phone-value">{{ phone }}</text>
      <!-- #ifdef MP-WEIXIN -->
      <button role="button" class="phone-button" open-type="getPhoneNumber" :disabled="busy" :loading="bindingPhone"
        @getphonenumber="bindPhone">{{ phone ? '更换' : '授权手机号' }}</button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <text v-if="!phone" class="phone-hint">请在微信小程序授权</text>
      <!-- #endif -->
    </view>
    <view class="nickname-field">
      <text class="field-label">微信号</text>
      <input name="wechat" :value="wechat" aria-label="微信号" placeholder="选填，手动填写" maxlength="64" :disabled="busy" />
    </view>
    <text v-if="error" class="profile-error" role="alert">{{ error }}</text>
    <button role="button" form-type="submit" class="ui-button" :disabled="busy" :loading="saving">
      {{ submitText }}
    </button>
    <selection-sheet ref="jobs" title="选择工种（最多5个）" compact>
      <scroll-view scroll-y class="job-options">
        <button v-for="item in categories" :key="item.id" role="checkbox" :aria-checked="draftJobs.includes(item.id)"
          class="job-option" :class="{ selected: draftJobs.includes(item.id) }" @tap="toggleJob(item.id)">
          <text>{{ item.name }}</text><uni-icons v-if="draftJobs.includes(item.id)" type="checkmarkempty" size="21" color="#2563eb" />
        </button>
      </scroll-view>
      <view class="selection-footer"><button role="button" class="ui-button" :disabled="!draftJobs.length" @tap="confirmJobs">确定</button></view>
    </selection-sheet>
  </form>
</template>
<script>
import api from '@/api'
import { getUser, setUser } from '@/utils/auth'
import SelectionField from './selection-field.vue'
import SelectionSheet from './selection-sheet.vue'
import birthDate from '../../../cloudfunctions/api/birth-month.cjs'
export default {
  components: { SelectionField, SelectionSheet },
  props: {
    user: { type: Object, default: () => ({}) },
    registration: Boolean,
    submitText: { type: String, default: '保存资料' }
  },
  emits: ['saved'],
  data() {
    return {
      nickname: this.user.nickname || '',
      avatar: this.user.avatar || '',
      birthMonth: this.user.birthMonth || '',
      birthRange: birthDate.birthMonthRange(),
      wechat: this.user.wechat || '',
      phone: this.user.phone || '',
      jobTypes: [...(this.user.jobTypes || [])],
      draftJobs: [],
      categories: [],
      categoryLoading: true,
      categoryError: '',
      uploading: false,
      bindingPhone: false,
      saving: false,
      error: ''
    }
  },
  computed: {
    busy() {
      return this.uploading || this.saving || this.bindingPhone || this.categoryLoading
    },
    jobTypeText() {
      return this.jobTypes.map(id => this.categories.find(item => item.id === id)?.name || '已停用工种').join('、')
    }
  },
  mounted() { this.loadCategories() },
  methods: {
    async bindPhone(event) {
      if (this.busy) return
      const code = event.detail?.code
      if (!code) { this.error = '手机号授权未完成，请重试'; return }
      this.bindingPhone = true
      this.error = ''
      try {
        const result = await api.bindPhone(code)
        if (!/^\d{6,20}$/.test(result.data?.phone || '')) throw new Error('未获取到手机号，请重新授权')
        this.phone = result.data.phone
        setUser({ ...(getUser() || this.user), phone: this.phone })
      } catch (e) {
        this.error = e.message || '手机号授权失败，请重试'
      } finally { this.bindingPhone = false }
    },
    async loadCategories() {
      this.categoryLoading = true; this.categoryError = ''
      try {
        const result = await api.getCategories()
        const rows = result.data || []
        const previous = await Promise.all(this.jobTypes.filter(id => !rows.some(item => item.id === id)).map(async id => {
          try { return (await api.getCategoryById(id)).data }
          catch (e) { if (e.code === 404) return { id, name: '已停用工种' }; throw e }
        }))
        this.categories = rows.concat(previous)
      } catch { this.categoryError = '工种加载失败' }
      finally { this.categoryLoading = false }
    },
    openJobs() {
      if (this.busy || this.categoryError) return
      this.draftJobs = [...this.jobTypes]
      this.$refs.jobs.open()
    },
    toggleJob(id) {
      if (this.draftJobs.includes(id)) this.draftJobs = this.draftJobs.filter(value => value !== id)
      else if (this.draftJobs.length < 5) this.draftJobs.push(id)
      else uni.showToast({ title: '最多选择5个工种', icon: 'none' })
    },
    confirmJobs() {
      this.jobTypes = [...this.draftJobs]
      this.$refs.jobs.close()
    },
    chooseAvatar(event) {
      this.uploadAvatar(event.detail?.avatarUrl)
    },
    chooseImage() {
      if (this.busy) return
      uni.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        success: (result) => this.uploadAvatar(result.tempFilePaths[0]),
        fail: (error) => {
          if (!/cancel/i.test(error.errMsg || '')) this.error = '图片选择失败，请重试'
        }
      })
    },
    async uploadAvatar(path) {
      if (!path || this.busy) return
      this.uploading = true
      this.error = ''
      try {
        this.avatar = await api.uploadFile(path, 'avatar')
      } catch {
        this.error = '头像上传失败，请重新选择'
      } finally {
        this.uploading = false
      }
    },
    async save(event) {
      if (this.busy) return
      // 使用原生 form 提交值，遵循微信昵称组件的安全检测结果。
      const nickname = String(event.detail?.value?.nickname || '').trim()
      this.nickname = nickname
      this.wechat = String(event.detail?.value?.wechat || '').trim()
      if (!nickname || nickname.length > 20) {
        this.error = '请填写 1–20 个字的昵称'
        return
      }
      if (this.categoryError) { this.error = '请先重新加载工种'; return }
      if (!this.jobTypes.length) { this.error = '请选择工种'; return }
      const age = birthDate.ageFromBirthMonth(this.birthMonth)
      if (age === null) { this.error = '请选择出生年月'; return }
      if (age < 16 || age > 100) { this.error = '出生年月对应年龄需为16–100周岁'; return }
      if (!/^\d{6,20}$/.test(this.phone)) { this.error = '请先授权手机号'; return }
      if (this.wechat && !/^[a-zA-Z0-9_-]{1,64}$/.test(this.wechat)) { this.error = '请填写有效微信号'; return }
      this.saving = true
      this.error = ''
      try {
        const payload = { nickname, avatar: this.avatar, jobTypes: [...this.jobTypes], birthMonth: this.birthMonth, wechat: this.wechat }
        const result = await (this.registration ? api.register(payload) : api.updateUserProfile(payload))
        setUser(result.data)
        this.$emit('saved', result.data)
      } catch (e) {
        this.error = e.message || '资料保存失败，请重试'
      } finally {
        this.saving = false
      }
    }
  }
}
</script>
<style scoped>
.avatar-field {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 16rpx 0 48rpx;
}
.avatar-button {
  width: 156rpx;
  height: 156rpx;
  padding: 0;
  border-radius: 50%;
  background: var(--primary-soft);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.avatar-button::after {
  border: 0;
}
.avatar-button image {
  width: 100%;
  height: 100%;
}
.avatar-label {
  color: var(--muted);
  font-size: var(--font-small);
  margin-top: 20rpx;
}
.nickname-field {
  padding: 18rpx 0;
  border-bottom: 1rpx solid var(--line);
  display: flex;
  align-items: center;
  gap: 16rpx;
}
.field-label {
  width: var(--form-label-width, 100rpx);
  flex-shrink: 0;
  color: var(--muted);
  font-size: var(--font-body);
  white-space: nowrap;
}
.nickname-field input {
  flex: 1;
  min-width: 0;
  height: 48px;
  font-size: var(--font-control);
}
.required { color: var(--danger); margin-left: 6rpx; }
.phone-field { flex-wrap: wrap; min-height: 48px; }
.phone-value { flex: 1; min-width: 90px; font-size: var(--font-control); color: var(--ink); }
.phone-button { margin: 0 0 0 auto; padding: 0 12px; min-height: 44px; display: flex; align-items: center; font-size: var(--font-body); color: var(--primary); background: var(--primary-soft); }
.phone-button::after { border: 0; }
.phone-hint { font-size: var(--font-small); color: var(--muted); }
.profile-error {
  display: block;
  margin: 24rpx 0;
  color: var(--danger);
  font-size: var(--font-small);
}
.profile-form { --form-label-width: 80px; }
.profile-form > .ui-button { margin-top: 32rpx; }
.field-trigger { padding: 0; margin: 0; width: 100%; background: transparent; text-align: left; }
.field-trigger::after, .job-option::after, .retry::after { border: 0; }
.job-options { max-height: calc(60vh - 100px); }
.job-option { margin: 0; padding: 14px 24px; min-height: 52px; background: #fff; border-radius: 0; display: flex; justify-content: space-between; align-items: center; font-size: var(--font-control); }
.job-option.selected { background: var(--primary-soft); color: var(--primary); }
.selection-footer { padding: 16px 24px; }
.category-error { display: flex; align-items: center; gap: 16px; color: var(--danger); }
.retry { background: transparent; color: var(--primary); font-size: var(--font-body); }
</style>
