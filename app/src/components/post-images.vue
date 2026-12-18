<template>
  <view v-if="images.length" class="post-images" :class="{ single: images.length === 1 }">
    <button v-for="(image, index) in images" :key="image" class="post-image" role="button" :aria-label="'查看图片' + (index + 1)" @tap.stop="preview(index)"><image :src="image" mode="aspectFill" /></button>
  </view>
</template>
<script>
export default {
  props: { images: { type: Array, default: () => [] } },
  methods: { preview(index) { uni.previewImage({ current: this.images[index], urls: this.images }) } }
}
</script>
<style scoped>
.post-images { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 16px; }
.post-image { display: block; width: 100%; height: 100px; padding: 0; margin: 0; border-radius: 8px; overflow: hidden; background: var(--canvas); }
.post-image image { width: 100%; height: 100%; }
.post-image::after { border: 0; }
.single { grid-template-columns: minmax(0, 260px); }
.single .post-image { height: 200px; }
</style>
