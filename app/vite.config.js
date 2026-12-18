import { defineConfig, loadEnv } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  if (mode === 'demo') {
    const env = loadEnv(mode, process.cwd())
    if (process.env.UNI_PLATFORM !== 'h5') throw new Error('演示构建仅支持手机网页')
    if (!/^\/demo-[a-f0-9]{16}\/$/.test(env.VITE_WEB_BASE || '') || env.VITE_API_BASE !== env.VITE_WEB_BASE + 'api') {
      throw new Error('请配置演示版 VITE_WEB_BASE 及同一路径下的 VITE_API_BASE')
    }
    process.env.UNI_H5_BASE = env.VITE_WEB_BASE
  }
  return {
    plugins: [uni()],
    optimizeDeps: { include: ['../cloudfunctions/api/contact-text.cjs', '../cloudfunctions/api/birth-month.cjs'] },
    build: { commonjsOptions: { include: [/node_modules/, /(?:contact-text|birth-month)\.cjs$/] } }
  }
})
