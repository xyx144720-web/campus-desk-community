# 校园台社区版 · Android 消息助手 1.0.0

一个为你自己手机使用的通知分类工具。独立 Android 应用（包名 `io.github.campusdesk.community`，Android 11+），没有内置服务器、私人账号或统计服务。默认暂停采集与联网；可单独离线查看分类提醒，或者连接你自己部署的校园台同步服务。社区版可以和其他独立版本并存，但不会迁移其数据。

## 安装和使用

1. 从 GitHub Release 下载 `CampusDesk-Community-Android-1.0.0.apk`，安装并打开「校园台社区版·消息助手」。在系统提示中仅授权你理解且同意的权限；如果设备限制通知读取，请遵守系统限制。
2. 在 App 点击「打开通知使用权设置」，明确授权本应用。回到 App，选用当前默认短信 App，再开启「启用本地筛选」。不授权、不选择、不启用就不会采集。
3. **可选同步：** 按社区版仓库自托管教程部署属于自己的校园台 HTTPS 服务，在其消息收件箱生成独立手机配对码。在 App 填写你的 HTTPS origin（如 `https://campus.example.org`，可以有端口；不要加路径、参数、账号密码）和配对码，点击「保存地址与配对码」，确认显示的目标域名。保存本身不会发送通知。
4. 可手动点「检查配对连接（不上传消息）」验证凭证，再点「立即同步待办」；或明确开启可随时关闭的「允许自动同步」。没有校园台服务也可以保持离线筛选。
5. 更换服务器必须确认新 origin、重新提供新配对码。App 会清除前一台服务器的未同步队列并关闭自动同步，避免历史提醒跨服务器转移；请先在旧服务器撤销旧凭证。断开本机不等同于远端撤销。
6. 如需停用，关闭本地筛选、断开本机配对，并在 Android 设置中撤销通知使用权。也可以清空本机未同步队列；这不会删除服务器中已经收到的记录。

## 限制与隐私

- 仅筛选你明确选择、仍为当前默认短信应用的新通知。不会读取短信数据库、查看历史，不申请 READ_SMS、接收短信、无障碍或通讯录权限，不尝试绕开系统的敏感通知保护。登录、验证码、银行交易及私人消息安全丢弃；不保存或上传通知原文、标题、发件人、取件码、金额、网址、验证码或认证信息。
- 只存固定分类（快递、课程、缴费）、子类、通知时间、可选明确日期及匿名事件 ID。关键词分类可能出现误判、漏判；提醒不替代官方信息。队列最多 100 条，保留 7 天，超过容量或期限会显示计数；本地诊断仅含各阶段计数及固定原因，无通知正文与配对码。
- 配对凭证由 Android Keystore 中的 AES-GCM 密钥加密，关联明确保存的服务器 origin；同步任务原子读取同一份 origin、凭证和配置版本。采用标准 TLS 证书验证、禁止 HTTP 和 HTTP 重定向，禁用系统备份和设备迁移共享首选项。地址变更需重新配对。App 不内置任何域名，不向任何第三方服务上传。
- 不保证厂商休眠策略、勿扰模式、锁屏隐私、后台限制与所有短信应用通知兼容。系统未生成通知时无法采集。Android 15+ 对敏感通知遮盖时不会绕过。
- 诊断：检查 App「本地排查」中的监听状态、来源命中、解析、规则命中、入队、回执。退出当前短信聊天页再用自己的合成测试消息测试；必要时点「刷新通知连接」。复制诊断不含原文、密钥，离线规则自检不会入队。

## 自托管 API

`POST <用户配置的 HTTPS origin>/api/notification-ingest`，`Authorization: Bearer <配对码>`。仅发送如下固定字段：

```json
{"events":[{"id":"00000000-0000-4000-8000-000000000001","category":"delivery","detail":"cainiao","receivedAt":1892764800000,"dueDate":"2030-01-01"}]}
```

最多 20 条/批。只有 HTTP 200 且 `accepted` 数恰等于整批条数才移除本机记录；服务端对事件 ID 去重（重复也计入确认）。401/403 清除无效配对凭证，暂时网络错误退避重试，其他永久客户端错误保留记录并暂停自动同步。连接检查只发送 `{"events":[]}`，该请求不写提醒，HTTP 422 且 `error=invalid_events` 表示配对码有效。具体配对过期时间由你的服务端决定。

## 从源码构建（Linux x86_64）

Java 11+、Python 3、curl、unzip、sha256sum；使用 Google Android SDK 平台 35、Build Tools 35.0.0 与 Eclipse ECJ 3.40.0，不依赖 Gradle 或第三方 Android App SDK。工具仅在本地下载，脚本校验哈希。自建签名与正式发布证书不同，不能覆盖安装官方签名版本，更新须沿用同一签名身份。

```bash
./setup-toolchain.sh
mkdir -p "$HOME/.local/share/campus-community-signing"
chmod 700 "$HOME/.local/share/campus-community-signing"
# 自己生成签名私钥。请勿覆盖已经用于发布的私钥。
keytool -genkeypair -storetype PKCS12 -keystore "$HOME/.local/share/campus-community-signing/community.p12" \
  -alias campus-community -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Campus Desk Community'
# 将上一步的密钥库密码以安全方式保存在权限 600 的文件中（不要提交到 Git）。
SIGNING_KEYSTORE="$HOME/.local/share/campus-community-signing/community.p12" \
SIGNING_PASSWORD_FILE="$HOME/.local/share/campus-community-signing/password" ./build.sh
```

APK 生成于 `dist/`。构建自动运行纯 Java 合成分类、载荷安全和 HTTPS origin 校验测试，执行 APK 签名及 zipalign 验证。发布源代码中没有密钥、密码、构建产物或下载工具链。

## 验证范围

合成规则、载荷策略、HTTPS origin 校验；SDK 35 编译、资源、DEX、APK 对齐及签名检查。没有连接实体手机或硬件模拟器，因此安装、授权、系统短信通知投递、Android Keystore 和 JobScheduler 的实际设备行为尚未运行验证。建议使用虚构通知：例如「【学院教务】考试通知：考试时间12月28日」；不使用真实验证码或私人短信。首次测试时保持自动同步关闭。

- Android [NotificationListenerService](https://developer.android.com/reference/android/service/notification/NotificationListenerService)
- [敏感通知保护](https://developer.android.com/about/versions/15/behavior-changes-all)
- [Android Keystore](https://developer.android.com/privacy-and-security/keystore)
- [SDK 下载](https://developer.android.com/studio)
