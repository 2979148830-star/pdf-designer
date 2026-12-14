# PDF 新功能接口与部署说明

## 任务接口

所有新工具继续使用现有异步任务接口：

```http
POST /tasks
Authorization: Bearer <access_token>
Content-Type: application/json
```

请求体固定为：

```json
{
  "clientTaskId": "optional-idempotency-key",
  "toolType": "pdf-to-a4",
  "files": [{"fileId": "uploaded-file-id"}],
  "params": {"orientation": "auto"}
}
```

创建任务后使用 `GET /tasks/:taskId` 轮询 `status`、`progress`、`errorCode` 和 `resultFiles`；结果下载继续使用 `GET /tasks/:taskId/download`。

## 新增 toolType

| toolType | 主要参数 | 输出 |
| --- | --- | --- |
| `encrypt-pdf` | `password`（4~64 字符） | AES-256 加密 PDF |
| `decrypt-pdf` | `password` | 无密码 PDF |
| `change-password` | `currentPassword`, `newPassword` | 修改密码后的 PDF |
| `pdf-permissions` | `print`, `copy`, `edit`, 可选 `currentPassword` | 权限设置 PDF |
| `clear-metadata` | 无 | 清理元数据 PDF |
| `pdf-to-long-image` | 可选 `pages`、`quality=standard/high` | 一个或多个 JPG 长图 |
| `pdf-to-a4` | `orientation=auto/portrait/landscape` | A4 PDF |
| `insert-blank-pages` | `count`, `page`, `position=before/after/start/end` | 插入空白页 PDF |
| `duplicate-pages` | `pages`, `count`, `position=before/after` | 复制页面 PDF |
| `extract-text` | 可选 `pages` | TXT |
| `ocr-pdf` | 可选 `pages`、`language=zh/en/mixed` | OCR TXT |
| `searchable-pdf` | 可选 `pages`、`language=zh/en/mixed` | 带 OCR 文字层的 PDF |

## 密码与隐私

密码不会进入 SQLite 的 `params`、任务状态快照、对象存储、统计数据或错误日志，只在创建任务的服务进程内保存到任务完成/失败；如果服务在任务执行前重启，任务会返回“任务安全参数已失效，请重新提交”。密码错误返回“密码错误，请检查后重新输入”。

`pdf-permissions` 会在服务端随机生成 owner password，既不返回也不落盘；用户打开文件无需输入密码，但未授权的操作会受 PDF 权限限制。

## OCR 部署

OCR 不会伪造空结果。服务器需要安装 Tesseract，并安装对应语言包：

1. 安装 Tesseract 可执行文件。
2. 安装 `eng`；处理中英文文件时再安装 `chi_sim`。
3. 如果命令不在 PATH，设置 `PDF_TOOLBOX_TESSERACT_CMD` 为完整可执行文件路径。
4. 如 Tesseract 使用非默认 tessdata 目录，设置 `PDF_TOOLBOX_TESSDATA_PREFIX` 并在服务环境中保持该目录可读。

未配置时，`ocr-pdf` 与 `searchable-pdf` 返回明确的 OCR 配置错误，不创建伪造结果。

## 测试

```powershell
python server/new_features_smoke_test.py
python server/feature_smoke_test.py
python server/feature_api_smoke_test.py
```

OCR 冒烟测试在没有安装 Tesseract 的开发机上只验证“明确失败”，配置 OCR 后应另行用中英文扫描 PDF 做真实验收。
