const { TOOL_GROUPS } = require('./constants')
const { IMAGE_GROUPS } = require('./image-tools')
const themeImages = require('./theme-images')

const STORAGE_KEY = 'pdf_toolbox_appearance_v1'
const SETTINGS_VERSION = 2
const THEME_CLOUD_ROOT = 'cloud://your-cloud-env.your-cloud-bucket/themes/'
const themeImage = filename => THEME_CLOUD_ROOT + filename
const PRESETS = [
  { id: 'default', name: '经典留白', category: '简约', description: '熟悉的清爽蓝紫', background: '#ffffff', pageBackground: '#edf1ff', image: '' },
  { id: 'art-monet-lilies', name: '莫奈·睡莲晨光', category: '西方艺术', description: '睡莲、水波与朦胧晨光', background: '#edf4eb', pageBackground: '#edf4eb', thumbnailY: 50, image: themeImage('art-monet-lilies.png') },
  { id: 'art-monet-bridge', name: '莫奈·花园拱桥', category: '西方艺术', description: '绿意漫过桥，也漫过日常', background: '#eef3e7', pageBackground: '#eef3e7', thumbnailY: 40, image: themeImage('art-monet-bridge.png') },
  { id: 'art-monet-harbor', name: '莫奈·印象海港', category: '西方艺术', description: '一轮橘日，唤醒雾中的海', background: '#eef0f2', pageBackground: '#eef0f2', thumbnailY: 45, image: themeImage('art-monet-harbor.png') },
  { id: 'art-vangogh-night', name: '梵高·星夜旋涡', category: '西方艺术', description: '深蓝星空里，藏着金色旋律', background: '#ebeff8', pageBackground: '#ebeff8', thumbnailY: 45, image: themeImage('art-vangogh-night.png') },
  { id: 'art-vangogh-wheat', name: '梵高·麦田晴风', category: '西方艺术', description: '麦浪与柏树，一起追着风', background: '#f4f1e4', pageBackground: '#f4f1e4', thumbnailY: 50, image: themeImage('art-vangogh-wheat.png') },
  { id: 'art-vangogh-almond', name: '梵高·杏花来信', category: '西方艺术', description: '蓝色天空，开满白色杏花', background: '#ebf4f5', pageBackground: '#ebf4f5', thumbnailY: 50, image: themeImage('art-vangogh-almond.png') },
  { id: 'art-picasso-portrait', name: '毕加索·几何肖像', category: '西方艺术', description: '把一个眼神，拆成几种视角', background: '#f0e9e3', pageBackground: '#f0e9e3', thumbnailY: 40, image: themeImage('art-picasso-portrait.png') },
  { id: 'art-picasso-guitar', name: '毕加索·蓝调吉他', category: '西方艺术', description: '安静的蓝，听得到弦的温度', background: '#e9edf2', pageBackground: '#e9edf2', thumbnailY: 50, image: themeImage('art-picasso-guitar.png') },
  { id: 'art-picasso-stilllife', name: '毕加索·立体静物', category: '西方艺术', description: '桌上的日常，也有新角度', background: '#f0e9df', pageBackground: '#f0e9df', thumbnailY: 50, image: themeImage('art-picasso-stilllife.png') },
  { id: 'art-qi-shrimp', name: '齐白石·水墨虾趣', category: '东方艺术', description: '几笔清墨，游出一池生动', background: '#f4f1e8', pageBackground: '#f4f1e8', thumbnailY: 50, image: themeImage('art-qi-shrimp.png') },
  { id: 'art-qi-lotus', name: '齐白石·荷塘蜻蜓', category: '东方艺术', description: '红荷与墨叶，留一处清凉', background: '#f3f0e7', pageBackground: '#f3f0e7', thumbnailY: 45, image: themeImage('art-qi-lotus.png') },
  { id: 'art-qi-crabs', name: '齐白石·秋叶小蟹', category: '东方艺术', description: '一枝秋叶，两只慢悠悠的小蟹', background: '#f4f0e5', pageBackground: '#f4f0e5', thumbnailY: 55, image: themeImage('art-qi-crabs.png') },
  { id: 'art-dali-clocks', name: '达利·流动时光', category: '西方艺术', description: '沙漠里的钟，慢成一场梦', background: '#f0e9df', pageBackground: '#f0e9df', thumbnailY: 48, image: themeImage('art-dali-clocks.png') },
  { id: 'art-dali-elephants', name: '达利·梦游长象', category: '西方艺术', description: '长长的象腿，走过柔软暮色', background: '#efe8dc', pageBackground: '#efe8dc', thumbnailY: 52, image: themeImage('art-dali-elephants.png') },
  { id: 'art-magritte-apple', name: '马格利特·礼帽苹果', category: '西方艺术', description: '一顶礼帽，一颗悬浮的小秘密', background: '#e8eef0', pageBackground: '#e8eef0', thumbnailY: 43, image: themeImage('art-magritte-apple.png') },
  { id: 'art-magritte-island', name: '马格利特·云上城堡', category: '西方艺术', description: '一块浮石，托起整座城堡', background: '#e9eff3', pageBackground: '#e9eff3', thumbnailY: 45, image: themeImage('art-magritte-island.png') },
  { id: 'art-klimt-embrace', name: '克里姆特·金色拥抱', category: '西方艺术', description: '把温柔，藏进金色花纹里', background: '#f2ead8', pageBackground: '#f2ead8', thumbnailY: 45, image: themeImage('art-klimt-embrace.png') },
  { id: 'art-klimt-tree', name: '克里姆特·生命之树', category: '西方艺术', description: '盘旋的树枝，长出金色梦境', background: '#f0e8d7', pageBackground: '#f0e8d7', thumbnailY: 50, image: themeImage('art-klimt-tree.png') },
  { id: 'art-matisse-birds', name: '马蒂斯·蓝鸟剪影', category: '西方艺术', description: '让蓝色小鸟，飞进轻松日常', background: '#f3f0e7', pageBackground: '#f3f0e7', thumbnailY: 50, image: themeImage('art-matisse-birds.png') },
  { id: 'art-matisse-room', name: '马蒂斯·红色房间', category: '西方艺术', description: '窗外是花园，窗内是自由', background: '#f2e9e5', pageBackground: '#f2e9e5', thumbnailY: 48, image: themeImage('art-matisse-room.png') },
  { id: 'art-hopper-diner', name: '霍珀·深夜咖啡', category: '西方艺术', description: '城市睡了，咖啡馆还亮着', background: '#e8eeea', pageBackground: '#e8eeea', thumbnailY: 52, image: themeImage('art-hopper-diner.png') },
  { id: 'art-mucha-flowers', name: '穆夏·花间少女', category: '西方艺术', description: '花环与卷线，写一封春日信', background: '#f1ecde', pageBackground: '#f1ecde', thumbnailY: 43, image: themeImage('art-mucha-flowers.png') },
  { id: 'art-hokusai-wave', name: '北斋·神奈川浪花', category: '东方艺术', description: '卷起的浪，托住远处的山', background: '#edf0e9', pageBackground: '#edf0e9', thumbnailY: 47, image: themeImage('art-hokusai-wave.png') },
  { id: 'art-hokusai-fuji', name: '北斋·赤富士晴空', category: '东方艺术', description: '红色山脊，遇见清朗天空', background: '#eeeade', pageBackground: '#eeeade', thumbnailY: 48, image: themeImage('art-hokusai-fuji.png') },
  { id: 'art-zhang-mountains', name: '张大千·泼彩青山', category: '东方艺术', description: '青绿与墨色，流成一片山河', background: '#e7efeb', pageBackground: '#e7efeb', thumbnailY: 48, image: themeImage('art-zhang-mountains.png') },
  { id: 'art-zhang-autumn', name: '张大千·秋山云渡', category: '东方艺术', description: '暖色山林，藏着一缕烟云', background: '#f0eadc', pageBackground: '#f0eadc', thumbnailY: 50, image: themeImage('art-zhang-autumn.png') },
  { id: 'art-mondrian-grid', name: '蒙德里安·三原色', category: '西方艺术', description: '红黄蓝，拼出利落好心情', background: '#f1f0e8', pageBackground: '#f1f0e8', thumbnailY: 50, image: themeImage('art-mondrian-grid.png') },
  { id: 'art-kandinsky-music', name: '康定斯基·色彩奏鸣', category: '西方艺术', description: '圆与线，也能弹奏一首歌', background: '#eeeade', pageBackground: '#eeeade', thumbnailY: 50, image: themeImage('art-kandinsky-music.png') },
  { id: 'duo-swing', name: '秋千超载', category: '搭子', description: '两位搭子，一张小秋千', background: '#f2f2df', pageBackground: '#f2f2df', thumbnailY: 15, image: themeImage('duo-swing.png') },
  { id: 'duo-parasol', name: '伞都被你抢了', category: '搭子', description: '撑伞很优雅，搭子很狼狈', background: '#edf4e8', pageBackground: '#edf4e8', thumbnailY: 40, image: themeImage('duo-parasol.png') },
  { id: 'duo-picnic', name: '野餐抢面包', category: '搭子', description: '假装看风景，手却很诚实', background: '#f7f0e3', pageBackground: '#f7f0e3', thumbnailY: 20, image: themeImage('duo-picnic.png') },
  { id: 'duo-ballroom', name: '舞会踩脚', category: '搭子', description: '表情要优雅，脚先借一下', background: '#f2e9ee', pageBackground: '#f2e9ee', thumbnailY: 15, image: themeImage('duo-ballroom.png') },
  { id: 'duo-balcony', name: '阳台摸鱼', category: '搭子', description: '今天的正事是晒太阳', background: '#edf3e6', pageBackground: '#edf3e6', thumbnailY: 55, image: themeImage('duo-balcony.png') },
  { id: 'duo-moor', name: '风中凌乱', category: '搭子', description: '风吹得很忙，搭子继续发呆', background: '#e8efec', pageBackground: '#e8efec', thumbnailY: 20, image: themeImage('duo-moor.png') },
  { id: 'duo-gondola', name: '水城搭子', category: '搭子', description: '划了半天，还在原地', background: '#eaf2f2', pageBackground: '#eaf2f2', thumbnailY: 40, image: themeImage('duo-gondola.png') },
  { id: 'duo-portrait', name: '合照别眨眼', category: '搭子', description: '你认真摆拍，它认真发呆', background: '#f5efe3', pageBackground: '#f5efe3', thumbnailY: 20, image: themeImage('duo-portrait.png') },
  { id: 'meme-mona', name: '豆式微笑', category: '名画', description: '名画级别的已读不回', background: '#edeedc', pageBackground: '#edeedc', thumbnailY: 15, image: themeImage('meme-mona.png') },
  { id: 'meme-pearl', name: '珍珠回眸', category: '名画', description: '回头确认谁在叫我', background: '#e9edf1', pageBackground: '#e9edf1', thumbnailY: 25, image: themeImage('meme-pearl.png') },
  { id: 'meme-sunflowers', name: '向日葵开会', category: '名画', description: '每一朵都在等下班', background: '#f3f1dd', pageBackground: '#f3f1dd', thumbnailY: 30, image: themeImage('meme-sunflowers.png') },
  { id: 'meme-touch', name: '指尖差一点', category: '名画', description: '宇宙大事，先击个掌', background: '#eeeee8', pageBackground: '#eeeee8', thumbnailY: 18, image: themeImage('meme-touch.png') },
  { id: 'meme-shell', name: '贝壳出道', category: '名画', description: 'C位站好了，风有点大', background: '#eff2e3', pageBackground: '#eff2e3', thumbnailY: 20, image: themeImage('meme-shell.png') },
  { id: 'meme-star', name: '星夜发呆', category: '名画', description: '看起来很忙，其实在放空', background: '#eaf0f6', pageBackground: '#eaf0f6', thumbnailY: 65, image: themeImage('meme-star.png') },
  { id: 'meme-academy', name: '豆包学院', category: '名画', description: '哲学讨论，困意先到', background: '#f0ede3', pageBackground: '#f0ede3', thumbnailY: 25, image: themeImage('meme-academy.png') },
  { id: 'meme-coronation', name: '加冕摸鱼王', category: '名画', description: '王冠有点重，先坐会儿', background: '#f1e9e4', pageBackground: '#f1e9e4', thumbnailY: 35, image: themeImage('meme-coronation.png') },
  { id: 'meme-horse', name: '骑马去下班', category: '名画', description: '气势拉满，方向随缘', background: '#edf0ea', pageBackground: '#edf0ea', thumbnailY: 15, image: themeImage('meme-horse.png') },
  { id: 'meme-banquet', name: '饭桌全是我', category: '名画', description: '聚餐很正式，抢饭很认真', background: '#f3eddf', pageBackground: '#f3eddf', thumbnailY: 25, image: themeImage('meme-banquet.png') },
  { id: 'meme-orchestra', name: '乐队不在线', category: '名画', description: '一个认真拉，三个在神游', background: '#eaece9', pageBackground: '#eaece9', thumbnailY: 25, image: themeImage('meme-orchestra.png') },
  { id: 'meme-gallery', name: '画廊逃跑计划', category: '名画', description: '上班的是画，下班的是我', background: '#eee9e2', pageBackground: '#eee9e2', thumbnailY: 25, image: themeImage('meme-gallery.png') },
  { id: 'surreal-spiral', name: '脑内豆包', category: '脑洞', description: '脑子里开了一场豆包大会', background: '#f2eddb', pageBackground: '#f2eddb', thumbnailY: 50, image: themeImage('surreal-spiral.png') },
  { id: 'surreal-clock', name: '时间融化了', category: '脑洞', description: '等到钟都软了，还没开始', background: '#eef0e7', pageBackground: '#eef0e7', thumbnailY: 45, image: themeImage('surreal-clock.png') },
  { id: 'surreal-cloud', name: '云端开小差', category: '脑洞', description: '今天的会议在天上开', background: '#edf2f8', pageBackground: '#edf2f8', thumbnailY: 50, image: themeImage('surreal-cloud.png') },
  { id: 'surreal-storm', name: '全员晕船', category: '脑洞', description: '船长很坚定，乘客很迷茫', background: '#e9eff1', pageBackground: '#e9eff1', thumbnailY: 65, image: themeImage('surreal-storm.png') },
  { id: 'surf-salt', name: '海盐冲浪', category: '夏日', description: '把海风装进日常', background: '#edf8fb', pageBackground: '#edf8fb', image: themeImage('surf-salt.jpg') },
  { id: 'neon-rain', name: '雨夜霓虹', category: '潮酷', description: '收藏城市的浪漫夜色', background: '#eeeefa', pageBackground: '#eeeefa', image: themeImage('neon-rain.jpg') },
  { id: 'cat-gaming', name: '橘猫游戏室', category: '萌趣', description: '快乐加载中', background: '#fff1e8', pageBackground: '#fff1e8', image: themeImage('cat-gaming.jpg') },
  { id: 'comic-weekend', name: '漫画周末', category: '漫画', description: '给生活加点想象力', background: '#fff5df', pageBackground: '#fff5df', image: themeImage('comic-weekend.jpg') },
  { id: 'aurora-cabin', name: '极光雪屋', category: '风景', description: '在雪地里等一束光', background: '#edf3fc', pageBackground: '#edf3fc', image: themeImage('aurora-cabin.jpg') },
  { id: 'lime-soda', name: '青柠气泡', category: '清新', description: '一口清爽好心情', background: '#f0f8e8', pageBackground: '#f0f8e8', image: themeImage('lime-soda.jpg') },
  { id: 'nailoong-mushroom', name: '奶龙蘑菇派对', category: '萌趣', description: '在蘑菇森林里快乐起舞', background: '#f3f6e8', pageBackground: '#f3f6e8', image: themeImage('nailoong-mushroom.jpg') },
  { id: 'nailoong-sunshine', name: '奶龙拥抱晴天', category: '萌趣', description: '张开双手，接住好心情', background: '#eef7ed', pageBackground: '#eef7ed', image: themeImage('nailoong-sunshine.jpg') },
  { id: 'cyber-sky', name: '赛博晴空', category: '潮酷', description: '透明城市里的蓝色假日', background: '#eaf4ff', pageBackground: '#eaf4ff', image: themeImage('cyber-sky.jpg') },
  { id: 'matcha-camp', name: '抹茶露营', category: '治愈', description: '把周末搬进山野', background: '#eef5e7', pageBackground: '#eef5e7', image: themeImage('matcha-camp.jpg') },
  { id: 'vinyl-sunday', name: '周日唱片', category: '复古', description: '让日常慢半拍', background: '#fff1e4', pageBackground: '#fff1e4', image: themeImage('vinyl-sunday.jpg') },
  { id: 'shiba-skate', name: '柴犬滑板社', category: '萌趣', description: '快乐正在加速', background: '#edf5ff', pageBackground: '#edf5ff', image: themeImage('shiba-skate.jpg') },
  { id: 'strawberry-cloud', name: '草莓甜梦', category: '甜酷', description: '今天也要甜一点', background: '#fff0f4', pageBackground: '#fff0f4', image: themeImage('strawberry-cloud.jpg') },
  { id: 'moon-store', name: '月球便利店', category: '幻想', description: '贩卖一点宇宙浪漫', background: '#eeeefe', pageBackground: '#eeeefe', image: themeImage('moon-store.jpg') },
  { id: 'sakura-train', name: '樱花下一站', category: '动漫', description: '坐上开往春天的电车', background: '#fff1f4', pageBackground: '#fff1f4', image: themeImage('sakura-train.jpg') },
  { id: 'jellyfish-dream', name: '水母梦境', category: '梦幻', description: '漂进一片发光的海', background: '#eff0ff', pageBackground: '#eff0ff', image: themeImage('jellyfish-dream.jpg') },
  { id: 'bunny-beats', name: '小兔听歌中', category: '萌趣', description: '戴上耳机，快乐暂停', background: '#fff2ef', pageBackground: '#fff2ef', image: themeImage('bunny-beats.jpg') },
  { id: 'doodle-pop', name: '涂鸦放电', category: '潮趣', description: '今天的快乐不设限', background: '#f6f5e9', pageBackground: '#f6f5e9', image: themeImage('doodle-pop.jpg') },
  { id: 'kangaroo-party', name: '袋鼠放飞', category: '趣味', description: '今天主打一个开心', background: '#fff8df', pageBackground: '#fff8df', image: themeImage('kangaroo-party.jpg') },
  { id: 'cow-sideeye', name: '奶牛无语', category: '趣味', description: '一个眼神，自己体会', background: '#f1f7e9', pageBackground: '#f1f7e9', image: themeImage('cow-sideeye.jpg') },
  { id: 'cow-chill', name: '奶牛躺平', category: '趣味', description: '休息一下再继续', background: '#f3f5e5', pageBackground: '#f3f5e5', image: themeImage('cow-chill.jpg') },
  { id: 'bull-surprise', name: '黄牛震惊', category: '趣味', description: '怎么还有这种操作', background: '#fff0e6', pageBackground: '#fff0e6', image: themeImage('bull-surprise.jpg') },
  { id: 'sunset-friends', name: '落日小分队', category: '趣味', description: '和搭子一起看晚霞', background: '#fff0e6', pageBackground: '#fff0e6', image: themeImage('sunset-friends.jpg') },
  { id: 'bull-chef', name: '牛大厨开饭', category: '趣味', description: '生活要有点烟火气', background: '#fff3e7', pageBackground: '#fff3e7', image: themeImage('bull-chef.jpg') },
  { id: 'kangaroo', name: '袋鼠摸鱼', category: '萌趣', description: '美团袋鼠的松弛午后', background: '#fff8e6', pageBackground: '#fff4da', image: themeImage('kangaroo.jpg') },
  { id: 'nailoong', name: '奶龙吹海风', category: '萌趣', description: '今天也要保持好心情', background: '#edf6ff', pageBackground: '#e4f1fb', image: themeImage('nailoong.jpg') },
  { id: 'starlight', name: '星河漫游', category: '梦幻', description: '把银河装进口袋', background: '#f2efff', pageBackground: '#eae7fa', image: themeImage('starlight.jpg') },
  { id: 'hologram', name: '液态幻想', category: '抽象', description: '镭射流光与玻璃气泡', background: '#f3f1fa', pageBackground: '#eae8f5', image: themeImage('hologram.jpg') },
  { id: 'pixel', name: '像素假日', category: '像素', description: '走进游戏里的夏天', background: '#edf7f0', pageBackground: '#e0f0e8', image: themeImage('pixel.jpg') },
  { id: 'sunset', name: '橘子海', category: '风景', description: '收藏一场海边日落', background: '#fff2e9', pageBackground: '#f7e9e1', image: themeImage('sunset.jpg') },
  { id: 'capybara', name: '水豚发呆日', category: '动物', description: '允许自己放空一小会', background: '#f8f6e9', pageBackground: '#efefdf', image: themeImage('capybara.jpg') },
  { id: 'mist', name: '山间来信', category: '风景', description: '青山、薄雾与湖水', background: '#edf7f3', pageBackground: '#e4f1ed', image: themeImage('misty-lake.jpg') },
  { id: 'kitten', name: '猫咪午后', category: '动物', description: '把温柔放进日常', background: '#fff7ee', pageBackground: '#faf0e4', image: themeImage('meadow-kitten.jpg') },
]
const HOME_CARD_TARGETS = [{ key: 'recent', title: '最近使用' }].concat(TOOL_GROUPS.map(group => ({ key: group.key, title: group.title })))
const IMAGE_CARD_TARGETS = [{ key: 'image-recent', title: '最近使用' }].concat(IMAGE_GROUPS.map(group => ({ key: group.key, title: group.title })))
const CARD_TARGETS = HOME_CARD_TARGETS.concat(IMAGE_CARD_TARGETS)
const PAGE_TARGETS = [
  { key: 'home', title: '首页' }, { key: 'images', title: '图片' }, { key: 'files', title: '文件' },
  { key: 'help', title: '帮助' }, { key: 'profile', title: '我的' }
]
const STARTER_THEME_SETS = [
  { home: 'surf-salt', cards: ['surf-salt', 'sunset', 'matcha-camp', 'lime-soda', 'sakura-train', 'aurora-cabin', 'kitten', 'mist'] },
  { home: 'nailoong-mushroom', cards: ['nailoong-sunshine', 'nailoong-mushroom', 'shiba-skate', 'bunny-beats', 'kangaroo', 'capybara', 'cat-gaming', 'kitten'] },
  { home: 'starlight', cards: ['moon-store', 'starlight', 'jellyfish-dream', 'hologram', 'cyber-sky', 'neon-rain', 'sakura-train', 'aurora-cabin'] },
  { home: 'sunset', cards: ['sunset-friends', 'sunset', 'surf-salt', 'matcha-camp', 'strawberry-cloud', 'vinyl-sunday', 'capybara', 'mist'] },
  { home: 'comic-weekend', cards: ['doodle-pop', 'comic-weekend', 'pixel', 'cat-gaming', 'hologram', 'strawberry-cloud', 'bunny-beats', 'kangaroo-party'] },
  { home: 'lime-soda', cards: ['lime-soda', 'matcha-camp', 'kitten', 'shiba-skate', 'sakura-train', 'aurora-cabin', 'capybara', 'jellyfish-dream'] }
]

