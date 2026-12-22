# 自托管：部署自己的校园台

> 本步骤选用即可。只想在本地使用网页，无需部署。每个使用者必须拥有自己的独立站点、数据库和凭据，不能使用别人的账号或站点。

## 准备

- 一个自己的 Cloudflare 账户，能够创建 Pages 项目和 D1 数据库。
- 从 Release 下载 `Campus-Desk-Community-cloudflare.zip`，或下载本仓库源码自行构建。离线网页 ZIP 没有同步后端，不可用于此步骤。
- 一个你能保管的长随机密码（至少 32 个字符）。

使用源码时（需要 Python 3.9+ 与 Node.js，推荐 Node 24），在仓库根目录执行：

```bash
python3 scripts/build.py
```

输出：

- `dist/offline/index.html`：离线网页。
- `dist/cloudflare/`：云端静态文件与 Worker。

直接打开离线网页，或从仓库根目录运行本地预览：

```bash
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist/offline
```

访问 `http://127.0.0.1:8080`。这只是本地预览，不会打开在线同步。

## 1. 创建独立数据库

进入 Cloudflare 控制台，在 D1 数据库中建立一个属于自己的新数据库。打开它的 Console，按以下编号顺序执行迁移：

1. `server/migrations/0001_campus_state.sql`
2. `server/migrations/002_notification_inbox.sql`

请从本仓库获取对应版本的 SQL 文件；不要复用已有的个人业务数据库。只需要建立表，不需要填入个人数据，首次初始化放在网页中完成。

## 2. 创建 Pages 站点

1. 在 Cloudflare 的 Workers & Pages 中创建自己的 Pages 项目，选择 Direct Upload。
2. 上传 `dist/cloudflare/` 中全部文件，包括 `_worker.js`。如果上传的是 Release zip，确认压缩包里是这些文件，并且 `_worker.js` 和 `index.html` 在根目录。
3. 记下 Cloudflare 分配的 HTTPS 地址（形式为 `https://<你的项目名>.pages.dev`），或者使用你自行配置的 HTTPS 自定义域名。
4. 在这个项目的生产环境 Settings / Bindings 中添加 D1 数据库绑定，在变量名处填 `DB`，选择刚创建的数据库。
5. 为同一生产环境设置两个变量：
   - `APP_ORIGIN`：你自己的完整 HTTPS 源地址，例如 `https://campus.example.com`。不要加结尾斜杠、路径和查询参数。
   - `CAMPUS_LOGIN_KEY`：你自行生成的至少 32 字符随机密码，使用加密 Secret 保存，不提交到源码。
6. 重新部署，令新的绑定和配置生效。

如果初次上传时还未配置上述项，不要使用站点填写个人数据；先完成全部配置并重新部署。

## 3. 首次初始化和同步

1. 访问自己站点的 HTTPS 地址。网页登录用户名为 `campus`，密码为你设置的 `CAMPUS_LOGIN_KEY`。
2. 在网页确认是自己的新实例，进入「我的 → 同步与版本」。只有你确认首次初始化时才将当前本地状态保存进新的数据库。初始化前最好先导出本地备份；若已有其他设备的数据，不要直接覆盖。
3. 在其他自己的设备打开完全相同的 HTTPS 地址，使用同一凭据，按网页提示同步。
4. 先用虚构待办测试新增、读取与同步，再正常使用。

不要公开生产站点凭据。它是单人自托管服务，不是可供多人注册的 SaaS。

## 4. 选用 Android 消息助手

初次初始化完成后，可在网页「今天 → 手机消息」生成专用配对令牌，只把它填进自己手机上的社区版助手，并明确设置同一个 HTTPS 源地址。详细步骤见 [Android 使用与排查](android-guide.md)。

## 更新与备份

- 更新前先导出网页数据，并保留能够恢复的数据库备份；检查新版本是否有迁移。
- 重新构建或上传对应版本的网页文件，不要删除数据库，不要把自己的密钥提交到 GitHub。
- 如果更换站点域名，同步配置、配对和书签均需随之更新。
- 如果手机丢失或不需要上传提醒，在网页中撤销配对令牌，更换网站密码时也要确保其他个人设备随后使用正确的新密码。

## 排查

- 站点提示未配置：核对生产环境的变量、Secret、数据库绑定与重新部署状态。
- 无法登录：确认使用你自己创建的站点及密码；不要在公开 Issue 粘贴密码或私有网址。
- 网页可打开但无法同步：检查数据库迁移、HTTPS 源地址是否一致，是否已完成首次初始化。
- 网页消息收件箱为空：先检查 [Android 诊断](android-guide.md)，网页已配对不能证明手机收到了系统通知。

控制台的选项可能因 Cloudflare 更新而变化，具体服务限制与使用费用以其官方说明为准。

## 开发验证（可选）

在仓库根目录运行以下命令（Node 22.13+，推荐 Node 24）：

```bash
node web/tests.cjs
node server/tests/state.test.mjs
node server/tests/notification.test.mjs
```

如需运行浏览器回归测试，安装 Python Playwright 和 Chromium 后执行 `python3 scripts/smoke.py`。仅使用测试环境和虚构数据，勿将线上个人实例当作测试目标。本次发行的网页逻辑及后端回归测试已通过；由于构建环境没有可用 Chromium，浏览器冒烟测试脚本未实际运行。社区版未实际部署到真实的新 Cloudflare 账户。

## 官方参考

- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [Pages 使用 D1 数据库](https://developers.cloudflare.com/d1/best-practices/use-d1-from-pages/)
- [Cloudflare D1 文档](https://developers.cloudflare.com/d1/)
