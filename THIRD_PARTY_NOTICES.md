# 第三方组件

本项目使用的 Python 依赖见 `server/requirements.txt`，测试依赖见 `tests/package.json`。

PDF 页数解析包含 pdf-lib、tslib 与 pako 的裁剪构建；对应声明保留在 [pdf-page-count.LICENSE.txt](utils/vendor/pdf-page-count.LICENSE.txt)。

图片模型不随仓库分发。下载来源、校验值与许可证获取位于 `server/prepare_image_models.py`，下载后保留对应许可证。LibreOffice 与 Tesseract 由系统或容器包管理器安装。
