<template>
  <selection-sheet ref="sheet" title="年龄区间" compact @change="onChange">
    <view class="age-picker">
      <view class="age-value">{{ lower }}<text> 至 </text>{{ upper }}<text> 岁</text></view>
      <view class="range-touch" @touchstart.stop="startTouch" @touchmove.stop.prevent="moveTouch" @touchend="finishDrag" @touchcancel="endDrag" @mousedown.prevent="startMouse">
        <view class="age-track">
          <view class="range-fill" :style="{ left: percent(lower) + '%', width: (percent(upper) - percent(lower)) + '%' }" />
          <view class="range-thumb" :class="{ dragging: active === 'lower' }" :style="{ left: percent(lower) + '%' }" role="slider" tabindex="0" aria-label="最低年龄" :aria-valuemin="min" :aria-valuemax="upper" :aria-valuenow="lower" @keydown="onKey('lower', $event)"><view /></view>
          <view class="range-thumb" :class="{ dragging: active === 'upper' }" :style="{ left: percent(upper) + '%' }" role="slider" tabindex="0" aria-label="最高年龄" :aria-valuemin="lower" :aria-valuemax="max" :aria-valuenow="upper" @keydown="onKey('upper', $event)"><view /></view>
        </view>
      </view>
      <view class="range-scale"><text>{{ min }} 岁</text><text>{{ max }} 岁</text></view>
      <view class="range-actions">
        <button class="ui-button secondary" @tap="confirmUnlimited">不限年龄</button>
        <button class="ui-button" @tap="confirm">确定</button>
      </view>
    </view>
  </selection-sheet>
</template>

<script>
import SelectionSheet from './selection-sheet.vue'
export default {
  components: { SelectionSheet },
  props: { value: { type: Array, default: null } },
  emits: ['confirm'],
  data: () => ({ min: 1, max: 100, lower: 18, upper: 60, active: '', track: null, dragSequence: 0, dragging: false, lastX: null, mouseMove: null, mouseUp: null }),
  beforeUnmount() { this.endDrag() },
  methods: {
    percent(value) { return (value - this.min) / (this.max - this.min) * 100 },
    open() {
      this.lower = this.value?.[0] ?? 18
      this.upper = this.value?.[1] ?? 60
      this.track = null
      this.$refs.sheet.open()
    },
    onChange(event) { if (!event.show) this.endDrag() },
    measure(callback) {
      uni.createSelectorQuery().in(this).select('.age-track').boundingClientRect(rect => {
        if (rect?.width) { this.track = rect; callback?.() }
      }).exec()
    },
    begin(x) {
      if (!Number.isFinite(x)) return
      const sequence = ++this.dragSequence
      this.dragging = true
      this.lastX = x
      this.active = ''
      const select = () => {
        if (sequence !== this.dragSequence) return
        const value = this.min + (x - this.track.left) / this.track.width * (this.max - this.min)
        this.active = value <= (this.lower + this.upper) / 2 ? 'lower' : 'upper'
        this.move(this.lastX)
        if (!this.dragging) this.active = ''
      }
      this.measure(select)
    },
    move(x) {
      if (Number.isFinite(x)) this.lastX = x
      if (!this.active || !this.track || !Number.isFinite(x)) return
      const value = Math.max(this.min, Math.min(this.max, Math.round(this.min + (x - this.track.left) / this.track.width * (this.max - this.min))))
      if (this.active === 'lower') this.lower = Math.min(value, this.upper)
      else this.upper = Math.max(value, this.lower)
    },
    startTouch(event) { this.begin(event.touches?.[0]?.clientX ?? event.touches?.[0]?.pageX) },
    moveTouch(event) { this.move(event.touches?.[0]?.clientX ?? event.touches?.[0]?.pageX) },
    startMouse(event) {
      // #ifdef H5
      if (event.button !== undefined && event.button !== 0) return
      this.begin(event.clientX ?? event.detail?.x)
      this.mouseMove = e => this.move(e.clientX)
      this.mouseUp = e => this.finishDrag(e)
      window.addEventListener('mousemove', this.mouseMove)
      window.addEventListener('mouseup', this.mouseUp)
      // #endif
    },
    finishDrag(event) {
      const touch = event.changedTouches?.[0]
      this.move(touch?.clientX ?? touch?.pageX ?? event.clientX)
      this.dragging = false
      this.active = ''
      this.releaseMouse()
    },
    endDrag() {
      this.dragSequence++
      this.dragging = false
      this.active = ''
      this.releaseMouse()
    },
    releaseMouse() {
      // #ifdef H5
      if (this.mouseMove) window.removeEventListener('mousemove', this.mouseMove)
      if (this.mouseUp) window.removeEventListener('mouseup', this.mouseUp)
      this.mouseMove = this.mouseUp = null
      // #endif
    },
    onKey(handle, event) {
      const direction = ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 0
      if (!direction) return
      event.preventDefault?.()
      if (handle === 'lower') this.lower = Math.max(this.min, Math.min(this.upper, this.lower + direction))
      else this.upper = Math.min(this.max, Math.max(this.lower, this.upper + direction))
    },
    confirm() { this.$emit('confirm', [this.lower, this.upper]); this.$refs.sheet.close() },
    confirmUnlimited() { this.$emit('confirm', null); this.$refs.sheet.close() }
  }
}
</script>

<style scoped>
.age-picker { padding: 4px 24px 24px; }
.age-value { text-align: center; color: var(--primary); font-size: var(--font-display); font-weight: 600; margin: 8px 0 18px; }
.age-value text { font-size: var(--font-control); font-weight: 400; color: var(--muted); }
.range-touch { height: 52px; padding: 24px 0; margin: 0 14px; box-sizing: border-box; touch-action: none; user-select: none; }
.age-track { position: relative; height: 4px; border-radius: 4px; background: var(--line); }
.range-fill { position: absolute; height: 4px; background: var(--primary); border-radius: 4px; }
.range-thumb { position: absolute; top: -20px; width: 44px; height: 44px; transform: translateX(-50%); display: flex; align-items: center; justify-content: center; cursor: grab; }
.range-thumb > view { width: 24px; height: 24px; background: white; border: 2px solid var(--primary); border-radius: 50%; box-shadow: 0 2px 6px #18213122; }
.range-thumb.dragging > view, .range-thumb:focus-visible > view { box-shadow: 0 0 0 6px var(--primary-soft); }
.range-scale { display: flex; justify-content: space-between; color: var(--muted); font-size: var(--font-caption); margin: 2px 2px 20px; }
.range-actions { display: flex; gap: 12px; margin-top: 24px; }
.range-actions button { flex: 1; margin: 0; }
.range-actions .secondary { background: var(--primary-soft); color: var(--primary); }
</style>
