import { DEBUG_SESSION_KEY, HTTP_API_BASE, WEB_DEMO_MODE } from '@/config'

export function isDebugSessionEnabled() {
  if (!HTTP_API_BASE) return false
  let enabled = false
  // #ifdef H5
  enabled = WEB_DEMO_MODE || !!DEBUG_SESSION_KEY
  // #endif
  // #ifdef MP-WEIXIN
  try {
    enabled = !!DEBUG_SESSION_KEY && wx.getAccountInfoSync().miniProgram.envVersion === 'develop'
  } catch {
    return false
  }
  // #endif
  return enabled
}

export function debugClientId() {
  let id = uni.getStorageSync('ghq_debug_client')
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(id)) {
    id = 'device-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2)
    uni.setStorageSync('ghq_debug_client', id)
  }
  return id
}

export function resetDebugClient() {
  uni.removeStorageSync('ghq_debug_client')
}
