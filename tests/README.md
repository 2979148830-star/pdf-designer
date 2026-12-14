# 回归检查

统一入口 `python tests/run_checks.py`，共26组：16组前端、7组既有服务端检查，以及优化边界、能力探测、审核修复检查。每组包含多个断言。

需要 Node.js、Python 3.10+、`server/requirements.txt` 依赖、已下载的两个模型和微信开发者工具 WCC/WCSC。运行前：

```sh
npm install --prefix tests --ignore-scripts --no-audit --no-fund
python -m pip install -r server/requirements.txt
python server/prepare_image_models.py
```

Windows PowerShell 指定本机编译器目录：

```powershell
$env:WECHAT_COMPILER_DIR = '你的微信开发者工具目录/code/package.nw/node_modules/wcc-exec'
python tests/run_checks.py
```

默认编译器位置是 `C:/Program Files (x86)/Tencent/微信web开发者工具/code/package.nw/node_modules/wcc-exec`，不存在时需要自己设置。缺少编译器或模型会明确失败。只运行一部分时可传文件名：

```sh
python tests/run_checks.py review-safety-check.cjs content_security_test.py review_safety_test.py
```

日志在 `output/verification-20261010`。服务使用临时数据目录，移除继承的服务端密钥配置；微信/COS 请求使用替身。原开发机的外部PDF不会纳入仓库，相关测试改为可选环境变量 `PDF_TOOLBOX_TEST_PDF`。

这些检查不验证真实云端、微信回调、手机性能、OCR/Office效果或Docker完整构建。`tests/verify_release.py` 用于检查本次自行生成的上传包，不依赖原开发机的历史 ZIP。
