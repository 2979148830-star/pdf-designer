// Image tool catalogue and editable parameters shared by the hub and workbench.
const select = (key, label, values, labels, value) => ({ key, label, type: 'select', values, labels, value: value === undefined ? values[0] : value })
const slider = (key, label, min, max, value, unit = '') => ({ key, label, type: 'slider', min, max, value, unit })
const number = (key, label, value, min, max) => ({ key, label, type: 'number', value, min, max })
const text = (key, label, value, maxlength = 60) => ({ key, label, type: 'text', value, maxlength })
const toggle = (key, label, value = false) => ({ key, label, type: 'switch', value })
const format = () => select('format', '输出格式', ['jpg', 'png', 'webp'], ['JPG（白色背景）', 'PNG（保留透明）', 'WEBP（保留透明）'])
const position = () => select('position', '位置', ['bottom-right', 'center', 'top-left', 'top-right', 'bottom-left'], ['右下', '居中', '左上', '右上', '左下'])
const color = (key = 'color', label = '颜色', value = '#ffffff') => text(key, label + '（如 #ffffff）', value, 7)
const ITEMS = [
  ['image-compress', '图片压缩', '减小图片体积，保留原尺寸。PNG采用无损优化，照片可选择JPG或WEBP。', 'basic', true, [format(), slider('quality', '图片质量', 10, 95, 75, '%')]],
  ['image-convert', '格式转换', '批量转换JPG、PNG、WEBP；JPG会将透明背景填为白色。', 'basic', true, [format(), slider('quality', '图片质量', 10, 100, 92, '%')]],
  ['image-resize', '调整尺寸', '按宽高或比例缩放；保持比例时仅填写宽度或高度也可以。', 'basic', true, [number('width', '宽度（像素，0为自动）', 0, 0, 10000), number('height', '高度（像素，0为自动）', 0, 0, 10000), toggle('keepRatio', '保持宽高比例', true), slider('scale', '缩放比例', 10, 400, 100, '%')]],
  ['image-crop', '图片裁剪', '在原图上拖动框选，也可用下方参数精确调整裁剪范围。', 'basic', false, []],
  ['image-rotate', '旋转与翻转', '支持任意角度旋转和水平、垂直翻转；空白区域保留透明。', 'basic', true, [slider('angle', '顺时针旋转', -180, 180, 0, '°'), toggle('flipX', '水平翻转'), toggle('flipY', '垂直翻转')]],
  ['image-stitch', '图片拼接', '按列表顺序拼成长图或横图，拖动排序按钮调整顺序。', 'basic', true, [select('direction', '拼接方向', ['vertical', 'horizontal'], ['纵向长图', '横向拼接']), number('gap', '图片间距（像素）', 0, 0, 200), color('background', '间距背景')]],
  ['image-cutout', '智能抠图', '自动分离主体，输出透明PNG；细碎发丝和复杂背景可能需要再次调整。', 'smart', false, [slider('feather', '边缘柔化', 0, 5, 1, 'px')]],
  ['image-remove-watermark', '去水印', '框选或涂抹水印，使用周围像素修补；复杂纹理可能留下痕迹。', 'smart', false, [slider('radius', '修补半径', 1, 10, 3, 'px')]],
  ['image-erase', '消除笔', '涂抹杂物或框选区域，用周围内容修补；适合小范围杂物清理。', 'smart', false, [slider('radius', '修补半径', 1, 10, 3, 'px')]],
  ['image-enhance', '画质修复', '对照片降噪、锐化并放大；严重模糊的细节无法完全还原。', 'smart', true, [slider('denoise', '降噪强度', 0, 20, 5), slider('sharpen', '清晰增强', 0, 200, 80, '%'), select('upscale', '放大倍数', [1, 2, 4], ['原尺寸', '2倍', '4倍'])]],
  ['image-restore', '老照片修复', '增强褪色照片、减少噪点，可涂抹划痕修补；黑白上色为推测色彩。', 'smart', false, [slider('denoise', '降噪强度', 0, 20, 6), slider('sharpen', '清晰增强', 0, 200, 60, '%'), toggle('colorize', '黑白照片上色')]],
  ['image-watermark', '图片水印', '添加文字或图片水印，可设置位置、大小、角度与透明度。', 'creative', true, [select('watermarkType', '水印类型', ['text', 'image'], ['文字水印', '图片水印']), text('text', '水印文字', '仅供学习使用'), color('color', '文字颜色', '#ffffff'), slider('fontSize', '文字大小', 1, 15, 5, '%'), slider('opacity', '不透明度', 0, 100, 65, '%'), slider('angle', '顺时针角度', -180, 180, 0, '°'), slider('markWidth', '图片水印宽度', 5, 80, 25, '%'), position(), toggle('tile', '平铺水印')]],
  ['image-text', '添加文字', '添加多行文字，可设置颜色、位置、大小及旋转角度。', 'creative', false, [text('text', '文字内容', '', 200), color('color', '文字颜色', '#ffffff'), slider('fontSize', '文字大小', 1, 20, 7, '%'), slider('opacity', '不透明度', 0, 100, 100, '%'), slider('angle', '顺时针角度', -180, 180, 0, '°'), position()]],
  ['image-filter', '滤镜与调色', '调整亮度、对比度、饱和度，支持黑白、暖色、冷色与复古滤镜。', 'creative', true, [select('filter', '滤镜', ['none', 'gray', 'warm', 'cool', 'sepia'], ['原色', '黑白', '暖色', '冷色', '复古']), slider('brightness', '亮度', 20, 200, 100, '%'), slider('contrast', '对比度', 20, 200, 100, '%'), slider('saturation', '饱和度', 0, 200, 100, '%')]],
  ['image-border', '边框与留白', '在四周添加边框或留白，支持透明边框，输出PNG。', 'creative', true, [number('padding', '四周留白（像素）', 40, 0, 1000), color('background', '边框颜色'), toggle('transparent', '透明边框')]],
  ['image-grid', '九宫格切图', '按行从左到右切分，可选择九宫格、四宫格或自定义网格。', 'creative', false, [select('rows', '行数', [3, 2, 1, 4], ['3行', '2行', '1行', '4行']), select('cols', '列数', [3, 2, 1, 4], ['3列', '2列', '1列', '4列']), toggle('square', '先居中裁成正方形', true)]],
  ['image-id-photo', '证件照制作', '分离人像并更换底色，输出常用尺寸和可选6寸排版。可在预览中框选人像构图。', 'document', false, [select('size', '证件照尺寸', ['one', 'two', 'small-two'], ['一寸 295×413', '二寸 413×579', '小二寸 413×531']), select('background', '背景颜色', ['#ffffff', '#438edb', '#d93e43'], ['白底', '蓝底', '红底']), toggle('sheet', '同时生成6寸排版')]],
  ['image-scan', '文档扫描增强', '自动检测文档边缘并矫正透视，去阴影、增强文字；也可框选需要处理的范围。', 'document', false, [toggle('perspective', '自动矫正文档透视', true), select('mode', '输出效果', ['bw', 'gray', 'color'], ['黑白文字', '灰度', '保留彩色'])]],
  ['image-ocr', '图片提取文字', '识别图片中的中英文，导出TXT并支持在结果页复制文字。', 'document', true, [select('language', '识别语言', ['mixed', 'zh', 'en'], ['中英文', '中文', '英文'])]],
  ['image-redact', '打码与模糊', '框选或涂抹隐私区域，可添加马赛克、模糊或实色遮挡。敏感文字建议使用实色。', 'document', false, [select('mode', '遮挡方式', ['solid', 'pixelate', 'blur'], ['实色遮挡', '马赛克', '模糊']), slider('strength', '遮挡强度', 4, 80, 30), color('color', '遮挡颜色', '#222222')]]
]
const IMAGE_TOOLS = ITEMS.map(([key, name, description, category, batch, fields]) => ({ key, name, description, category, batch, fields, path: '/pages/image-editor/index?tool=' + key, icon: '/assets/icons/image/' + key + '.svg' }))
const IMAGE_GROUPS = [
  ['basic', '基础处理', 'blue'], ['smart', '智能修图', 'purple'], ['creative', '美化与标注', 'orange'], ['document', '文档与隐私', 'teal']
].map(([key, title, color]) => ({ key: 'image-' + key, title, color, icon: '/assets/icons/image/section-' + key + '.svg', tools: IMAGE_TOOLS.filter(tool => tool.category === key) }))
module.exports = { IMAGE_TOOLS, IMAGE_GROUPS }
