# 万能 PDF 工具箱

原生微信小程序与 Python 文件处理服务，提供 PDF、办公文档和图片处理。

当前源码版本 v3.0.3，包含 47 个页面、33 项 PDF/办公工具、20 项图片工具和 86 款界面风格。

## 功能

- PDF：转换、合并、拆分、删除/提取/排序页面、压缩、裁剪、旋转、拼版、水印与签名。
- 隐私与文字：PDF 加密/解密、修改密码、权限设置、清除元数据、OCR、文字提取。
- 图片：压缩、格式转换、调整尺寸、裁剪、拼接、抠图、修复、滤镜、标注及证件照。
- 使用体验：先显示本地选择结果，本地解析 PDF 页数，逐步加载页面预览；缓存管理、任务记录、独立换肤。
- 内容检查：自定义文字与反馈使用微信文字安全检查；图片同步检查和 AES 异步回调；检查异常不放行。

## 快速预览

1. 将本仓库导入微信开发者工具。`project.config.json` 使用游客 AppID；需要微信云能力时改为自己的小程序 AppID。
2. `config/app.js` 默认 `MOCK_MODE: true`，便于查看页面交互；演示模式不生成真实处理文件。
3. 需要真实处理时启动后端，并将 `MOCK_MODE` 改为 `false`。本地连接保持 `CLOUD_MODE: false`、`API_BASE_URL: 'http://127.0.0.1:8787'`。开发者工具的本地请求设置也应允许访问该地址。

## 本地后端

需要 Python 3.10 或更新版本。Windows 可在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File ./start-server.ps1
```

首次运行安装 Python 依赖并下载约 134MB 图片模型。也可以手动启动：

```sh
python -m venv server/.venv
# 激活虚拟环境后：
python -m pip install -r server/requirements.txt
python server/prepare_image_models.py
python server/app.py
```

默认接口为 `http://127.0.0.1:8787`，健康检查为 `/health`。LibreOffice 用于办公转换，Tesseract 及对应语言包用于 OCR；Dockerfile 包含这些依赖。

## 云托管与配置

见 [部署说明](deploy/tencent-cloudbase/DEPLOYMENT.md) 和 [图片处理说明](deploy/tencent-cloudbase/IMAGE_TOOLS.md)。部署时填写自己的 AppID、云环境、COS 桶和微信服务配置；仓库中的值均为示例，原项目的生产配置没有上传。

- 小程序配置：`config/app.js`、`config/ads.js`、`project.config.json`。
- 服务端变量示例：`deploy/tencent-cloudbase/.env.example`。密钥仅放在服务端环境变量，不放入小程序代码。
- 主题完整背景不随仓库提供；小尺寸预览位于 `assets/theme-previews`。使用自己的背景后修改 `utils/appearance.js` 与 `deploy/tencent-cloudbase/functions/themeAssets/index.js` 中的主题云目录，并维护 `themes.json` 白名单。
- 生产环境启用可信微信身份和强制内容检查；图片处理必须配置 AES 消息推送回调并验证真实送达。
- 服务当前使用 SQLite 与进程内队列，按单 Gunicorn 进程、单个有状态实例部署。

## 目录

| 目录 | 内容 |
| --- | --- |
| `pages` / `components` | 页面与复用组件 |
| `utils` / `config` | 上传、预览、任务、缓存及配置 |
| `server` | Python API、文件处理器、内容检查、任务与清理 |
| `deploy` | 云托管文档、主题云函数和 PDF 解析构建脚本 |
| `assets` | 图标、应用素材与主题小图 |
| `tests` | 合成样本与隔离回归 |
| `scripts` | 主题预览生成和后端打包 |

## 测试

见 [测试说明](tests/README.md)。测试使用合成文件和微信/COS 替身，不应连接生产环境。

```sh
npm install --prefix tests --ignore-scripts --no-audit --no-fund
python tests/run_checks.py
```

完整检查需要后端依赖、已准备的模型和微信 WCC/WCSC 编译器；通过 `WECHAT_COMPILER_DIR` 指定编译器目录。缺少依赖不会被默认为通过。原本地版本曾通过 26 组检查；这不代表当前克隆环境或真实微信上线已经验收。

## 资料

- [文件即时显示](docs/file-selection-speed.md)
- [PDF 新功能 API](docs/pdf-new-features-api.md)
- [第三方组件说明](THIRD_PARTY_NOTICES.md)

运行数据、用户文件、真实密钥、浏览器配置、原始大图、模型和内部交接记录均不在此公开仓库中。
