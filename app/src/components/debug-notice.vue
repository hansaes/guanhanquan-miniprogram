<template>
  <view v-if="enabled" class="debug-notice">测试环境 · 数据与积分仅用于测试</view>
</template>
<script>
import { isDebugSessionEnabled } from '@/utils/debug-session'
export default {
  data: () => ({ enabled: isDebugSessionEnabled() })
}
</script>
<style scoped>
.debug-notice {
  padding: 16rpx 32rpx;
  color: var(--primary);
  background: var(--primary-soft);
  font-size: var(--font-caption);
  line-height: 1.6;
}
</style>
