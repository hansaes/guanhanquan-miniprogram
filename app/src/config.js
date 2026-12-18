// 云开发环境配置。留空表示使用微信开发者工具里选定的默认环境。
export const CLOUD_ENV = ''

// 云函数名（单入口 + 路由）
export const API_FUNCTION = 'api'

// 接口超时（毫秒）
export const API_TIMEOUT = 15000
// 独立 PostgreSQL API，部署时填写 HTTPS 域名及 /api 前缀。
export const HTTP_API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
export const HTTP_DEV_LOGIN_KEY = import.meta.env.DEV ? (import.meta.env.VITE_DEV_LOGIN_KEY || '') : ''
// 专用调试构建连接独立测试环境；正常发布构建不包含调试凭据。
export const DEBUG_SESSION_KEY = import.meta.env.MODE === 'debug'
  ? (import.meta.env.VITE_DEBUG_SESSION_KEY || '') : ''
// 网页演示账号由同源网关创建，浏览器不携带服务端测试密钥。
export const WEB_DEMO_MODE = import.meta.env.MODE === 'demo'
// 本地联调地址：构建时通过环境变量注入，正常发布构建为空
export const DEV_API_BASE = import.meta.env.VITE_LOCAL_API || ''
