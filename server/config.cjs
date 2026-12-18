const fs = require('node:fs')
const path = require('node:path')

function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production'
  const required = name => {
    if (!env[name]) throw new Error('Missing configuration: ' + name)
    return env[name]
  }
  const secret = name => {
    const value = required(name)
    if (value.length < 32) throw new Error(name + ' must contain at least 32 characters')
    return value
  }
  const config = {
    production,
    databaseUrl: required('DATABASE_URL'),
    adminSecret: secret('ADMIN_SECRET'),
    userSecret: secret('USER_TOKEN_SECRET'),
    contactKey: secret('CONTACT_KEY'),
    phoneSalt: secret('PHONE_SALT'),
    adminInitPassword: env.ADMIN_INIT_PASSWORD || '',
    adminInitUsername: env.ADMIN_INIT_USERNAME || 'admin',
    port: Number(env.PORT || 3001),
    host: env.HOST || '127.0.0.1',
    publicBaseUrl: required('PUBLIC_BASE_URL').replace(/\/$/, ''),
    origins: (env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174,http://localhost:5175').split(',').map(s => s.trim()).filter(Boolean),
    uploadDir: path.resolve(env.UPLOAD_DIR || path.join(__dirname, 'uploads')),
    devLoginKey: production ? '' : (env.DEV_LOGIN_KEY || ''),
    debugMode: env.DEBUG_MODE === 'true',
    debugSessionKey: env.DEBUG_MODE === 'true' ? secret('DEBUG_SESSION_KEY') : ''
  }
  if (config.adminSecret === config.userSecret) throw new Error('Admin and user token secrets must differ')
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(config.adminInitUsername)) throw new Error('Invalid ADMIN_INIT_USERNAME')
  if (config.adminInitPassword && config.adminInitPassword.length < 12) throw new Error('ADMIN_INIT_PASSWORD requires 12 characters')
  if (config.devLoginKey && config.devLoginKey.length < 16) throw new Error('DEV_LOGIN_KEY requires 16 characters')
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error('Invalid PORT')
  const base = new URL(config.publicBaseUrl)
  const validPath = config.debugMode ? /^\/sandbox-[a-f0-9]{32}\/api$/.test(base.pathname) : base.pathname === '/api'
  if (!validPath || base.search || base.hash || base.username || base.password) throw new Error('Invalid PUBLIC_BASE_URL API path')
  if (config.debugMode && !/^\/[a-zA-Z0-9_]+_debug$/.test(new URL(config.databaseUrl).pathname)) {
    throw new Error('DEBUG_MODE requires a separate database ending in _debug')
  }
  if (!['http:', 'https:'].includes(base.protocol)) throw new Error('PUBLIC_BASE_URL requires HTTP or HTTPS')
  if (production && base.protocol !== 'https:' && env.ALLOW_INSECURE_HTTP !== 'true') {
    throw new Error('PUBLIC_BASE_URL requires HTTPS in production; temporary device debugging requires ALLOW_INSECURE_HTTP=true')
  }
  if (config.origins.includes('*')) throw new Error('CORS_ORIGINS must list explicit origins')
  const pem = key => env[key] ? fs.readFileSync(env[key], 'utf8') : ''
  config.wechat = {
    appId: env.WX_APP_ID || '', appSecret: env.WX_APP_SECRET || '',
    mchId: env.WX_PAY_MCH_ID || '', merchantSerial: env.WX_PAY_MERCHANT_SERIAL || '',
    merchantPrivateKey: pem('WX_PAY_PRIVATE_KEY_PATH'), apiV3Key: env.WX_PAY_API_V3_KEY || '',
    platformCertificate: pem('WX_PAY_PLATFORM_CERT_PATH'),
    platformPublicKey: pem('WX_PAY_PLATFORM_PUBLIC_KEY_PATH'), platformSerial: env.WX_PAY_PLATFORM_SERIAL || '',
    notifyUrl: env.WX_PAY_NOTIFY_URL || '', allowedFileOrigins: [base.origin]
  }
  if (config.debugMode) config.wechat = { allowedFileOrigins: [base.origin] }
  return config
}
module.exports = { loadConfig }
