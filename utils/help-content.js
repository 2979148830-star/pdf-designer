const CATEGORY_LABELS = {
  guide: '使用指南',
  difference: '功能区别',
  faq: '常见问题',
  security: '安全与隐私'
}

const ARTICLES = [
  {
    id: 'appearance-style', title: 'PDF和图片页面如何换肤？', category: 'guide', summary: '在“我的”中设置工具卡片或整页背景，保存后沿用你的选择。', tags: ['风格', '换肤', '背景', '图片', '东方艺术', '西方艺术', '随机'],
    sections: [
      { title: '挑选与保存', bullets: ['打开“我的” → “风格自定义”，选择“卡片背景”或“整页背景”。', '卡片可分别设置PDF分组、图片页的基础处理、智能修图、美化与标注、文档与隐私，以及最近使用；整页可选择首页、图片、文件、帮助和我的。', '按风格分类挑选图片，也可以随机搭配；点击保存后，重新进入仍会沿用你的选择。', '点击“查看效果”打开对应页面；有未保存的修改时，请先保存。'] },
      { title: '艺术风格', paragraphs: ['东方艺术包含水墨花鸟、泼彩山水与浮世绘，西方艺术包含印象派、立体主义、超现实与几何抽象等题材。画家主题图片为AI生成的风格再创作，适合用于卡片与整页背景。'] },
      { title: '恢复与加载', paragraphs: ['想回到原来的样式，可选择“经典留白”或使用恢复默认。首次使用时，首页与图片处理页会随机搭配背景，并保存这套搭配；主动保存的选择不会被随机覆盖。背景需要联网加载，加载较慢时请稍后再看。'] }
    ], tools: [{ text: '打开风格自定义', path: '/pages/appearance/index' }, { text: '打开图片页', path: '/pages/images/index', tab: true }]
  },
  {
    id: 'image-tools-start', title: '如何使用图片处理工具？', category: 'guide', summary: '在底部“图片”页集中使用20项图片工具。', tags: ['图片', '压缩', '格式转换', '拼接', '批量'],
    sections: [
      { title: '选择与处理', bullets: ['点击底部“图片”Tab，按分类或搜索找到工具。', '从相册或微信聊天选择原图，支持JPG、PNG、WEBP；单张不超过10MB和2500万像素。', '批量工具最多20张，点击列表缩略图切换预览；图片拼接可用上下箭头排序。', '调整参数后开始处理，在任务详情中查看结果；图片可以逐张或全部保存到相册。'] },
      { title: '关于压缩与透明背景', paragraphs: ['JPG、WEBP通过图片质量控制体积，PNG采用无损优化。已高度压缩的图片可能只减少很少。JPG无法保存透明背景，转换时会填为白色。WEBP结果在相册导出时转换为PNG，以兼容手机相册；任务中仍保留WEBP原始结果。'] },
      { title: '中途离开', paragraphs: ['图片在点击开始处理后上传。上传中断或创建任务失败后，可在“文件”页的未处理记录恢复原工具、批量原图、参数和已标记区域；尚未上传的本地图片失效时需要重新选择。'] }
    ], tools: [{ text: '打开图片处理', path: '/pages/images/index', tab: true }]
  },
  {
    id: 'image-mask-edit', title: '去水印、消除笔和打码怎么操作？', category: 'guide', summary: '用框选或涂抹确定处理范围，支持撤销与清空。', tags: ['图片', '去水印', '消除笔', '打码', '裁剪', '模糊'],
    sections: [
      { title: '框选', bullets: ['在图片上拖动框选，也可通过左边距、上边距、宽度、高度微调。', '去水印和打码需要点击“加入选区”，粉色区域表示已加入，可添加多个选区。', '裁剪、证件照和扫描增强直接使用当前框内区域，无需加入选区。'] },
      { title: '涂抹', paragraphs: ['切换到涂抹笔，在图上涂抹需要处理的部分，调整笔刷大小可以更精细地标记。支持撤销最后一条笔画和清空全部标记。'] },
      { title: '处理效果', paragraphs: ['去水印、消除笔采用周围像素修补，小范围、简单背景效果更好。大面积物体或复杂纹理可能留下痕迹。遮挡敏感文字优先使用实色；模糊和马赛克用于一般遮挡。'] }
    ], tools: [{ text: '使用消除笔', path: '/pages/image-editor/index?tool=image-erase' }, { text: '使用打码工具', path: '/pages/image-editor/index?tool=image-redact' }]
  },
  {
    id: 'image-photo-repair', title: '抠图、证件照与老照片修复说明', category: 'faq', summary: '了解透明PNG、照片尺寸和修复效果。', tags: ['图片', '抠图', '证件照', '画质修复', '老照片', '上色', '扫描'],
    sections: [
      { title: '抠图与证件照', paragraphs: ['抠图自动分离主体并输出透明PNG。证件照可先框选人像构图，再选择一寸、二寸或小二寸，以及白、蓝、红背景；可同时生成6寸排版。复杂背景、细碎发丝可能产生不完整边缘。'] },
      { title: '画质与老照片', paragraphs: ['画质修复提供降噪、锐化和尺寸放大，无法完全还原严重模糊或原本不存在的细节。老照片可增强褪色、减少噪点；划痕需要手动涂抹，避免自动修补误伤五官。可选黑白上色生成推测色彩，不代表照片原始颜色。'] },
      { title: '文档扫描', paragraphs: ['自动透视需要照片中有清晰完整的文档四边。识别失败时可框选文档，关闭自动透视，继续执行去阴影与文字增强。'] }
    ], tools: [{ text: '使用智能抠图', path: '/pages/image-editor/index?tool=image-cutout' }, { text: '制作证件照', path: '/pages/image-editor/index?tool=image-id-photo' }]
  },
  {
    id: 'getting-started', title: '如何选择和导入 PDF？', category: 'guide', summary: '从首页选择工具，导入文件后即可开始处理。', tags: ['新手', '导入', '开始使用'],
    sections: [
      { title: '三步开始处理', bullets: ['在首页选择需要的工具，也可以使用顶部搜索框查找功能。', '点击“选择文件”从微信聊天或手机文件中导入文件，上传过程中会显示进度。', '确认参数后点击“开始处理”，任务会进入任务详情页并显示处理进度。'] },
      { title: '中途想离开怎么办？', paragraphs: ['上传文件后可以点击返回，文件会暂存在“文件”Tab 的“未处理”分类中。之后点击“继续处理”即可回到原来的工具页面。'] },
      { title: '文件处理完成后', paragraphs: ['处理完成后可以在任务详情页打开结果，也可以进入底部“文件”Tab查看历史任务。“缓存全部”或批量下载保存的文件可在“文件”页的“本地缓存”中再次打开，也可点击“删除缓存”释放空间。清理微信数据或卸载后，本地缓存可能丢失。需要长期保存时，请导出到手机或保存到相册。'] }
    ], tools: [{ text: '返回首页选择工具', path: '/pages/home/index', tab: true }]
  },
  {
    id: 'merge-vs-layout', title: 'PDF合并和页面拼版有什么区别？', category: 'difference', summary: '一个连接多个文件，一个重新排列页面内容。', tags: ['PDF合并', '页面拼版', '区别'],
    sections: [
      { title: 'PDF合并', paragraphs: ['适合把多个独立 PDF 按顺序连接成一个文件。比如 3 页的文件 A 加上 5 页的文件 B，结果会变成一个 8 页的 PDF。'] },
      { title: '页面拼版', paragraphs: ['适合把页面内容重新组合到同一张页面上，用于多页打印、缩印或版面整理。它改变的是页面排版，而不是简单连接文件。'] },
      { title: '如何选择？', bullets: ['需要把多个文件连接起来：使用“PDF合并”。', '需要把多页排到一张纸上：使用“页面拼版”。'] }
    ], tools: [{ text: '使用 PDF 合并', path: '/pages/pdf-merge/index' }, { text: '使用页面拼版', path: '/pages/page-merge/index' }]
  },
  {
    id: 'split-vs-page-split', title: 'PDF拆分和页面切分有什么区别？', category: 'difference', summary: 'PDF拆分按文件切开，页面切分按版面重新拆页。', tags: ['PDF拆分', '页面切分', '区别'],
    sections: [
      { title: 'PDF拆分', paragraphs: ['将一个 PDF 按页码或区间拆成多个 PDF 文件，适合把合同、章节或资料分开保存。'] },
      { title: '页面切分', paragraphs: ['把一张大页面按行列切成多张小页面，适合扫描拼页、海报分割或打印拆分。'] },
      { title: '快速判断', bullets: ['想得到多个 PDF 文件：使用“PDF拆分”。', '想把一页内容切成多页：使用“页面切分”。'] }
    ], tools: [{ text: '使用 PDF 拆分', path: '/pages/pdf-split/index' }, { text: '使用页面切分', path: '/pages/page-split/index' }]
  },
  {
    id: 'image-vs-long-image', title: 'PDF转图片和PDF转长图有什么区别？', category: 'difference', summary: '前者按页输出图片，后者把多页纵向拼成一张长图。', tags: ['PDF转图片', '长图', '区别'],
    sections: [
      { title: 'PDF转图片', paragraphs: ['每一页生成一张独立图片，适合单页分享、逐页编辑或保留清晰度。'] },
      { title: 'PDF转长图', paragraphs: ['将多页内容按顺序拼接成一张长图，适合在聊天窗口或社交平台连续浏览。页数较多时，生成的图片会比较长。'] },
      { title: '建议', bullets: ['需要逐页使用：选择 PDF 转图片。', '需要连续浏览：选择 PDF 转长图。'] }
    ], tools: [{ text: '使用 PDF 转图片', path: '/pages/pdf-to-image/index' }]
  },
  {
    id: 'extract-vs-ocr', title: 'PDF提取文字和OCR文字识别有什么区别？', category: 'difference', summary: '提取文字读取已有文本层，OCR识别图片中的文字。', tags: ['提取文字', 'OCR', '区别'],
    sections: [
      { title: '提取文字', paragraphs: ['适用于原 PDF 已经包含文字层的情况，通常速度更快，也更容易保留原始字符。'] },
      { title: 'OCR文字识别', paragraphs: ['适用于扫描件、照片或没有文字层的 PDF，通过识别页面图像来生成文字。字体、表格和复杂版式可能需要人工校对。'] },
      { title: '当前版本说明', paragraphs: ['当前版本正在逐步完善 OCR 相关能力。如果 PDF 中的文字可以直接选中，优先使用文字提取；如果只能看到图片，才需要 OCR。'] }
    ]
  },
  {
    id: 'ocr-vs-searchable', title: 'OCR文字识别和扫描PDF转可搜索PDF有什么区别？', category: 'difference', summary: 'OCR输出文字内容，可搜索PDF则把识别结果叠加回原页面。', tags: ['OCR', '扫描PDF', '可搜索PDF'],
    sections: [
      { title: 'OCR文字识别', paragraphs: ['重点是得到可复制、可编辑的文字结果，适合整理内容或继续加工。'] },
      { title: '扫描PDF转可搜索PDF', paragraphs: ['保留原扫描页面的视觉效果，同时在页面上增加不可见文字层，让微信或 PDF 阅读器可以搜索和复制。'] },
      { title: '如何选择？', bullets: ['需要纯文字结果：选择 OCR 文字识别。', '需要保留原扫描版式：选择扫描 PDF 转可搜索 PDF。'] }
    ]
  },
  {
    id: 'encrypt-vs-permission', title: 'PDF加密、权限设置、修改密码有什么区别？', category: 'difference', summary: '打开密码保护访问，权限设置限制操作，修改密码更换已有密码。', tags: ['加密', '权限', '密码'],
    sections: [
      { title: 'PDF加密', paragraphs: ['为文件设置打开密码。没有正确密码的人无法打开文件内容。'] },
      { title: '权限设置', paragraphs: ['限制打印、复制、编辑等操作。不同阅读器对权限限制的执行程度可能不同。'] },
      { title: '修改密码', paragraphs: ['用于已经加密的 PDF，在知道原密码的前提下更换新密码。忘记原密码时，工具无法绕过密码保护。'] }
    ], tools: [{ text: '使用 PDF 加密', path: '/pages/pdf-encrypt/index' }, { text: '使用 PDF 解密', path: '/pages/pdf-decrypt/index' }]
  },
  {
    id: 'signature-vs-digital', title: '手写签名和数字证书电子签名有什么区别？', category: 'difference', summary: '手写签名是视觉标注，数字签名还包含证书和完整性验证。', tags: ['手写签名', '数字签名', '区别'],
    sections: [
      { title: '手写签名', paragraphs: ['把手写签名图片放到 PDF 指定位置，适合内部确认、表单签字和日常文件流转。'] },
      { title: '数字证书电子签名', paragraphs: ['由证书机构提供身份校验和完整性验证，适用于对法律效力、身份认证和篡改检测有更高要求的场景。'] },
      { title: '注意', paragraphs: ['本工具的手写签名功能不等同于 CA 数字证书签名。正式合同请根据业务和法律要求选择合规的签署服务。'] }
    ], tools: [{ text: '使用手写签名', path: '/pages/signature/index' }]
  },
  {
    id: 'page-width-vs-a4', title: '统一页面宽度和PDF调整为A4有什么区别？', category: 'difference', summary: '统一页面宽度只处理宽度差异，A4会按目标纸张规格调整页面。', tags: ['页面宽度', 'A4', '页面尺寸'],
    sections: [
      { title: '统一页面宽度', paragraphs: ['适合页面尺寸不一致、但只希望让左右宽度看起来统一的 PDF。页面高度和内容比例会尽量保留。'] },
      { title: '调整为A4', paragraphs: ['适合打印或归档，需要所有页面统一到标准 A4 纸张的场景。内容可能会按比例缩放或留白。'] }
    ], tools: [{ text: '统一页面宽度', path: '/pages/page-width/index' }]
  },
  {
    id: 'pdf-location', title: 'PDF处理完成后文件保存在哪里？', category: 'faq', summary: '结果会先出现在任务详情页，也可以从文件页再次打开。', tags: ['结果文件', '下载', '文件页'],
    sections: [
      { title: '查看结果', bullets: ['任务创建后会进入“任务详情”页，页面会显示处理进度。', '完成后点击输出文件旁的“打开”，进入文件预览页。', '也可以进入底部“文件”Tab，点击对应任务重新查看详情。'] },
      { title: '导出到手机', paragraphs: ['PDF、Word 等结果文件点击“打开”进入预览页后，可以点击右上角“…”选择发送给朋友或用其他应用打开。小程序不能直接写入手机的下载目录，请使用预览页提供的系统菜单保存。'] }
    ]
  },
  {
    id: 'upload-progress', title: '上传文件时如何查看进度？', category: 'guide', summary: '大文件上传会显示实时进度，完成登记后才会进入处理流程。', tags: ['上传进度', '大文件', '使用说明'],
    sections: [
      { title: '进度怎么看？', bullets: ['选择 PDF 或图片后，页面会显示当前文件的上传百分比。', '多个文件会按顺序上传，并显示正在处理第几个文件。', '上传完成后还会进行文件读取和安全检查，这一步可能短暂停留。'] },
      { title: '没有进度或卡住怎么办？', paragraphs: ['请先保持页面打开并确认网络稳定，不要连续重复点击。若长时间没有变化，可以返回“文件”页查看是否已经生成未处理文件，再稍后继续。'] }
    ]
  },
  {
    id: 'task-detail', title: '处理开始后如何查看进度？', category: 'guide', summary: '任务详情页会显示当前状态、处理进度、耗时和输出文件。', tags: ['任务详情', '处理进度', '文件页'],
    sections: [
      { title: '任务详情页有什么？', bullets: ['处理中会显示进度百分比和当前状态。', '完成后可以查看任务类型、开始时间、耗时和输出文件。', '失败时会保留失败原因，方便重新选择文件或提交反馈。'] },
      { title: '从文件页进入', paragraphs: ['打开底部“文件”Tab，点击对应任务卡片即可进入任务详情。处理中、已完成和失败的任务都会保留在任务记录中。'] }
    ], tools: [{ text: '打开文件页', path: '/pages/files/index', tab: true }]
  },
  {
    id: 'unprocessed-files', title: '上传后暂时不处理怎么办？', category: 'guide', summary: '返回后，已上传文件会保存在“文件”页的“未处理”分类中。', tags: ['未处理', '继续处理', '文件页'],
    sections: [
      { title: '继续处理', bullets: ['上传完成后点击返回，不会立刻丢失已经上传的文件。', '进入底部“文件”Tab，切换到“未处理”分类。', '找到文件后点击“继续处理”，会回到原来的功能页面。'] },
      { title: '注意事项', paragraphs: ['未处理文件会按当前版本的临时文件策略自动清理，请尽量在 24 小时内继续处理或完成保存。'] }
    ], tools: [{ text: '打开文件页', path: '/pages/files/index', tab: true }]
  },
  {
    id: 'crop-scope', title: '页面裁剪如何选择页面范围？', category: 'guide', summary: '裁剪支持全部页面、当前页和指定页面三种应用范围。', tags: ['页面裁剪', '指定页面', '页面操作'],
    sections: [
      { title: '三种范围', bullets: ['全部页面：将同一个裁剪区域应用到整个 PDF。', '当前页：只裁剪当前预览的页面。', '指定页面：在页面缩略图中点击选择一个或多个页面。'] },
      { title: '使用建议', paragraphs: ['先拖动裁剪框确认效果，再选择应用范围。指定页面至少要选择一页，提交前可以在预览区切换页面确认。'] }
    ], tools: [{ text: '开始页面裁剪', path: '/pages/page-crop/index' }]
  },
  {
    id: 'watermark-preview', title: '如何使用水印实时预览？', category: 'guide', summary: '图片水印和文字水印都支持查看真实 PDF 页面上的效果。', tags: ['实时预览', '图片水印', '文字水印'],
    sections: [
      { title: '图片水印', paragraphs: ['选择 PDF 并添加水印图片后，页面会加载 PDF 第 1 页缩略图。调整大小、透明度、旋转角度和位置时，水印会实时叠加在页面上。'] },
      { title: '文字水印', paragraphs: ['输入文字后可以调整字号、透明度、颜色、旋转角度和位置。预览区支持上一页、下一页或直接输入页码查看其他页面。'] },
      { title: '预览说明', paragraphs: ['预览用于确认位置和视觉效果，最终结果会应用到全部页面。复杂页面建议提交前再检查一次遮挡情况。'] }
    ], tools: [{ text: '使用图片水印', path: '/pages/watermark/index' }, { text: '使用文字水印', path: '/pages/text-watermark/index' }]
  },
  {
    id: 'encrypt-pdf', title: 'PDF加密怎么使用？', category: 'guide', summary: '选择未加密 PDF，设置并确认至少 4 位密码后提交。', tags: ['PDF加密', '使用说明', '密码'],
    sections: [
      { title: '操作步骤', bullets: ['选择需要保护的 PDF 文件。', '输入密码并再次确认，建议使用不容易被猜到的密码。', '点击开始处理，完成后打开新的加密 PDF。'] },
      { title: '重要提醒', paragraphs: ['工具不会替你找回忘记的密码。请在保存结果的同时，将密码放在安全的密码管理工具中。'] }
    ], tools: [{ text: '开始 PDF 加密', path: '/pages/pdf-encrypt/index' }]
  },
  {
    id: 'decrypt-pdf', title: 'PDF解密为什么需要原密码？', category: 'guide', summary: '解密操作需要先验证你拥有打开文件的权限。', tags: ['PDF解密', '原密码', '使用说明'],
    sections: [
      { title: '为什么需要原密码？', paragraphs: ['PDF 的密码保护是文件本身的安全机制。只有输入正确的原密码，工具才能在授权范围内生成无需密码打开的副本。'] },
      { title: '输入错误怎么办？', paragraphs: ['请区分大小写、全角半角和前后空格。如果你不是文件所有者，请先向文件提供者确认密码。'] }
    ], tools: [{ text: '开始 PDF 解密', path: '/pages/pdf-decrypt/index' }]
  },
  {
    id: 'watermark', title: '如何给 PDF 添加文字水印？', category: 'guide', summary: '输入水印内容，在真实 PDF 页面上预览后再提交。', tags: ['水印', '文字水印', '使用说明'],
    sections: [
      { title: '适合的场景', paragraphs: ['可用于添加“内部资料”“仅供参考”等提示文字，也可以用来标记文件来源。'] },
      { title: '设置建议', bullets: ['内容较长时适当减小字号，避免遮挡正文。', '正式文件建议使用较低透明度。', '通过实时预览切换不同页面，确认水印不会遮挡重要内容。'] }
    ], tools: [{ text: '开始文字水印', path: '/pages/text-watermark/index' }]
  },
  {
    id: 'large-files', title: '大文件处理为什么需要更长时间？', category: 'faq', summary: '上传、文件登记、缩略图生成和转换都需要时间。', tags: ['大文件', '处理进度', '上传'],
    sections: [
      { title: '处理过程', bullets: ['选中文件后先显示文件名和大小，常见 PDF 会先显示页数；无法直接读取的文件会在上传后补全。', '文件在后台上传并完成检查，预览会按需要陆续显示；裁剪需要等当前页预览出现后再定位。', '文件准备完成后可以开始处理；转换和文字识别仍需要等待结果生成。'] },
      { title: '建议', paragraphs: ['处理 40MB 左右的 PDF 或较大的图片时，请保持网络稳定，不要重复点击提交。上传阶段看上传进度，处理阶段到任务详情页查看处理进度。'] }
    ]
  },
  {
    id: 'upload-failed', title: '为什么 PDF 无法上传？', category: 'faq', summary: '常见原因包括格式、大小、网络或微信文件权限问题。', tags: ['上传失败', '文件大小', '网络'],
    sections: [
      { title: '可以先检查', bullets: ['文件扩展名是否为工具支持的格式。', '普通文件是否超过 50MB，单张图片是否超过 10MB。', '微信是否仍能正常打开或转发该文件。', '图片水印会进行内容安全检测，图片不符合要求时需要更换素材。', '切换稳定网络后重新选择文件。'] },
      { title: '仍然失败怎么办？', paragraphs: ['不要连续重复提交。记录任务详情页或提示中的错误信息，在意见反馈中填写工具名称、文件类型和失败步骤，便于定位问题。'] }
    ]
  },
  {
    id: 'layout-changes', title: '为什么 PDF 转 Word 后排版会发生变化？', category: 'faq', summary: 'PDF和Word的版面模型不同，复杂布局需要重新计算。', tags: ['PDF转Word', '排版', '转换效果'],
    sections: [
      { title: '容易变化的内容', bullets: ['多栏排版、浮动图片和复杂表格。', '特殊字体、手写内容和扫描页面。', '页眉页脚、文本框以及跨页元素。'] },
      { title: '如何改善？', paragraphs: ['尽量使用清晰、文字层完整的 PDF。转换后建议检查页眉、表格和分页，并把结果作为可编辑副本继续调整。'] },
    ], tools: [{ text: '开始 PDF 转 Word', path: '/pages/pdf-to-word/index' }]
  },
  {
    id: 'security-privacy', title: '安全与隐私说明', category: 'security', summary: '了解文件处理、自动清理、密码和权限相关说明。', tags: ['隐私', '安全', '文件删除'],
    sections: [
      { title: '文件如何处理', paragraphs: ['文件只用于你主动选择的处理任务。上传后会进行必要的文件登记和服务端处理，结果只返回给当前任务。'] },
      { title: '文件保存多久？', paragraphs: ['当前版本的源文件、缩略图和任务结果会在 24 小时后自动清理。请在任务完成后及时下载并保存需要长期使用的结果。'] },
      { title: '密码和识别内容', bullets: ['PDF 密码仅在当前任务的服务进程内存中使用，不写入任务记录。', 'OCR 或文字处理内容只用于生成当前结果。', '请勿上传超出必要范围的敏感个人信息。'] },
      { title: '意见反馈', paragraphs: ['反馈仅支持5至2500字的问题描述，不收集联系方式或截图。请勿填写账号、密码、身份证号或银行卡号；文字检查通过后才保存，保留30天。本机只保留反馈编号等提交凭据。'] },
      { title: '权限说明', paragraphs: ['小程序只会在你主动选择文件或图片时请求对应权限。你可以在微信设置中随时管理相关权限。'] }
    ]
  },
  {
    id: 'process-failed', title: '处理失败是否会占用次数？', category: 'faq', summary: '当前版本没有按次扣费机制，失败任务不会产生结果文件。', tags: ['处理失败', '次数', '任务'],
    sections: [
      { title: '当前版本', paragraphs: ['当前版本主要按文件处理任务运行，没有设置按次扣费。处理失败时不会生成可下载的结果文件。'] },
      { title: '建议', paragraphs: ['如果同一文件持续失败，请记录任务详情页的失败提示、工具名称和文件类型，通过意见反馈提交，避免反复尝试造成等待。'] }
    ]
  }
]

