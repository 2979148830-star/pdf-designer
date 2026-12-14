const APP_CONFIG = require('../config/app')
const MAX_FILE_SIZE = APP_CONFIG.MAX_FILE_SIZE
const MAX_IMAGE_FILE_SIZE = 10 * 1024 * 1024

const TOOL_GROUPS = [
  {
    key: 'convert',
    title: '格式转换',
    badge: '6项',
    color: 'blue',
    icon: '/assets/icons/home/section-convert.svg',
    tools: [
      { key: 'word-to-pdf', name: 'Word转PDF', icon: '/assets/icons/home/word-to-pdf.svg', path: '/pages/word-to-pdf/index' },
      { key: 'pdf-to-word', name: 'PDF转Word', icon: '/assets/icons/home/pdf-to-word.svg', path: '/pages/pdf-to-word/index' },
      { key: 'image-to-pdf', name: '图片转PDF', icon: '/assets/icons/home/image-to-pdf.svg', path: '/pages/image-to-pdf/index' },
      { key: 'pdf-to-image', name: 'PDF转图片', icon: '/assets/icons/home/pdf-to-image.svg', path: '/pages/pdf-to-image/index' },
      { key: 'excel-to-pdf', name: 'Excel转PDF', icon: '/assets/icons/home/excel-to-pdf.svg', path: '/pages/excel-to-pdf/index' },
      { key: 'ppt-to-pdf', name: 'PPT转PDF', icon: '/assets/icons/home/ppt-to-pdf.svg', path: '/pages/ppt-to-pdf/index' }
    ]
  },
  {
    key: 'pdf',
    title: 'PDF操作',
    badge: '7项',
    color: 'red',
    icon: '/assets/icons/home/section-pdf.svg',
    tools: [
      { key: 'pdf-merge', name: 'PDF合并', icon: '/assets/icons/home/pdf-merge.svg', path: '/pages/pdf-merge/index' },
      { key: 'pdf-split', name: 'PDF拆分', icon: '/assets/icons/home/pdf-split.svg', path: '/pages/pdf-split/index' },
      { key: 'extract-pages', name: '提取页面', icon: '/assets/icons/home/extract-pages.svg', path: '/pages/extract-pages/index' },
      { key: 'delete-pages', name: '删除页面', icon: '/assets/icons/home/delete-pages.svg', path: '/pages/delete-pages/index' },
      { key: 'compress-pdf', name: '压缩PDF', icon: '/assets/icons/home/compress-pdf.svg', path: '/pages/compress-pdf/index' },
      { key: 'page-width', name: '统一页面宽度', icon: '/assets/icons/home/page-width.svg', path: '/pages/page-width/index' },
      { key: 'page-sort', name: '调整页面顺序', icon: '/assets/icons/home/page-sort.svg', path: '/pages/page-sort/index' }
    ]
  },
  {
    key: 'page',
    title: '页面操作',
    badge: '5项',
    color: 'orange',
    icon: '/assets/icons/home/section-page.svg',
    tools: [
      { key: 'page-merge', name: '页面拼版', icon: '/assets/icons/home/page-merge.svg', path: '/pages/page-merge/index' },
      { key: 'page-split', name: '页面切分', icon: '/assets/icons/home/page-split.svg', path: '/pages/page-split/index' },
      { key: 'page-crop', name: '页面裁剪', icon: '/assets/icons/home/page-crop.svg', path: '/pages/page-crop/index' },
      { key: 'page-rotate', name: '页面旋转', icon: '/assets/icons/home/page-rotate.svg', path: '/pages/page-rotate/index' },
      { key: 'page-decoration', name: '页码页眉页脚', icon: '/assets/icons/home/page-decoration.svg', path: '/pages/page-decoration/index' }
    ]
  },
  {
    key: 'annotation',
    title: '标注与签名',
    badge: '3项',
    color: 'purple',
    icon: '/assets/icons/home/section-security.svg',
    tools: [
      { key: 'signature', name: '手写签名', icon: '/assets/icons/home/signature.svg', path: '/pages/signature/index' },
      { key: 'watermark', name: '图片水印', icon: '/assets/icons/home/watermark.svg', path: '/pages/watermark/index' },
      { key: 'text-watermark', name: '文字水印', icon: '/assets/icons/home/text-watermark.svg', path: '/pages/text-watermark/index' }
    ]
  },
  {
    key: 'security',
    title: 'PDF安全',
    badge: '5项',
    color: 'teal',
    icon: '/assets/icons/home/section-security.svg',
    tools: [
      { key: 'encrypt-pdf', name: 'PDF加密', icon: '/assets/icons/home/encrypt-pdf.svg', path: '/pages/pdf-encrypt/index' },
      { key: 'decrypt-pdf', name: 'PDF解密', icon: '/assets/icons/home/decrypt-pdf.svg', path: '/pages/pdf-decrypt/index' },
      { key: 'change-password', name: '修改密码', icon: '/assets/icons/home/change-password.svg', path: '/pages/change-password/index' },
      { key: 'pdf-permissions', name: '权限设置', icon: '/assets/icons/home/pdf-permissions.svg', path: '/pages/pdf-permissions/index' },
      { key: 'clear-metadata', name: '清除隐私', icon: '/assets/icons/home/clear-metadata.svg', path: '/pages/clear-metadata/index' }
    ]
  },
  {
    key: 'utility',
    title: '实用工具',
    badge: '4项',
    color: 'green',
    icon: '/assets/icons/home/section-utility.svg',
    tools: [
      { key: 'pdf-to-long-image', name: 'PDF转长图', icon: '/assets/icons/home/pdf-to-long-image.svg', path: '/pages/pdf-to-long-image/index' },
      { key: 'pdf-to-a4', name: '调整为A4', icon: '/assets/icons/home/pdf-to-a4.svg', path: '/pages/pdf-to-a4/index' },
      { key: 'insert-blank-pages', name: '插入空白页', icon: '/assets/icons/home/insert-blank-pages.svg', path: '/pages/insert-blank-pages/index' },
      { key: 'duplicate-pages', name: '复制页面', icon: '/assets/icons/home/duplicate-pages.svg', path: '/pages/duplicate-pages/index' }
    ]
  },
  {
    key: 'recognition',
    title: '文字识别',
    badge: '3项',
    color: 'purple',
    icon: '/assets/icons/home/section-recognition.svg',
    tools: [
      { key: 'ocr-pdf', name: 'OCR文字识别', icon: '/assets/icons/home/ocr-pdf.svg', path: '/pages/ocr-pdf/index' },
      { key: 'searchable-pdf', name: '扫描PDF转可搜索PDF', icon: '/assets/icons/home/searchable-pdf.svg', path: '/pages/searchable-pdf/index' },
      { key: 'extract-text', name: 'PDF提取文字', icon: '/assets/icons/home/extract-text.svg', path: '/pages/extract-text/index' }
    ]
  }
]

