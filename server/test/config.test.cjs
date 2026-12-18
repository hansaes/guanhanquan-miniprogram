'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { loadConfig } = require('../config.cjs')

function environment(overrides = {}) {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost/ghq_test',
    ADMIN_SECRET: 'a'.repeat(32),
    USER_TOKEN_SECRET: 'u'.repeat(32),
    CONTACT_KEY: 'c'.repeat(32),
    PHONE_SALT: 'p'.repeat(32),
    PUBLIC_BASE_URL: 'https://example.test/api',
    ...overrides
  }
}

test('production requires HTTPS by default', () => {
  assert.equal(loadConfig(environment()).production, true)
  for (const value of [undefined, '', 'false', '1']) {
    assert.throws(() => loadConfig(environment({
      PUBLIC_BASE_URL: 'http://example.test/api', ALLOW_INSECURE_HTTP: value
    })), /requires HTTPS/)
  }
})

test('debug sessions require an isolated database, URL and explicit strong key', () => {
  assert.equal(loadConfig(environment({ DEBUG_SESSION_KEY: 'd'.repeat(32) })).debugSessionKey, '')
  const debug = {
    DEBUG_MODE: 'true', DEBUG_SESSION_KEY: 'd'.repeat(32),
    DATABASE_URL: 'postgresql://localhost/ghq_debug',
    PUBLIC_BASE_URL: 'https://example.test/sandbox-' + 'a'.repeat(32) + '/api'
  }
  for (const overrides of [{ DEBUG_SESSION_KEY: '' }, { DEBUG_SESSION_KEY: 'short' }, { DATABASE_URL: 'postgresql://localhost/ghq' }, { PUBLIC_BASE_URL: 'https://example.test/api' }]) {
    assert.throws(() => loadConfig(environment({ ...debug, ...overrides })))
  }
  const config = loadConfig(environment({ ...debug, WX_APP_SECRET: 'real-secret', WX_PAY_MCH_ID: 'real-merchant' }))
  assert.equal(config.debugMode, true)
  assert.equal(config.debugSessionKey, debug.DEBUG_SESSION_KEY)
  assert.equal(config.wechat.appSecret, undefined)
  assert.equal(config.wechat.mchId, undefined)
})

test('explicit HTTP debugging preserves production authentication', () => {
  const config = loadConfig(environment({
    PUBLIC_BASE_URL: 'http://example.test/api/',
    ALLOW_INSECURE_HTTP: 'true',
    DEV_LOGIN_KEY: 'development-login-key'
  }))
  assert.equal(config.publicBaseUrl, 'http://example.test/api')
  assert.equal(config.production, true)
  assert.equal(config.devLoginKey, '')
})

test('HTTP debugging still rejects unsupported schemes and credential-bearing URLs', () => {
  for (const url of ['ftp://example.test/api', 'http://user:password@example.test/api', 'http://example.test/other']) {
    assert.throws(() => loadConfig(environment({
      PUBLIC_BASE_URL: url, ALLOW_INSECURE_HTTP: 'true'
    })), /PUBLIC_BASE_URL/)
  }
})
