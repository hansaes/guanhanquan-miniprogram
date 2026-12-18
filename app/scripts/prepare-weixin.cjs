// 小程序产物只包含客户端文件；云函数通过仓库根目录项目单独管理。
const fs = require('node:fs')
const path = require('node:path')
const { checkPackage } = require('./check-mp-package.cjs')

const mode = process.argv[2] || 'build'
if (!['build', 'dev', 'production'].includes(mode)) throw new Error('构建目录必须是 build、dev 或 production')
const distRoot = path.resolve(__dirname, '../dist')
const dist = fs.realpathSync(path.join(distRoot, mode, 'mp-weixin'))
const relative = path.relative(distRoot, dist)
if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('产物目录超出 app/dist')

// 清理旧构建留下的服务端源码和当前页面未使用的素材。源文件保留。
for (const relative of ['cloudfunctions', 'static/img/default/shili.png', 'static/img/share.png', 'static/img/default-avatar.png']) {
  const target = path.join(dist, relative)
  fs.rmSync(target, { recursive: true, force: true })
}
const configPath = path.join(dist, 'project.config.json')
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
delete config.cloudfunctionRoot
if (mode === 'production') config.setting.urlCheck = true
if (mode === 'build') config.projectname = '核电海工（调试版）'
fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')

checkPackage(dist)

// uni-app 会先清空目录再写回文件。微信工具可能把重建识别为新增，
// 继续复用上一次的编译结果。构建完成后为脚本补发一次原路径修改事件。
if (mode === 'production') {
  const now = new Date()
  for (const file of fs.readdirSync(dist, { recursive: true })) {
    if (file.endsWith('.js')) fs.utimesSync(path.join(dist, file), now, now)
  }
}
