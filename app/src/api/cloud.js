import {
  CLOUD_ENV,
  API_FUNCTION,
  API_TIMEOUT,
  DEV_API_BASE,
  HTTP_API_BASE,
  HTTP_DEV_LOGIN_KEY,
  DEBUG_SESSION_KEY
} from '../config'
import { clearAuth, promptLogin } from '@/utils/auth'
import { isDebugSessionEnabled, debugClientId } from '@/utils/debug-session'

/** 去掉 undefined / null / 空串，避免被序列化成 "undefined" 传给后端 */
function prune(data) {
  if (!data || typeof data !== 'object') return {}
  const out = {}
  Object.keys(data).forEach((k) => {
    const v = data[k]
    if (v !== undefined && v !== null && v !== '') out[k] = v
  })
  return out
}

let inited = false

export function initCloud() {
  if (HTTP_API_BASE || DEV_API_BASE) return
  if (inited) return
  // #ifdef MP-WEIXIN
  if (!wx.cloud) {
    throw new Error('当前基础库不支持云开发，请在微信开发者工具中开启云开发并升级基础库')
  }
  wx.cloud.init(CLOUD_ENV ? { env: CLOUD_ENV, traceUser: true } : { traceUser: true })
  inited = true
  // #endif
}

/**
 * 调用云函数。返回完整响应体 { success, data, message }，与页面层既有写法保持一致。
 */

/** 统一失败处理：401 引导登录，其余弹提示 */
function handleFailure(body, options = {}) {
  if (body && body.code === 401) {
    clearAuth()
    if (options.authPrompt !== false) promptLogin()
    return
  }
  uni.showToast({ title: (body && body.message) || '请求失败', icon: 'none' })
}

let networkNoticeOpen = false
let lastNetworkNoticeAt = 0

function handleNetworkFailure(err, path, method) {
  const detail = String(err?.errMsg || err?.message || '')
  const timeout = /timeout|timed out|超时/i.test(detail)
  const offline = /offline|internet.disconnected|network.*unavailable|无网络/i.test(detail)
  let domainBlocked = /url not in domain list|domain.*not.*allowed|url.*(https|scheme)|不在.*合法域名/i.test(detail)
  const debugHttp = isDebugSessionEnabled() && /^http:\/\//i.test(HTTP_API_BASE)
  // 扫码预览的手机调试开关独立于开发者工具中的 urlCheck。
  // #ifdef MP-WEIXIN
  if (debugHttp && !timeout && !offline) {
    try {
      const app = wx.getAppBaseInfo()
      const device = wx.getDeviceInfo()
      if (device.platform !== 'devtools' && app.enableDebug === false) domainBlocked = true
    } catch {}
  }
  // #endif
  const message = domainBlocked
    ? (debugHttp ? '请在手机开启调试后重新进入' : '接口域名未通过微信校验')
    : timeout ? '请求超时，请重试' : '网络连接失败，请检查网络'
  const error = Object.assign(new Error(message), err, { message, networkError: true, reported: true })
  // 只记录请求路径和原生原因，不记录请求数据、登录密钥或令牌。
  console.warn('[API request failed]', method, path.split('?')[0], detail.replace(/https?:\/\/\S+/g, '[url]'))
  if (!networkNoticeOpen && Date.now() - lastNetworkNoticeAt >= 3000) {
    lastNetworkNoticeAt = Date.now()
    if (domainBlocked) {
      networkNoticeOpen = true
      uni.showModal({
        title: debugHttp ? '需要开启手机调试' : '接口连接失败',
        content: debugHttp
          ? '当前测试接口使用 HTTP。请在右上角“…”中选择“开发调试 / 打开调试”，退出小程序后重新扫码。'
          : '当前接口未通过微信域名校验，请联系管理员检查服务器域名和 HTTPS 配置。',
        showCancel: false,
        confirmText: '知道了',
        complete() { networkNoticeOpen = false }
      })
    } else {
      uni.showToast({ title: message, icon: 'none' })
    }
  }
  return error
}

function devRequest(path, method, data) {
  // 本地联调固定身份，始终命中种子数据（忽略历史随机 id）
  const openid = 'dev-openid'
  return new Promise((resolve, reject) => {
    uni.request({
      url: DEV_API_BASE + path,
      method,
      data,
      timeout: API_TIMEOUT,
      header: { 'Content-Type': 'application/json', 'X-Openid': openid },
      success(res) {
        const body = res.data
        if (body && (body.success || body.code === 0)) {
          resolve(body)
        } else {
          handleFailure(body)
          reject(body)
        }
      },
      fail(err) {
        uni.showToast({ title: '本地服务未启动或不可达', icon: 'none' })
        reject(err)
      }
    })
  })
}

