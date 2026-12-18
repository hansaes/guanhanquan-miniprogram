# IP 联调与管理后台部署

本文使用 `192.0.2.1`、`admin.example.com` 和 `example_admin` 作为联调示例。
部署前在 Nginx 模板和环境配置中替换为实际地址和账号。
后台使用独立随机路径，入口与登录凭据保存在本机受保护的 `.local/` 目录。

服务器使用 Node.js 22、PostgreSQL 17、Nginx、Caddy 和 systemd。API 监听
`127.0.0.1:3001`，PostgreSQL 仅监听本机。Caddy 在 443 端口提供小程序 HTTPS，
Nginx 在 80 端口处理管理后台、联调入口和 API 域名的 HTTPS 跳转。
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
PUBLIC_BASE_URL=https://api.xiamenrencai.cn/api
CORS_ORIGINS=http://192.0.2.1,http://admin.example.com
ALLOW_INSECURE_HTTP=false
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
微信开发者工具导入仓库根目录即可预览和上传正式产物 `app/dist/production/mp-weixin/`。联调时单独导入 `app/dist/build/mp-weixin/`。正式后台产物为 `admin/dist/`，测试后台 `npm run build:debug` 的产物为 `admin/dist-debug/`。

## 管理内容与图片

公告和轮播支持新增、查询、编辑、启停及删除；工种支持新增、编辑、排序、停用。
培训和保险支持新增、编辑、查询、上下架，历史报名/购买记录保留。
小程序内容、标签选项、费用与奖励通过原有管理页面维护。

轮播图和课程封面可直接上传 PNG、JPEG、WebP，单张最多 5 MB。
上传时禁用保存，失败保留原图；上传成功后保存表单才发布到业务内容。
数据库迁移 `003_admin_uploads.sql` 为图片增加管理员归属，每张图片只能归属于
一个小程序用户或一个管理员。图片落盘到持久化目录，业务字段保存稳定文件 ID，
API 返回短期签名链接。启用的轮播和课程封面可供小程序读取，私有附件仍检查权限。

## Caddy 与微信 HTTPS

`api.xiamenrencai.cn` 解析到服务器，公网 TCP 443 由 Caddy 独占。
使用 [Caddy 官方软件包](https://caddyserver.com/docs/install) 和本目录的
`Caddyfile`。在已有 Nginx 的机器上安装时，先用 `sudo systemctl mask --runtime caddy.service`
阻止默认站点抢占 80，安装完成并写好配置后再解除临时屏蔽。
`nginx-api-https.conf` 仅供单独使用 Nginx 的部署参考，与 Caddy 互斥。

```sh
sudo install -m 0644 Caddyfile /etc/caddy/Caddyfile
sudo -Hu caddy caddy validate --config /etc/caddy/Caddyfile
sudo systemctl unmask --runtime caddy.service
sudo systemctl enable --now caddy
sudo systemctl reload caddy
curl -fsS https://api.xiamenrencai.cn/api/content/ui
```

Caddy 通过 TCP 443 的 TLS-ALPN-01 申请和续签证书。保留 `caddy` 用户的
`/var/lib/caddy` 数据目录。HTTPS 验证通过后，按 `nginx-http.conf` 中 API
域名的 `server` 块配置 308 跳转，执行 `sudo nginx -t && sudo systemctl reload nginx`。
保留现场后台和测试站点的路径与配置。HTTPS 仅代理 `/api/*`，管理接口和调试登录返回 404。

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
sudo systemctl status guanhanquan-api caddy nginx postgresql
sudo journalctl -u caddy -n 30 --no-pager
sudo journalctl -u guanhanquan-api -n 50 --no-pager
curl -fsS http://127.0.0.1:3001/health
curl -fsS https://api.xiamenrencai.cn/api/banners/list
sudo nginx -t
```

更新前备份数据库、上传目录和服务配置，数据库迁移通过后再切换 `current` 并重启 API。
回退应用前检查迁移兼容性。测试通过 `TEST_DATABASE_URL` 使用随机隔离 schema，
完成后自动删除，避免把验收内容写入业务数据。
