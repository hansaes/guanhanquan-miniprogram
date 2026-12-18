<template>
  <view v-if="content.platformNotice" class="platform-notice" role="note">
    <view class="notice-icon" aria-hidden="true"><uni-icons type="info-filled" size="19" color="var(--notice-ink)" /></view>
    <text class="notice-text">{{ content.platformNotice }}</text>
  </view>
</template>
<script>
import { content } from '@/utils/content'
export default { data: () => ({ content }) }
</script>
<style scoped>
.platform-notice { display: flex; align-items: flex-start; gap: 8px; margin: var(--platform-notice-margin, 12px 16px); padding: 12px; border-radius: 10px; background: var(--notice-soft); color: var(--notice-ink); }
.notice-icon { display: flex; flex-shrink: 0; align-items: center; min-height: 24px; }
.notice-text { min-width: 0; font-size: var(--font-body); font-weight: 600; line-height: 1.7; overflow-wrap: anywhere; }
</style>