function preset(id) { return PRESETS.find(item => item.id === id) || PRESETS[0] }
function normalize(value) {
  const source = value && typeof value === 'object' ? value : {}
  const settings = { version: SETTINGS_VERSION, imageStarterInitialized: source.imageStarterInitialized === true, cards: {}, pages: {} }
  ;[['cards', CARD_TARGETS], ['pages', PAGE_TARGETS]].forEach(([kind, targets]) => {
    targets.forEach(target => {
      const value = source[kind] && source[kind][target.key]
      const previousRecent = kind === 'cards' && target.key === 'image-recent' && value === undefined
        ? source.cards && source.cards.recent : value
      settings[kind][target.key] = preset(previousRecent).id
    })
  })
  return settings
}
function read() {
  try { return normalize(wx.getStorageSync(STORAGE_KEY)) } catch (error) { return normalize(null) }
}
function save(value) {
  const settings = normalize(value)
  // A saved classic background is also an explicit choice.
  settings.imageStarterInitialized = true
  wx.setStorageSync(STORAGE_KEY, settings)
  return settings
}
function hasCustomTheme(settings) {
  return Object.values(settings.cards).some(id => id !== 'default') || Object.values(settings.pages).some(id => id !== 'default')
}
function starterTheme() {
  const selected = STARTER_THEME_SETS[Math.floor(Math.random() * STARTER_THEME_SETS.length)] || STARTER_THEME_SETS[0]
  const settings = normalize(null)
  settings.pages.home = selected.home
  settings.pages.images = selected.home
  settings.imageStarterInitialized = true
  CARD_TARGETS.forEach((target, index) => { settings.cards[target.key] = selected.cards[index % selected.cards.length] })
  return settings
}
function ensureHomeStarterTheme() {
  try {
    const stored = wx.getStorageSync(STORAGE_KEY)
    const settings = normalize(stored)
    if (stored && Number(stored.version) >= SETTINGS_VERSION) return settings
    const initial = hasCustomTheme(settings) ? settings : starterTheme()
    wx.setStorageSync(STORAGE_KEY, initial)
    return initial
  } catch (error) {
    return starterTheme()
  }
}
function ensureImagesStarterTheme() {
  const settings = ensureHomeStarterTheme()
  if (settings.imageStarterInitialized) return settings
  // Upgrade existing users whose image page has never received a starter theme.
  // Keep a previously reset all-classic layout and any chosen image/card styles.
  if (settings.pages.images === 'default' && hasCustomTheme(settings)) {
    const initial = starterTheme()
    settings.pages.images = initial.pages.images
    IMAGE_GROUPS.forEach(group => {
      if (settings.cards[group.key] === 'default') settings.cards[group.key] = initial.cards[group.key]
    })
    if (settings.cards['image-recent'] === 'default') settings.cards['image-recent'] = initial.cards['image-recent']
  }
  settings.imageStarterInitialized = true
  try { wx.setStorageSync(STORAGE_KEY, settings) } catch (error) {}
  return settings
}
function visual(id, kind) {
  const item = preset(id)
  const active = item.id !== 'default'
  return {
    id: item.id, name: item.name, image: themeImages.source(item.image), fileID: item.image,
    imageError: themeImages.failed(item.image), active,
    style: active ? 'background:' + (kind === 'pages' ? item.pageBackground : item.background) + ';' : '',
    swatch: 'background:' + (kind === 'pages' ? item.pageBackground : item.background) + ';'
  }
}
function applyToPage(page) {
  const key = String(page.route || '').split('/')[1]
  if (!PAGE_TARGETS.some(item => item.key === key)) return
  const settings = key === 'home' ? ensureHomeStarterTheme() : key === 'images' ? ensureImagesStarterTheme() : read()
  const data = { pageTheme: visual(settings.pages[key], 'pages') }
  if (key === 'home' || key === 'images') {
    data.cardThemes = {}
    CARD_TARGETS.forEach(target => { data.cardThemes[target.key] = visual(settings.cards[target.key], 'cards') })
  }
  page.setData(data)
  const request = (page._appearanceRequest || 0) + 1
  page._appearanceRequest = request
  const ids = [settings.pages[key]].concat(data.cardThemes ? Object.values(settings.cards) : [])
  if (typeof wx === 'undefined' || !wx.cloud || !wx.cloud.getTempFileURL) return
  themeImages.load(ids.map(id => preset(id).image)).then(() => {
    if (page._pageDisposed || page._appearanceRequest !== request) return
    const resolved = { pageTheme: visual(settings.pages[key], 'pages') }
    if (data.cardThemes) {
      resolved.cardThemes = {}
      CARD_TARGETS.forEach(target => { resolved.cardThemes[target.key] = visual(settings.cards[target.key], 'cards') })
    }
    page.setData(resolved)
  })
}

module.exports = { THEME_CLOUD_ROOT, PRESETS, HOME_CARD_TARGETS, IMAGE_CARD_TARGETS, CARD_TARGETS, PAGE_TARGETS, STARTER_THEME_SETS, normalize, read, save, visual, applyToPage }