const POPULAR_IDS = ['getting-started', 'image-tools-start', 'appearance-style', 'unprocessed-files', 'pdf-location']

const QUICK_ENTRIES = [
  { key: 'guide', title: '新手指南', subtitle: 'PDF、图片与换肤', icon: '指南', color: 'blue' },
  { key: 'difference', title: '功能区别', subtitle: '选对适合你的工具', icon: '区别', color: 'purple' },
  { key: 'faq', title: '常见问题', subtitle: '解决上传和处理问题', icon: '问答', color: 'orange' },
  { key: 'feedback', title: '意见反馈', subtitle: '告诉我们哪里可以更好', icon: '反馈', color: 'green' }
]

const TUTORIAL_GROUPS = [
  { key: 'appearance', title: '风格与背景', subtitle: '卡片、整页与随机搭配', ids: ['appearance-style'] },
  { key: 'images', title: '图片处理', subtitle: '压缩、抠图、修复与打码', ids: ['image-tools-start', 'image-mask-edit', 'image-photo-repair'] },
  { key: 'security', title: 'PDF安全', subtitle: '密码、权限与签名', ids: ['encrypt-pdf', 'decrypt-pdf', 'security-privacy'] },
  { key: 'recognition', title: 'PDF识别', subtitle: '文字提取与OCR说明', ids: ['extract-vs-ocr', 'ocr-vs-searchable'] },
  { key: 'operations', title: 'PDF操作', subtitle: '裁剪、水印与任务处理', ids: ['crop-scope', 'watermark-preview', 'task-detail'] }
]

function getArticle(id) { return ARTICLES.find(article => article.id === id) || null }
function getArticlesByCategory(category) { return ARTICLES.filter(article => article.category === category) }
function searchArticles(keyword) {
  const value = String(keyword || '').trim().toLowerCase()
  if (!value) return []
  return ARTICLES.filter(article => {
    const sectionText = article.sections.reduce((all, section) => all.concat([section.title], section.paragraphs || [], section.bullets || []), []).join(' ')
    return [article.title, article.summary, article.tags.join(' '), sectionText].join(' ').toLowerCase().includes(value)
  })
}

module.exports = { ARTICLES, CATEGORY_LABELS, POPULAR_IDS, QUICK_ENTRIES, TUTORIAL_GROUPS, getArticle, getArticlesByCategory, searchArticles }
