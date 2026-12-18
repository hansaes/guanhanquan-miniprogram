<template>
  <canvas canvas-id="job-share-canvas" class="share-canvas" aria-hidden="true" />
</template>
<script>
import { jobShareCard } from '@/utils/share'
import { renderJobShareCard } from '@/utils/job-share-canvas'

export default {
  props: { job: Object },
  emits: ['ready'],
  data() { return { ready: false, imagePath: '', imageKey: '' } },
  computed: {
    card() { return jobShareCard(this.job) },
    cardKey() { return JSON.stringify([this.job?.id, this.card]) }
  },
  watch: {
    cardKey() {
      this.$emit('ready', '')
      this.prepare()
    }
  },
  mounted() {
    this.ready = true
    this.prepare()
  },
  beforeUnmount() { this.ready = false },
  methods: {
    currentImage() { return this.imageKey === this.cardKey ? this.imagePath : '' },
    prepare() {
      if (!this.ready || !this.card) return Promise.resolve('')
      const key = this.cardKey
      if (this.imageKey === key) return Promise.resolve(this.imagePath)
      if (this._pendingKey === key) return this._pending
      this._pendingKey = key
      const card = this.card
      // 同一画布串行绘制，避免刷新岗位或运营标签时导出旧内容。
      this._pending = (this._pending || Promise.resolve()).then(async () => {
        await this.$nextTick()
        if (!this.ready || key !== this.cardKey) return ''
        const image = await renderJobShareCard(card, this)
        if (!this.ready || key !== this.cardKey) return ''
        this.imageKey = key
        this.imagePath = image
        this.$emit('ready', image)
        return image
      }).catch(() => '').finally(() => {
        if (this._pendingKey === key) this._pendingKey = ''
      })
      return this._pending
    }
  }
}
</script>
<style scoped>
.share-canvas {
  position: fixed;
  left: -1000px;
  top: 0;
  width: 500px;
  height: 400px;
  pointer-events: none;
}
</style>
