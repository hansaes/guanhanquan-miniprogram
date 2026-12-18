const fs = require('node:fs')
const path = require('node:path')

// 微信会生成编译辅助文件，给 1.5 MiB 的主包检查预留空间。
const MAIN_BUDGET = Math.floor(1.35 * 1024 * 1024)
const MEDIA_LIMIT = 200 * 1024
const MEDIA_FILE = /\.(?:png|jpe?g|gif|webp|bmp|svg|ico|avif|mp3|aac|m4a|wav|ogg|flac|amr|silk)$/i
function checkPackage(dist = path.resolve(__dirname, '../dist/production/mp-weixin')) {
  const files = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else files.push({ file: path.relative(dist, file), bytes: fs.statSync(file).size })
    }
  }
  walk(dist)
  const app = JSON.parse(fs.readFileSync(path.join(dist, 'app.json'), 'utf8'))
  if (app.lazyCodeLoading !== 'requiredComponents') throw new Error('微信小程序未启用组件按需注入')
  const media = files.filter(item => MEDIA_FILE.test(item.file))
  const mediaBytes = media.reduce((sum, item) => sum + item.bytes, 0)
  const mediaSize = `${(mediaBytes / 1024).toFixed(1)} KB`
  if (mediaBytes > MEDIA_LIMIT) {
    const largest = media.sort((a, b) => b.bytes - a.bytes).slice(0, 5)
    throw new Error(`图片和音频合计 ${mediaSize}，超过 200 KB。较大文件：${largest.map(item => item.file).join('、')}`)
  }
  const roots = (app.subPackages || app.subpackages || []).map(({ root }) => path.join(root, path.sep))
  const mainFiles = files.filter(item => !roots.some(root => item.file.startsWith(root)))
  const total = mainFiles.reduce((sum, item) => sum + item.bytes, 0)
  const config = JSON.parse(fs.readFileSync(path.join(dist, 'project.config.json'), 'utf8'))
  for (const field of ['minified', 'minifyWXSS', 'minifyWXML']) {
    if (config.setting?.[field] !== true) throw new Error(`小程序打包必须开启 ${field}`)
  }
  if (config.setting?.uploadWithSourceMap !== false) throw new Error('小程序包应关闭 uploadWithSourceMap')
  if (fs.existsSync(path.join(dist, 'cloudfunctions'))) throw new Error('云函数源码不能放在小程序产物内')
  for (const file of ['api/paid-command.js', 'utils/contact-text.js']) {
    if (!fs.existsSync(path.join(dist, file)) || !config.packOptions?.include?.some(item => item.type === 'file' && item.value === file)) {
      throw new Error(`运行时模块缺失或未强制包含：${file}`)
    }
  }
  console.log(`主包源码 ${(total / 1024).toFixed(1)} KB，预算 ${(MAIN_BUDGET / 1024).toFixed(1)} KB，图片和音频合计 ${mediaSize}，组件按需注入检查通过`)
  if (total > MAIN_BUDGET) {
    console.error(mainFiles.sort((a, b) => b.bytes - a.bytes).slice(0, 10).map(item => `${(item.bytes / 1024).toFixed(1)} KB  ${item.file}`).join('\n'))
    throw new Error('小程序主包超过体积预算，请精简资源或分包后再构建')
  }
  return total
}
if (require.main === module) checkPackage()
module.exports = { checkPackage }
