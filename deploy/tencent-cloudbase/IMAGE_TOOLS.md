# 图片处理板块

前端导航为：首页｜图片｜文件｜帮助｜我的。PDF首页保留33项工具，图片页新增20项。

v15在v14基础上修复带点文件名的结果截断/覆盖，并支持20张原图加1张水印素材。前端新增上传前服务就绪检查、页面离开后的任务/轮询保护、结果下载缓存与登录过期重试。

v18 / 前端 v3.0.3 保留模型实际推理自检、OCR语言包与Office能力提示、有限文件登记队列、用户级限流、周期清理、缓存管理、85张主题小图和图片即时预览。新增反馈描述检查及个人信息收集移除，检测详情不再下发到用户端。生产图片处理须配置 AES 内容安全回调；缺少配置会阻止继续处理。图片转PDF单独允许30张，其他批量图片工具仍为20张。配置与复审见 [DEPLOYMENT.md](DEPLOYMENT.md)。

## 本轮文件

- `pages/images`：四类图片工具、搜索、最近使用。
- `pages/image-editor`：20项工具的参数表单、原图选择、选区、涂抹、拼接排序。
- `utils/image-tools.js`：工具清单及字段定义。
- `utils/image-result.js`：图片预览、相册保存、WEBP转PNG导出。
- `server/image_processing.py`：20项处理器。
- `server/prepare_image_models.py`：模型下载和校验。
- `assets/icons/image`：20个工具和4个分类的SVG图标。

## 功能与实际实现

| 类别 | 工具 | 实现 |
|---|---|---|
| 基础处理 | 压缩、转换、尺寸、裁剪、旋转、拼接 | Pillow；PNG无损优化，JPG/WEBP质量压缩；保持透明背景；JPG白底 |
| 智能修图 | 抠图 | U2NetP ONNX模型，CPU运行，输出透明PNG |
| 智能修图 | 去水印、消除笔 | OpenCV Telea局部修补；支持多个矩形与涂抹笔画 |
| 智能修图 | 画质修复 | 双边滤波降噪、UnsharpMask锐化、Lanczos放大；不能还原不存在的细节 |
| 智能修图 | 老照片修复 | CLAHE增强、降噪锐化、手动标记划痕修补、可选ECCV16黑白上色 |
| 美化标注 | 水印、文字、调色、边框、切图 | 支持文字/图片水印、平铺；多行中文；9宫格与1—4行列切分 |
| 文档隐私 | 证件照 | 抠图换底色、一寸/二寸/小二寸、6寸排版，300DPI元数据 |
| 文档隐私 | 扫描增强 | 四边形检测、透视矫正、照明归一化、黑白/灰度/彩色 |
| 文档隐私 | 提取文字 | 已有Tesseract，中英文；TXT输出及结果复制 |
| 文档隐私 | 打码 | 实色、马赛克、模糊；敏感文字建议实色 |

去水印与消除笔适合小范围、简单背景；不承诺大面积物体的语义补全。老照片上色为模型推测颜色。首次版本没有调用第三方付费修图API。

## 部署

新增依赖：numpy 2.2.6、opencv-python-headless 4.12.0.88、onnxruntime 1.23.2。

代码包在Docker构建时下载抠图和上色模型；运行用户任务时不下载模型。模型约134MB，未放入代码ZIP，避免把大文件加入小程序或上传源码包。构建需要能访问下载源，下载失败时会明确失败。上色模型副本须匹配OpenCV官方发布的SHA-1值，抠图模型须匹配rembg发布的MD5值。

新增环境变量 `PDF_TOOLBOX_IMAGE_MODEL_DIR`，镜像默认 `/app/models`，一般无需人工设置。不需额外修图API密钥。沿用原有COS、微信认证、内容安全和签名密钥配置。

健康检查新增：

```json
{
  "imageToolCount": 20,
  "imageCutoutModelReady": true,
  "imageColorizationModelReady": true
}
```

公开版本默认使用演示模式。真实部署时填写自己的环境配置，构建当前源码后再上传；模型就绪依据启动时的小图推理结果。OCR语言包和Office能力也会下发。

异步图片复核需配置微信 AES 消息推送及后端环境变量，见 [DEPLOYMENT.md](DEPLOYMENT.md)。强制检查模式下未配置有效回调时会阻止图片处理；配置后仍需验证真实消息送达。

## 本地环境

模型不随仓库分发；首次运行会下载到 `server/models` 并校验哈希。`start-server.ps1`会根据requirements哈希自动补齐新依赖，并准备/校验图片模型；不会修改全局Python环境。也可手动执行：

```powershell
.\server\.venv\Scripts\python.exe -m pip install -r .\server\requirements.txt
.\server\.venv\Scripts\python.exe .\server\prepare_image_models.py
```

单图10MB、2500万像素；输出最多4000万像素、单边20000px；批量总像素最多8000万；工具单次最多20张原图。大图放大或过长拼接触发限制时，会提示减少尺寸或数量。

## 验证

安装依赖、模型与微信编译器后运行 `python tests/run_checks.py`。说明见仓库根目录 `tests/README.md`。合成样本检查不代替实际云端、真实OCR/Office、手机使用和微信消息回调验收。

## 模型来源

- [rembg U2NetP模型与校验值](https://github.com/danielgatis/rembg/blob/v2.0.69/rembg/sessions/u2netp.py)
- [Colorful Image Colorization](https://github.com/richzhang/colorization/tree/caffe)
- [OpenCV模型清单与上色权重SHA-1](https://github.com/opencv/opencv_extra/blob/4.x/testdata/dnn/download_models.py)

下载时保留两个项目的许可证文本。上色权重镜像经过上述官方哈希校验后才会使用。
