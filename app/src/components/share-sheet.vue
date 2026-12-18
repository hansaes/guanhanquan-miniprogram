<template>
  <selection-sheet ref="sheet" title="分享" compact>
    <scroll-view class="share-content" :class="{ 'with-preview': imageUrl }" scroll-y>
    <image v-if="imageUrl" class="share-preview" :src="imageUrl" mode="widthFix" aria-label="岗位分享卡片" />
    <view class="share-options">
      <!-- #ifdef MP-WEIXIN -->
      <button class="share-option" open-type="share" aria-label="分享给微信好友或微信群聊">
        <uni-icons type="chatboxes-filled" size="30" color="#2563eb" />
        <text>微信好友 / 群聊</text>
      </button>
      <button class="share-option" @tap="showTimelineGuide">
        <uni-icons type="pyq" size="30" color="#2563eb" />
        <text>朋友圈</text>
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <text class="share-note">请在微信小程序中使用好友、群聊和朋友圈分享。</text>
      <!-- #endif -->
    </view>
    </scroll-view>
  </selection-sheet>
</template>
<script>
import SelectionSheet from './selection-sheet.vue'
import { setPageShareEnabled } from '@/utils/share'

export default {
  components: { SelectionSheet },
  props: { imageUrl: { type: String, default: '' } },
  methods: {
    open() {
      setPageShareEnabled()
      this.$refs.sheet.open()
    },
    close() {
      this.$refs.sheet.close()
    },
    showTimelineGuide() {
      this.close()
      uni.showModal({
        title: '分享到朋友圈',
        content: '点击右上角“…” → “分享到朋友圈”，即可分享当前页面。',
        showCancel: false,
        confirmText: '知道了'
      })
    }
  }
}
</script>
<style scoped>
.share-content {
  height: 152px;
  max-height: calc(88vh - 64px - env(safe-area-inset-bottom));
}
.share-content.with-preview { height: 416px; }
/* #ifdef H5 */
.share-content { height: 88px; }
.share-content.with-preview { height: 344px; }
/* #endif */
.share-preview {
  display: block;
  width: 300px;
  max-width: calc(100% - 40px);
  margin: 0 auto 16px;
  border-radius: 12px;
  border: 1px solid var(--line);
}
.share-options {
  display: flex;
  gap: 16px;
  padding: 8px 20px 28px;
}
.share-option {
  flex: 1;
  min-width: 0;
  min-height: 96px;
  padding: 16px 8px;
  margin: 0;
  border: 0;
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: var(--primary-soft);
  color: var(--ink);
  font-size: var(--font-body);
  line-height: 1.5;
}
.share-option::after { border: 0; }
.share-note {
  color: var(--muted);
  font-size: var(--font-body);
  line-height: 1.7;
}
</style>
