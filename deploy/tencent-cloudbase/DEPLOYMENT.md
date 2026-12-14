# CloudBase 云托管部署

此公开版本使用示例配置，必须替换为自己的云环境。后端源码与 v3.0.3 小程序配套。

## 准备

1. 复制 `deploy/tencent-cloudbase/.env.example` 中的变量名称到云托管控制台，填入自己的值；示例文件不是实际凭证。
2. 配置 COS API 访问、同一环境的桶/地域、稳定的应用签名密钥和微信 AppID/AppSecret。不要把密钥放进小程序或 Git 提交。
3. 保持 `PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED=true` 和 `PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY=true`。可信微信身份必须由云托管网关注入，公网部署不能直接信任用户自报身份头。
4. 配置消息推送 Token、43位 EncodingAESKey 和 AppID。微信后台消息地址为服务公网 HTTPS `/security/wechat/callback`，选择 AES 安全模式。生产图片处理缺少有效回调配置时会被阻止。

## 构建与部署

可在根目录运行 `python scripts/package_server.py --version 18 --date YYYYMMDD` 生成上传 ZIP；脚本不会覆盖既有文件。或使用 `server` 作为 Docker 构建目录。

容器端口 8080。镜像安装 LibreOffice、Tesseract、中英文语言包和图片处理依赖，并下载图片模型。保持单个 Gunicorn 进程和单个有状态实例；当前没有跨实例队列/分布式锁。COS 通过 SDK 持久化，不依赖 COSFS 挂载。

先部署新版本并完成小文件验收，再切换流量；保留原稳定版本供回滚。前端填写自己的环境及服务名，关闭 MOCK_MODE 并启用 CLOUD_MODE 后重新编译。

## 内容检查与数据

- 反馈为5至2500字描述，不收集联系方式或截图；服务端 msgSecCheck v2/scene=2 明确 pass 后才保存，默认30天。risky/review、失败和未检查状态均不能保存。
- 图片先同步检查再提交异步复核。回调拒绝会关闭相关结果的新下载；已经导出到用户设备的副本无法召回。详细 API 判定字段不向用户展示。
- 水印、页眉页脚和图片文字检查在任务创建前执行。微信文字接口要求对应 openid 用户近期访问过小程序。
- 文件/结果默认24小时清理。PDF 密码仅当前任务进程内存使用，不写数据库、状态或统计。
- 首次升级到内部 schema 18 会清空旧反馈联系方式/截图计数，删除专用 feedback 目录的旧截图文件夹；能识别出常见个人信息的旧描述会清除，并筛选旧统计字段。反馈编号保留，普通历史描述不重新送检。

## 验收

检查 `/health` 的存储、引擎和内容检查状态。`contentSecurityConfigured`、`contentSecurityRequired`、`contentSecurityCallbackConfigured` 在生产应为 true，但配置存在不代表真实请求/回调已经成功。

使用真实小程序身份验证普通图片、文字水印、反馈、上传、处理和下载；验证风险/待复核内容被拦截、微信 AES 回调送达、重复回调与处理过程中拒绝场景。OCR/Office 需要真实样本。不能将本地替身测试作为真实部署验收。
