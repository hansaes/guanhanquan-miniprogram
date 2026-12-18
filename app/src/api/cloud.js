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

const startupRequests = {
  '/content/ui': '首页配置',
  '/banners/list': '首页轮播',
  '/users/profile': '个人资料',
  '/jobs/list': '岗位列表'
}

function networkDetails(path, detail, errno, domainBlocked) {
  // #ifdef MP-WEIXIN
  const label = startupRequests[path] || (domainBlocked ? '接口请求' : '')
  if (!label) return ''
  let version
  try {
    version = wx.getAccountInfoSync().miniProgram.envVersion
  } catch {}
  if (version === 'release' || (version === 'develop' && DEBUG_SESSION_KEY)) return ''
  const environment = { trial: '体验版', develop: '开发版' }[version] || '版本未知'
  // 只展示公开域名和固定字段，调试地址、用户参数与原始错误均不进入弹窗。
  const host = HTTP_API_BASE.match(/^https:\/\/([a-z0-9.-]+)(?:\/|$)/i)?.[1] || '测试接口'
  const code = detail.match(/\bERR_[A-Z0-9_]+\b|\bCode=-?\d+\b/)?.[0]
  const reason = [label, Number.isInteger(errno) ? errno : null, code].filter(Boolean).join(' · ')
  return `${reason}\n${host}\n${environment} ${__MP_BUILD_ID__}`
  // #endif
  // #ifndef MP-WEIXIN
  return ''
  // #endif
}

function handleNetworkFailure(err, path, method) {
  // iOS 的 NSErrorFailingURLStringKey 也会带上 https 地址，先移除地址再分类。
  const detail = String(err?.errMsg || err?.message || '').replace(/https?:\/\/\S+/gi, '[url]')
  const endpoint = path.split('?')[0]
  const timeout = /timeout|timed out|timed_out|超时/i.test(detail)
  const offline = /offline|internet.disconnected|network.*unavailable|无网络/i.test(detail)
  const dns = /ERR_NAME_NOT_RESOLVED|ERR_DNS_|unknownhost|cannot find host|域名解析失败/i.test(detail)
  const tls = /ERR_CERT_|ERR_SSL_|ssl handshake|ssl hand shake|tls handshake|certificate|证书/i.test(detail)
  let domainBlocked = err?.errno === 600002 || /url not in domain list|domain (?:is )?not allowed|url (?:must|should) (?:be|start with) https|invalid url scheme|不在.*合法域名/i.test(detail)
  const debugHttp = isDebugSessionEnabled() && /^http:\/\//i.test(HTTP_API_BASE)
  // 扫码预览的手机调试开关独立于开发者工具中的 urlCheck。
  // #ifdef MP-WEIXIN
  if (debugHttp && !timeout && !offline && !dns && !tls) {
    try {
      const app = wx.getAppBaseInfo()
      const device = wx.getDeviceInfo()
      if (device.platform !== 'devtools' && app.enableDebug === false) domainBlocked = true
    } catch {}
  }
  // #endif
  let message = '网络连接失败，请检查网络'
  if (domainBlocked) message = debugHttp ? '请在手机开启调试后重新进入' : '接口域名未通过微信校验'
  else if (timeout) message = '请求超时，请重试'
  else if (dns) message = '域名解析失败，请检查网络'
  else if (tls) message = '安全连接失败，请检查网络'
  const error = Object.assign(new Error(message), err, { message, networkError: true, reported: true })
  console.warn('[API request failed]', method, endpoint, err?.errno, detail)
  if (!networkNoticeOpen && Date.now() - lastNetworkNoticeAt >= 3000) {
    lastNetworkNoticeAt = Date.now()
    const diagnostic = networkDetails(endpoint, detail, err?.errno, domainBlocked)
    if (domainBlocked || diagnostic) {
      let content = message
      if (domainBlocked) {
        content = debugHttp
          ? '当前测试接口使用 HTTP。请在右上角“…”中选择“开发调试 / 打开调试”，退出小程序后重新扫码。'
          : '微信拦截了请求，请联系管理员检查服务器域名和 HTTPS 配置。'
      }
      networkNoticeOpen = true
      uni.showModal({
        title: domainBlocked && debugHttp ? '需要开启手机调试' : '接口连接失败',
        content: diagnostic ? `${content}\n${diagnostic}` : content,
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