function httpRequest(path, method, data, options = {}) {
  return new Promise((resolve, reject) => {
    const debugLogin = options.debugSession && isDebugSessionEnabled()
    const token = debugLogin ? '' : uni.getStorageSync('token')
    uni.request({
      url: HTTP_API_BASE + path,
      method,
      data: method === 'GET' ? prune(data) : data,
      timeout: API_TIMEOUT,
      header: {
        'Content-Type': 'application/json',
        ...(debugLogin && DEBUG_SESSION_KEY ? { 'X-Debug-Session-Key': DEBUG_SESSION_KEY } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      success(res) {
        const body = res.data
        if (body && body.success === true) resolve(body)
        else {
          handleFailure(body, options)
          reject(body || new Error('响应格式错误'))
        }
      },
      fail(err) {
        reject(handleNetworkFailure(err, path, method))
      }
    })
  })
}

async function httpLogin(data) {
  if (isDebugSessionEnabled()) {
    const result = await httpRequest('/auth/debug-login', 'POST', { clientId: debugClientId() }, { authPrompt: false, debugSession: true })
    uni.setStorageSync('token', result.data.token)
    return result
  }
  let result
  // #ifdef MP-WEIXIN
  const session = await new Promise((resolve, reject) =>
    uni.login({ provider: 'weixin', success: resolve, fail: reject })
  )
  if (!session.code) throw new Error('未取得微信登录凭证，请重试')
  result = await httpRequest('/auth/login', 'POST', { ...data, code: session.code })
  // #endif
  // #ifndef MP-WEIXIN
  if (!HTTP_DEV_LOGIN_KEY) {
    uni.showToast({ title: '请在微信小程序中登录', icon: 'none' })
    throw new Error('微信登录仅支持小程序；本地开发可配置开发登录密钥')
  }
  result = await httpRequest('/auth/dev-login', 'POST', { key: HTTP_DEV_LOGIN_KEY })
  // #endif
  uni.setStorageSync('token', result.data.token)
  return result
}

export function callApi(path, method = 'GET', data = {}, options = {}) {
  if (HTTP_API_BASE)
    return path === '/auth/login' ? httpLogin(data) : httpRequest(path, method, data, options)
  if (method === 'GET') data = prune(data)
  if (DEV_API_BASE) return devRequest(path, method, data)
  initCloud()
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    wx.cloud.callFunction({
      name: API_FUNCTION,
      data: { path, method, data },
      success(res) {
        const body = res.result
        if (body && (body.success || body.code === 0 || body.code === 200)) {
          resolve(body)
        } else {
          handleFailure(body, options)
          reject(body)
        }
      },
      fail(err) {
        uni.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
        reject(err)
      }
    })
    // #endif

    // #ifndef MP-WEIXIN
    reject(new Error('云函数仅支持微信小程序端调用'))
    // #endif
  })
}

/**
 * 上传文件到云存储，返回 fileID。
 */
export function uploadToCloud(filePath, dir = 'upload') {
  if (HTTP_API_BASE) {
    return new Promise((resolve, reject) => {
      uni.uploadFile({
        url: HTTP_API_BASE + '/files?dir=' + encodeURIComponent(dir),
        filePath,
        name: 'file',
        header: { Authorization: 'Bearer ' + (uni.getStorageSync('token') || '') },
        timeout: API_TIMEOUT,
        success(res) {
          try {
            const body = JSON.parse(res.data)
            if (!body.success) {
              handleFailure(body)
              reject(body)
              return
            }
            resolve(body.data.url)
          } catch (error) {
            reject(error)
          }
        },
        fail(err) {
          reject(handleNetworkFailure(err, '/files', 'POST'))
        }
      })
    })
  }
  if (DEV_API_BASE) {
    // 本地联调没有云存储，直接用临时路径占位，便于走通界面
    return Promise.resolve(filePath)
  }
  initCloud()
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    const ext = (filePath.match(/\.[a-zA-Z0-9]+$/) || ['.jpg'])[0]
    const cloudPath = `${dir}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success(res) {
        resolve(res.fileID)
      },
      fail(err) {
        uni.showToast({ title: '上传失败', icon: 'none' })
        reject(err)
      }
    })
    // #endif

    // #ifndef MP-WEIXIN
    reject(new Error('云存储仅支持微信小程序端调用'))
    // #endif
  })
}