const TOOLS = {
  'word-to-pdf': { title: 'Word转PDF', description: '支持 .doc、.docx、.wps 格式，转换后保留原有页面布局。', accept: ['doc', 'docx', 'wps'], tags: ['DOC', 'DOCX', 'WPS', '最大50MB'], action: '开始转换' },
  'pdf-to-word': { title: 'PDF转Word', description: '将 PDF 转为 Word；复杂公式和图形页面会优先保留原版式。', accept: ['pdf'], tags: ['PDF', '保留版式', '最大50MB'], action: '开始转换' },
  'pdf-to-image': { title: 'PDF转图片', description: '将 PDF 的每一页导出为清晰图片。', accept: ['pdf'], tags: ['PDF', 'JPG输出', '最大50MB'], action: '开始转换' },
  'excel-to-pdf': { title: 'Excel转PDF', description: '支持 .xls、.xlsx 表格文件，单个文件最大 50MB。', accept: ['xls', 'xlsx'], tags: ['XLS', 'XLSX', '最大50MB'], action: '开始转换' },
  'ppt-to-pdf': { title: 'PPT转PDF', description: '支持 .ppt、.pptx 演示文稿，单个文件最大 50MB。', accept: ['ppt', 'pptx'], tags: ['PPT', 'PPTX', '最大50MB'], action: '开始转换' },
  'page-width': { title: '统一页面宽度', description: '将 PDF 内所有页面调整为统一宽度。', accept: ['pdf'], tags: ['PDF', '无损', '最大50MB'], action: '开始转换' },
  'page-merge': { title: '页面拼版', description: '将多个 PDF 页面按1×2、2×1、2×2等方式排列到一张页面。', accept: ['pdf'], tags: ['PDF', '1×2', '2×2'], action: '开始拼版' },
  'page-split': { title: '页面切分', description: '将每个 PDF 页面按网格切分为多个页面。', accept: ['pdf'], tags: ['PDF', '最大50MB'], action: '开始切分' },
  'encrypt-pdf': { title: 'PDF加密', description: '为 PDF 设置 AES-256 打开密码。密码不会写入任务记录。', accept: ['pdf'], tags: ['PDF', 'AES-256', '最大50MB'], action: '开始加密' },
  'decrypt-pdf': { title: 'PDF解密', description: '输入正确的打开密码，生成无密码 PDF 副本。', accept: ['pdf'], tags: ['PDF', '密码解锁', '最大50MB'], action: '开始解密' },
  'change-password': { title: '修改PDF密码', description: '验证当前密码后，为 PDF 设置新的打开密码。', accept: ['pdf'], tags: ['PDF', '安全', '最大50MB'], action: '修改密码' },
  'pdf-permissions': { title: 'PDF权限设置', description: '控制打印、复制和编辑权限，输出文件默认无需打开密码。', accept: ['pdf'], tags: ['PDF', '权限', '最大50MB'], action: '保存权限' },
  'clear-metadata': { title: '清除PDF隐私信息', description: '移除 PDF 作者、标题等文档元数据，不改变页面内容。', accept: ['pdf'], tags: ['PDF', '隐私', '最大50MB'], action: '开始清除' },
  'pdf-to-long-image': { title: 'PDF转长图', description: '将选定页面纵向拼接为 JPG，过长时自动分段输出。', accept: ['pdf'], tags: ['PDF', 'JPG', '自动分段'], action: '开始生成' },
  'pdf-to-a4': { title: 'PDF调整为A4', description: '将每一页内容等比例放入 A4 页面，自动适配横竖方向。', accept: ['pdf'], tags: ['PDF', 'A4', '等比例'], action: '开始调整' },
  'insert-blank-pages': { title: '插入空白页', description: '在指定位置插入指定数量的空白页面。', accept: ['pdf'], tags: ['PDF', '页面操作'], action: '开始插入' },
  'duplicate-pages': { title: '复制页面', description: '复制指定页面并插入原页面前方或后方。', accept: ['pdf'], tags: ['PDF', '页面操作'], action: '开始复制' },
  'ocr-pdf': { title: 'OCR文字识别', description: '识别扫描 PDF 中的文字并导出 TXT。需要服务器配置 OCR 引擎。', accept: ['pdf'], tags: ['PDF', 'OCR', 'TXT'], action: '开始识别' },
  'searchable-pdf': { title: '扫描PDF转可搜索PDF', description: '为扫描 PDF 添加 OCR 文字层，保留原页面外观并支持搜索复制。', accept: ['pdf'], tags: ['PDF', 'OCR', '可搜索'], action: '开始转换' },
  'extract-text': { title: 'PDF提取文字', description: '提取 PDF 内已有的文本层并导出 TXT；扫描文档请使用 OCR。', accept: ['pdf'], tags: ['PDF', 'TXT', '文本层'], action: '开始提取' }
}

module.exports = { MAX_FILE_SIZE, MAX_IMAGE_FILE_SIZE, TOOL_GROUPS, TOOLS }
