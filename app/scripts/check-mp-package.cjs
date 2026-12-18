const fs = require('node:fs')
const path = require('node:path')

// 微信还会生成编译辅助文件，前端原始文件必须留有余量。
const SOURCE_BUDGET = Math.floor(1.8 * 1024 * 1024)
function checkPackage(dist = path.resolve(__dirname, '../dist/build/mp-weixin')) {
  const files = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else files.push({ file: path.relative(dist, file), bytes: fs.statSync(file).size })
    }
  }
  walk(dist)
  const total = files.reduce((sum, item) => sum + item.bytes, 0)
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
  console.log(`小程序源码文件共 ${(total / 1024).toFixed(1)} KB，预算 ${(SOURCE_BUDGET / 1024).toFixed(1)} KB（为微信编译留余量）`)
  if (total > SOURCE_BUDGET) {
    console.error(files.sort((a, b) => b.bytes - a.bytes).slice(0, 10).map(item => `${(item.bytes / 1024).toFixed(1)} KB  ${item.file}`).join('\n'))
    throw new Error('小程序源码超过体积预算，请精简资源或分包后再构建')
  }
  return total
}
if (require.main === module) checkPackage()
module.exports = { checkPackage }
