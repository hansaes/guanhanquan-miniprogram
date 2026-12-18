<template>
  <page-state v-if="!session.authReady" loading />
  <slot v-else-if="authenticated" />
  <view v-else class="auth-gate ui-enter" :class="{ compact }">
    <view class="auth-heading">
      <view class="auth-symbol" aria-hidden="true">
        <uni-icons :type="compact && session.userInfo?.needsProfile ? 'person-filled' : 'locked-filled'" :size="compact ? 24 : 32" color="#2563eb" />
      </view>
      <text class="auth-title">{{ session.userInfo?.needsProfile ? incompleteTitle : title }}</text>
    </view>
    <button class="ui-button" role="button" @tap="login">{{ session.userInfo?.needsProfile ? '完善资料' : '登录 / 注册' }}</button>
  </view>
</template>
<script>
import { session, goLogin } from '@/utils/auth'
export default {
  props: {
    title: { type: String, default: '登录后继续' },
    incompleteTitle: { type: String, default: '完善个人资料' },
    target: String,
    allowIncomplete: Boolean,
    compact: Boolean
  },
  emits: ['ready'],
  data: () => ({ session }),
  computed: {
    authenticated() {
      return !!this.session.userInfo?.id && this.session.authReady && (this.allowIncomplete || this.session.userInfo.needsProfile !== true)
    }
  },
  watch: {
    authenticated: {
      immediate: true,
      handler(value) {
        if (value) this.$emit('ready')
      }
    }
  },
  methods: {
    login() {
      goLogin(this.target)
    }
  }
}
</script>
<style scoped>
.auth-gate {
  padding: 40px 24px;
  margin: 32rpx;
  border: 1px solid var(--line);
  border-radius: 32rpx;
  background: #fff;
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  align-items: center;
}
.auth-heading {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.auth-symbol {
  width: 64px;
  height: 64px;
  border-radius: 20px;
  background: var(--primary-soft);
  display: flex;
  align-items: center;
  justify-content: center;
}
.auth-title {
  font-size: var(--font-title);
  font-weight: 600;
  margin: 24px 0 28px;
  text-align: center;
  line-height: 1.5;
  color: var(--ink);
}
.auth-gate .ui-button {
  width: 100%;
  max-width: 300px;
}
@media (min-width: 560px) {
  .auth-gate {
    max-width: 480px;
    margin: 32px auto;
  }
}
.auth-gate.compact {
  align-items: stretch;
  max-width: none;
  margin: 0;
  padding: 32rpx;
  gap: 32rpx;
  border-radius: var(--radius);
}
.compact .auth-heading {
  flex-direction: row;
  gap: 24rpx;
}
.compact .auth-symbol {
  flex: 0 0 40px;
  height: 40px;
  border-radius: 12px;
}
.compact .auth-title {
  margin: 0;
  min-width: 0;
  text-align: left;
  font-size: var(--font-heading);
}
.compact .ui-button {
  max-width: none;
}
</style>
