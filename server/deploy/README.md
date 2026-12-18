# IP 联调与管理后台部署

本文使用 `192.0.2.1`、`admin.example.com` 和 `example_admin` 作为联调示例。
部署前在 Nginx 模板和环境配置中替换为实际地址和账号。
后台使用独立随机路径，入口与登录凭据保存在本机受保护的 `.local/` 目录。

服务器使用 Node.js 22、PostgreSQL 17、Nginx 和 systemd。API 监听
`127.0.0.1:3001`，PostgreSQL 仅监听本机，公网通过 Nginx 的 80 端口访问。
后台根路径及常见管理路径返回 404；管理员接口仍须登录令牌，登录有按 IP 限流
和连续错误密码锁定。随机路径只减少入口暴露，权限控制由服务端负责。

## 目录与服务

- `/opt/guanhanquan/releases/<版本>/`：后端、共享业务模块和 `admin-dist`。
- `/opt/guanhanquan/current`：当前版本软链接。
- `current/admin-site/<随机路径>`：指向同版本 `admin-dist` 的相对软链接。
- `/etc/guanhanquan/api.env`：服务配置，`root:ghq 0640`。
- `/var/lib/guanhanquan/uploads`：持久化图片目录，由 `ghq` 用户写入。
- `/var/backups/guanhanquan/`：更新前的数据库、环境文件与 Nginx 配置备份，仅 root 可读。
- `guanhanquan-api.service`：使用专用 `ghq` 用户运行，开机启动。

Nginx 模板 `nginx-http.conf` 中的 `__ADMIN_PATH__` 必须替换为实际随机路径
（包含开头、结尾的 `/`），与前端 `VITE_PUBLIC_PATH` 一致。
生成后的配置安装到 `/etc/nginx/sites-available/guanhanquan` 并启用。
服务单元安装到 `/etc/systemd/system/guanhanquan-api.service`。

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
PUBLIC_BASE_URL=http://192.0.2.1/api
CORS_ORIGINS=http://192.0.2.1,http://admin.example.com
ALLOW_INSECURE_HTTP=true
UPLOAD_DIR=/var/lib/guanhanquan/uploads
ADMIN_INIT_USERNAME=example_admin
```

数据库连接、独立签名/加密密钥、`WX_APP_ID` 和 `WX_APP_SECRET` 同时保存在服务端
环境文件中。首次建号可配置 `ADMIN_INIT_PASSWORD`，建号完成后删除该配置。
数据库保存 scrypt 密码散列。更改已有管理员账号需更新数据库，初始化变量不会
覆盖已有账号。生产模式禁用 `/api/auth/dev-login`。

## 前端构建

小程序正式接口由 `app/.env.production` 配置。本机如有旧的 `app/.env.production.local`，移除其中的 IP 地址覆盖项后重新构建。

```dotenv
VITE_API_BASE=https://api.xiamenrencai.cn/api
```

`admin/.env.production.local`（以下路径替换为实际值）：

```dotenv
VITE_API_BASE=/api
VITE_PUBLIC_PATH=/<随机路径>/
VITE_ROUTER_HISTORY=hash,/<随机路径>/
```

分别在 `app` 目录执行 `npm run build:mp-weixin`，在 `admin` 目录执行
`npm run typecheck`、`npm run build`。管理员页面通过同源 `/api` 请求接口。
小程序正式产物为 `app/dist/production/mp-weixin/`，在微信开发者工具中导入该目录上传；根目录微信项目的 `app/dist/build/mp-weixin/` 保留给独立测试环境。正式后台产物为 `admin/dist/`，测试后台 `npm run build:debug` 的产物为 `admin/dist-debug/`。

## 管理内容与图片

公告和轮播支持新增、查询、编辑、启停及删除；工种支持新增、编辑、排序、停用。
培训和保险支持新增、编辑、查询、上下架，历史报名/购买记录保留。
小程序内容、标签选项、费用与奖励通过原有管理页面维护。

轮播图和课程封面可直接上传 PNG、JPEG、WebP，单张最多 5 MB。
上传时禁用保存，失败保留原图；上传成功后保存表单才发布到业务内容。
数据库迁移 `003_admin_uploads.sql` 为图片增加管理员归属，每张图片只能归属于
一个小程序用户或一个管理员。图片落盘到持久化目录，业务字段保存稳定文件 ID，
API 返回短期签名链接。启用的轮播和课程封面可供小程序读取，私有附件仍检查权限。

## 真机与域名切换

HTTP/IP 用于当前联调，微信开发者工具需开启“不校验合法域名、TLS 版本及 HTTPS
证书”，手机使用真机调试/调试模式。真实微信登录仍需手机取得有效 `wx.login` code。
发布前配置 HTTPS 和小程序合法域名，不能将 HTTP/IP 作为正式上线配置。

小程序统一使用 `api.xiamenrencai.cn`。在腾讯云确认该域名的备案接入状态，
将匹配的证书链和私钥安装至 `nginx-api-https.conf` 指定的位置，或将模板路径
改为实际证书路径。启用该 HTTPS 站点，执行 `nginx -t` 后重载，在安全组及
防火墙允许 HTTPS 443。该站点仅转发 `/api/` 下的小程序接口，管理后台继续使用自己的入口。

正式服务的 `PUBLIC_BASE_URL` 设为 `https://api.xiamenrencai.cn/api`，
`ALLOW_INSECURE_HTTP` 设为 `false`，重启 API 后新返回的文件链接使用同一域名。
在微信公众平台将 `https://api.xiamenrencai.cn` 加入 request、uploadFile 和
downloadFile 合法域名。用公网访问 `https://api.xiamenrencai.cn/api/content/ui`，
确认返回项目 JSON，再用开启域名校验的正式构建验证请求、图片上传和读取。

旧 HTTP 站点仍为管理后台和 IP 联调提供接口。后台切换到自己的 HTTPS 域名、
确认旧客户端迁移完成后，可从该站点的 `server_name` 移除公网 IP，让 IP 请求
落入默认拒绝站点。若需保护源站 IP，应将 API 流量经过反向代理或 WAF，
并在源站安全组限制业务端口只接受可信代理回源。

## 运维与验证

```sh
sudo systemctl status guanhanquan-api nginx postgresql
sudo journalctl -u guanhanquan-api -n 50 --no-pager
curl -fsS http://192.0.2.1/health
sudo nginx -t
```

更新前备份数据库、上传目录和服务配置，数据库迁移通过后再切换 `current` 并重启 API。
回退应用前检查迁移兼容性。测试通过 `TEST_DATABASE_URL` 使用随机隔离 schema，
完成后自动删除，避免把验收内容写入业务数据。
