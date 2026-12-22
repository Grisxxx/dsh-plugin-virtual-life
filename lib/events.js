// 虚拟生活事件库：随机挑选一件日常小事，并给出完成它大致需要的时间。
// 事件全部是普通、健康、日常向的生活片段（衣、食、住、行、喝、洗漱如厕、睡眠、休闲）。
import { randomUUID } from 'node:crypto';

/** 一天中的时段：早上 / 下午 / 傍晚到夜里 / 深夜 */
export function periodOf(date) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 23) return 'evening';
  return 'night';
}

const ANY = ['morning', 'afternoon', 'evening', 'night'];

/**
 * 模板字段：
 * - id            模板唯一标识
 * - category      分类 key
 * - categoryLabel 分类标签（衣 / 食 / 喝 / 住 / 行 / 漱 / 睡 / 闲）
 * - icon          小图标
 * - title         事件标题（可含 {key} 占位符）
 * - summary       事件经过（可含 {key} 占位符）
 * - minutes       [最短分钟, 最长分钟]
 * - periods       允许发生的时段（缺省为任意时段）
 * - options       随机细节池：{ key: [候选值...] }
 */
export const TEMPLATES = [
  // ───────────── 衣 ─────────────
  {
    id: 'laundry-fold', category: 'clothes', categoryLabel: '衣', icon: '👕',
    title: '把晾干的衣服收进来叠好',
    summary: '阳台上晾着的衣服已经干了，你把它们一件件收下来，抖平、叠整齐，再分门别类放进衣柜。',
    minutes: [8, 15],
  },
  {
    id: 'outfit-tomorrow', category: 'clothes', categoryLabel: '衣', icon: '🧥',
    title: '挑好明天要穿的衣服',
    summary: '你打开衣柜，对着镜子比划了几套搭配，最后挑出一套最顺眼的挂好，免得明天早上手忙脚乱。',
    minutes: [5, 10], periods: ['evening', 'night'],
  },
  {
    id: 'iron-shirt', category: 'clothes', categoryLabel: '衣', icon: '👔',
    title: '熨平一件起皱的衬衫',
    summary: '你翻出有点皱的衬衫，认真地熨平每一道褶子，直到布料变得服服帖帖。',
    minutes: [6, 12],
  },
  {
    id: 'hand-wash', category: 'clothes', categoryLabel: '衣', icon: '🧼',
    title: '手洗一件贴身衣物',
    summary: '你把换下的贴身衣物用温水和洗衣液揉洗干净，拧干后挂到通风的地方。',
    minutes: [6, 10],
  },
  {
    id: 'bedsheet', category: 'clothes', categoryLabel: '衣', icon: '🛏️',
    title: '换一套干净的床单被套',
    summary: '你把旧床单拆下来，抖开带着洗衣液香味的新床单，一点点铺平、掖好四角。',
    minutes: [10, 20],
  },
  {
    id: 'sew-button', category: 'clothes', categoryLabel: '衣', icon: '🧵',
    title: '缝好衣服上松掉的纽扣',
    summary: '你找出针线盒，就着灯光把松动的纽扣一针一线缝紧，打了个结剪断线头。',
    minutes: [5, 12],
  },
  {
    id: 'tidy-look', category: 'clothes', categoryLabel: '衣', icon: '🪞',
    title: '在镜子前整理仪容再出门',
    summary: '你在玄关的镜子前理了理头发和衣领，确认自己看起来清清爽爽的，才伸手去拧门把手。',
    minutes: [2, 5],
  },

  // ───────────── 食 ─────────────
  {
    id: 'cook-noodles', category: 'food', categoryLabel: '食', icon: '🍜',
    title: '给自己煮一碗{flavor}汤面',
    summary: '你烧开水下面，切了点葱花，又卧了一个荷包蛋，热腾腾的{flavor}汤面很快就出锅了。',
    minutes: [12, 20], options: { flavor: ['番茄', '青菜', '葱油', '菌菇', '酸汤'] },
  },
  {
    id: 'egg-toast', category: 'food', categoryLabel: '食', icon: '🍳',
    title: '煎一个溏心蛋配吐司',
    summary: '你把吐司放进小烤箱，平底锅里煎了个边缘焦脆、蛋黄还流心的荷包蛋，厨房里满是香味。',
    minutes: [6, 10], periods: ['morning'],
  },
  {
    id: 'rice-cooker', category: 'food', categoryLabel: '食', icon: '🍚',
    title: '淘米煮饭，等电饭煲跳闸',
    summary: '你量好米、淘洗两遍，按下电饭煲的开关，听着锅里咕嘟咕嘟的声音，慢慢等饭香飘出来。',
    minutes: [30, 45], periods: ['morning', 'afternoon', 'evening'],
  },
  {
    id: 'stew-pot', category: 'food', categoryLabel: '食', icon: '🍲',
    title: '小火慢炖一锅{stew}',
    summary: '你把食材切块下锅，小火慢炖，时不时掀开锅盖搅一搅，厨房里渐渐弥漫起浓郁的香气。',
    minutes: [50, 80], periods: ['afternoon', 'evening'],
    options: { stew: ['番茄牛腩', '土豆排骨', '萝卜玉米汤', '菌菇鸡汤'] },
  },
  {
    id: 'wrap-dumplings', category: 'food', categoryLabel: '食', icon: '🥟',
    title: '包一盘{dumpling}饺子',
    summary: '你和好面、擀皮、调馅，把一个个饺子捏出漂亮的褶子，排满了一整块案板。',
    minutes: [45, 70], periods: ['afternoon', 'evening'],
    options: { dumpling: ['白菜猪肉', '韭菜鸡蛋', '玉米虾仁'] },
  },
  {
    id: 'stir-fry', category: 'food', categoryLabel: '食', icon: '🥬',
    title: '系上围裙炒两个家常小菜',
    summary: '你择菜、洗菜、切菜，锅里油热后滋啦一声，两个色香味俱全的小菜很快就上了桌。',
    minutes: [15, 25], periods: ['morning', 'afternoon', 'evening'],
  },
  {
    id: 'bake-dessert', category: 'food', categoryLabel: '食', icon: '🧁',
    title: '烤一炉{dessert}',
    summary: '你称好面粉和黄油，把面糊送进烤箱，守在旁边看它一点点膨胀、上色，甜香飘满了屋子。',
    minutes: [30, 45], options: { dessert: ['曲奇饼干', '纸杯蛋糕', '黄油小面包'] },
  },
  {
    id: 'fruit-plate', category: 'food', categoryLabel: '食', icon: '🍎',
    title: '切一盘水果慢慢吃',
    summary: '你把洗好的水果切成小块摆成一小盘，用叉子一块一块地吃，清甜的汁水在嘴里散开。',
    minutes: [3, 6],
  },
  {
    id: 'eat-breakfast', category: 'food', categoryLabel: '食', icon: '🥣',
    title: '认真吃一顿热乎的早餐',
    summary: '你坐下来，一口一口吃着还冒着热气的早餐，胃里暖起来，整个人也清醒了不少。',
    minutes: [10, 15], periods: ['morning'],
  },
  {
    id: 'eat-meal', category: 'food', categoryLabel: '食', icon: '🍛',
    title: '放下手里的事，好好吃一顿饭',
    summary: '你认认真真坐下来吃饭，一口饭一口菜，不慌不忙，忙了半天的身体重新有了力气。',
    minutes: [15, 25], periods: ['afternoon', 'evening'],
  },
  {
    id: 'afternoon-tea', category: 'food', categoryLabel: '食', icon: '🍰',
    title: '给自己准备一份下午茶',
    summary: '你摆出一块小蛋糕和几块饼干，坐在窗边慢慢享用，顺便发了会儿呆。',
    minutes: [5, 10], periods: ['afternoon'],
  },
  {
    id: 'night-snack', category: 'food', categoryLabel: '食', icon: '🥟',
    title: '煮一碗小馄饨当夜宵',
    summary: '夜里有点饿，你煮了一碗皮薄馅嫩的小馄饨，连汤都喝得干干净净，胃里暖融融的。',
    minutes: [10, 20], periods: ['evening', 'night'],
  },
  {
    id: 'open-snack', category: 'food', categoryLabel: '食', icon: '🍪',
    title: '拆一包{snack}解解馋',
    summary: '你拆开一包{snack}，咯吱咯吱地嚼着，边吃边盘算着待会儿要做什么。',
    minutes: [3, 6], options: { snack: ['薯片', '坚果', '小饼干', '果干'] },
  },

  // ───────────── 喝 ─────────────
  {
    id: 'brew-tea', category: 'drink', categoryLabel: '喝', icon: '🍵',
    title: '烧一壶水，泡一杯{drink}',
    summary: '水烧开后你冲开茶叶，看着热气袅袅升起，捧起杯子小口小口地抿着{drink}，整个人都松快下来。',
    minutes: [5, 8], options: { drink: ['茉莉花茶', '陈皮普洱', '桂花乌龙', '热柠檬水', '红枣枸杞茶'] },
  },
  {
    id: 'warm-cup', category: 'drink', categoryLabel: '喝', icon: '🥛',
    title: '给自己冲一杯{drink}',
    summary: '你冲了一杯{drink}，试了试温度，捧在手心里慢慢喝完，从喉咙一路暖到胃里。',
    minutes: [2, 4], options: { drink: ['温牛奶', '蜂蜜水', '热可可', '红糖姜茶'] },
  },
  {
    id: 'pour-over', category: 'drink', categoryLabel: '喝', icon: '☕',
    title: '手冲一杯咖啡',
    summary: '你把咖啡豆磨成粉，架好滤杯，一圈圈注水，看着咖啡液一滴滴落进杯里，苦香在空气里散开。',
    minutes: [6, 10], periods: ['morning', 'afternoon'],
  },
  {
    id: 'boil-sweet-soup', category: 'drink', categoryLabel: '喝', icon: '🍶',
    title: '煮一壶{soup}',
    summary: '你把材料洗净放进壶里，小火慢煮，看着汤色渐渐变深，酸甜的气味一点点漫出来，放凉后正好喝。',
    minutes: [30, 60], options: { soup: ['酸梅汤', '银耳羹', '冰糖雪梨水'] },
  },
  {
    id: 'soy-milk', category: 'drink', categoryLabel: '喝', icon: '🥤',
    title: '下楼买一杯热{drink}',
    summary: '你换了鞋下楼，在街角的小店买了一杯热{drink}，捧在手里慢慢走回来。',
    minutes: [8, 15], periods: ['morning'], options: { drink: ['豆浆', '牛奶', '米浆'] },
  },
  {
    id: 'warm-water', category: 'drink', categoryLabel: '喝', icon: '💧',
    title: '喝一大杯温水',
    summary: '你倒了一杯温水，仰头一口气喝了大半杯，干燥的嗓子舒服了不少。',
    minutes: [1, 2],
  },

  // ───────────── 住 ─────────────
  {
    id: 'tidy-desk', category: 'home', categoryLabel: '住', icon: '🗂️',
    title: '整理凌乱的桌面',
    summary: '你把桌上的东西归位，扔掉废纸，把笔和本子摆整齐，再擦掉浮灰，桌面一下子清爽了。',
    minutes: [10, 20],
  },
  {
    id: 'sweep-mop', category: 'home', categoryLabel: '住', icon: '🧹',
    title: '扫地、拖一遍地板',
    summary: '你先扫净地上的碎屑和头发，再拧干拖把，把地板来来回回拖得发亮。',
    minutes: [15, 25],
  },
  {
    id: 'water-plants', category: 'home', categoryLabel: '住', icon: '🪴',
    title: '给绿植浇水、擦擦叶子',
    summary: '你提着喷壶给几盆绿植浇了水，又用湿布把叶片上的灰尘一片片擦干净，叶子绿得发亮。',
    minutes: [5, 10],
  },
  {
    id: 'clean-fridge', category: 'home', categoryLabel: '住', icon: '🧊',
    title: '收拾冰箱，清理过期的东西',
    summary: '你把冰箱里的东西一样样拿出来检查，扔掉过期的，剩下的按类别摆好，还顺手擦了擦隔层。',
    minutes: [10, 20],
  },
  {
    id: 'take-trash', category: 'home', categoryLabel: '住', icon: '🗑️',
    title: '换垃圾袋，把垃圾拿出去扔掉',
    summary: '你把各个房间的垃圾桶清空，换上新袋子，系好垃圾袋拎下楼，丢进分类垃圾桶里。',
    minutes: [3, 8],
  },
  {
    id: 'tidy-closet', category: 'home', categoryLabel: '住', icon: '📚',
    title: '整理衣柜和书架',
    summary: '你把衣服按季节重新叠放，又把书架上的书按高矮排齐，翻出了几件差点被遗忘的小物件。',
    minutes: [15, 30],
  },
  {
    id: 'wipe-glass', category: 'home', categoryLabel: '住', icon: '🪟',
    title: '擦一擦窗户和镜子',
    summary: '你喷上玻璃水，用报纸把窗户和镜子擦得亮堂堂的，窗外的光透进来都显得干净了几分。',
    minutes: [10, 20],
  },
  {
    id: 'air-out', category: 'home', categoryLabel: '住', icon: '🌬️',
    title: '开窗通风，喷一点{smell}',
    summary: '你把窗户推开让风灌进来，给房间换了换气，又轻轻喷了一点{smell}，空气变得清新好闻。',
    minutes: [5, 10], options: { smell: ['柑橘香氛', '白茶味喷雾', '淡淡的花香'] },
  },
  {
    id: 'make-bed', category: 'home', categoryLabel: '住', icon: '🛌',
    title: '把床铺得整整齐齐',
    summary: '你把被子抖开叠好，拍松枕头，把床单的褶皱抹平，看着就让人想躺上去。',
    minutes: [4, 8],
  },
  {
    id: 'dust-wipe', category: 'home', categoryLabel: '住', icon: '🧽',
    title: '擦一擦桌柜上的灰尘',
    summary: '你端来一盆清水，把桌柜、窗台和摆件都仔细抹了一遍，指尖碰到的每一处都干干净净的。',
    minutes: [8, 15],
  },

  // ───────────── 行 ─────────────
  {
    id: 'walk-community', category: 'travel', categoryLabel: '行', icon: '🚶',
    title: '下楼在小区里散步一圈',
    summary: '你换上舒服的鞋子下楼，沿着小路慢慢走了一圈，风吹在脸上，路灯把影子拉得长长的。',
    minutes: [20, 35],
  },
  {
    id: 'convenience-store', category: 'travel', categoryLabel: '行', icon: '🏪',
    title: '走去便利店买点东西',
    summary: '你溜达去附近的便利店，挑了{thing}，结完账拎着小袋子慢悠悠地走回来。',
    minutes: [15, 30],
    options: { thing: ['一瓶酸奶和一包纸巾', '明天的早餐', '一支护手霜', '几节电池'] },
  },
  {
    id: 'wet-market', category: 'travel', categoryLabel: '行', icon: '🥦',
    title: '去菜市场转一圈',
    summary: '你挎着布袋去了菜市场，在摊位前挑挑拣拣，和摊主讨价还价，最后拎着新鲜的菜回来。',
    minutes: [25, 45], periods: ['morning', 'afternoon'],
  },
  {
    id: 'bus-library', category: 'travel', categoryLabel: '行', icon: '🚌',
    title: '坐公交去图书馆待一会儿',
    summary: '你坐上公交，靠着窗看街景一格格后退，到了图书馆挑了个靠窗的位置，翻了几页喜欢的书。',
    minutes: [30, 50], periods: ['morning', 'afternoon'],
  },
  {
    id: 'bike-park', category: 'travel', categoryLabel: '行', icon: '🚲',
    title: '骑共享单车去公园',
    summary: '你扫了一辆共享单车，沿着林荫道一路骑到公园，风从耳边掠过，心情也跟着轻快起来。',
    minutes: [20, 40], periods: ['morning', 'afternoon'],
  },
  {
    id: 'supermarket', category: 'travel', categoryLabel: '行', icon: '🛒',
    title: '逛超市采购一周的食材',
    summary: '你推着购物车在货架间慢慢逛，挑好蔬菜、水果和日用品，结账时拎了满满两大袋。',
    minutes: [30, 60], periods: ['afternoon', 'evening'],
  },
  {
    id: 'sunset-watch', category: 'travel', categoryLabel: '行', icon: '🌇',
    title: '傍晚出门看一场晚霞',
    summary: '你走到开阔的地方，抬头看天边的云被染成橘红和粉紫色，站着看了好一会儿，舍不得挪开眼。',
    minutes: [15, 25], periods: ['evening'],
  },
  {
    id: 'pharmacy', category: 'travel', categoryLabel: '行', icon: '💊',
    title: '去药店买些常备药',
    summary: '你去了街角的药店，仔细看了说明，买了些{medicine}回来放进小药箱里。',
    minutes: [10, 20], options: { medicine: ['创可贴和碘伏', '感冒冲剂', '肠胃药', '润喉糖'] },
  },
  {
    id: 'pickup-parcel', category: 'travel', categoryLabel: '行', icon: '📦',
    title: '去驿站取快递',
    summary: '你拿上取件码去了驿站，在一排货架里找到自己的包裹，拆开一看，是期待已久的小东西。',
    minutes: [8, 15],
  },

  // ───────────── 洗漱 / 如厕 ─────────────
  {
    id: 'big-business', category: 'body', categoryLabel: '漱', icon: '🚽',
    title: '去洗手间解决一下“人生大事”',
    summary: '你放下手机，去洗手间痛痛快快地解决了一下，出来的时候整个人都轻松了。',
    minutes: [5, 12],
  },
  {
    id: 'small-business', category: 'body', categoryLabel: '漱', icon: '🚻',
    title: '去趟洗手间，顺便洗把脸',
    summary: '你去洗手间小解了一下，又用凉水洗了把脸，镜子里的人看起来精神了不少。',
    minutes: [2, 4],
  },
  {
    id: 'brush-skincare', category: 'body', categoryLabel: '漱', icon: '🪥',
    title: '刷牙洗脸，认真护肤',
    summary: '你挤好牙膏仔细刷了牙，用洗面奶洗了脸，再拍上爽肤水、抹好面霜，清清爽爽的。',
    minutes: [5, 8],
  },
  {
    id: 'hot-shower', category: 'body', categoryLabel: '漱', icon: '🚿',
    title: '冲一个热水澡',
    summary: '你把水温调得刚刚好，热水从头顶淋下来，一天的疲惫仿佛都被冲进了下水道。',
    minutes: [15, 25], periods: ['evening', 'night'],
  },
  {
    id: 'foot-bath', category: 'body', categoryLabel: '漱', icon: '🦶',
    title: '泡个热水脚',
    summary: '你放好一盆温热水，把脚慢慢浸进去，暖意顺着小腿往上爬，舒服得眯起了眼睛。',
    minutes: [15, 25], periods: ['evening', 'night'],
  },
  {
    id: 'floss', category: 'body', categoryLabel: '漱', icon: '🦷',
    title: '用牙线仔细清理牙缝',
    summary: '你对着镜子用牙线一根根清理牙缝，再漱了漱口，嘴里清清爽爽的。',
    minutes: [3, 5], periods: ['evening', 'night'],
  },

  // ───────────── 睡 ─────────────
  {
    id: 'afternoon-nap', category: 'rest', categoryLabel: '睡', icon: '😴',
    title: '午后小憩一会儿',
    summary: '你拉上窗帘，枕着软软的枕头躺下，本来只想眯十分钟，结果舒舒服服睡了一小觉。',
    minutes: [20, 40], periods: ['afternoon'],
  },
  {
    id: 'night-sleep', category: 'rest', categoryLabel: '睡', icon: '🌙',
    title: '钻进被窝，好好睡一觉',
    summary: '你关掉大灯，把被子拉到下巴，找了个最舒服的姿势窝好，没一会儿困意就涌上来了。',
    minutes: [360, 540], periods: ['night'],
  },
  {
    id: 'read-in-bed', category: 'rest', categoryLabel: '睡', icon: '📖',
    title: '睡前靠在床头看几页书',
    summary: '你靠在床头，就着台灯翻开一本书，一页页翻过去，房间安静得只听得见翻书声。',
    minutes: [15, 30], periods: ['night'],
  },
  {
    id: 'stretch', category: 'rest', categoryLabel: '睡', icon: '🧘',
    title: '伸个懒腰，做几分钟拉伸',
    summary: '你站起来活动了一下僵硬的肩颈，认认真真做了几个拉伸动作，骨头咔咔响了几声，浑身舒坦。',
    minutes: [5, 10],
  },
  {
    id: 'eye-rest', category: 'rest', categoryLabel: '睡', icon: '😌',
    title: '闭上眼睛歇一会儿眼睛',
    summary: '你把屏幕关掉，闭上眼睛靠在椅背上，听着窗外的声音放空了几分钟。',
    minutes: [4, 8],
  },

  // ───────────── 闲 ─────────────
  {
    id: 'diary', category: 'leisure', categoryLabel: '闲', icon: '📓',
    title: '记几行今天的小日记',
    summary: '你翻开笔记本，把今天发生的小事和一点点心情写下来，字迹不算工整，却让人觉得踏实。',
    minutes: [10, 15], periods: ['evening', 'night'],
  },
  {
    id: 'listen-music', category: 'leisure', categoryLabel: '闲', icon: '🎧',
    title: '戴上耳机听几首歌',
    summary: '你戴上耳机，选了喜欢的歌单，跟着旋律轻轻晃着脑袋，脚趾也在拖鞋里打着拍子。',
    minutes: [8, 15],
  },
  {
    id: 'puzzle', category: 'leisure', categoryLabel: '闲', icon: '🧩',
    title: '拼一会儿拼图',
    summary: '你把拼图倒在桌上，按颜色分好，一块一块地对照着缺口试，不知不觉就拼出了一小片。',
    minutes: [20, 40],
  },
  {
    id: 'watch-drama', category: 'leisure', categoryLabel: '闲', icon: '📺',
    title: '追一集喜欢的剧',
    summary: '你抱着抱枕窝在沙发里，点开追了一半的剧，看到有趣的地方忍不住笑出了声。',
    minutes: [40, 50], periods: ['afternoon', 'evening', 'night'],
  },
  {
    id: 'memorize-words', category: 'leisure', categoryLabel: '闲', icon: '📝',
    title: '背二十个单词',
    summary: '你翻开单词本，小声念着、抄写着，把不熟的词圈出来多看了几遍。',
    minutes: [15, 25],
  },
  {
    id: 'old-photos', category: 'leisure', categoryLabel: '闲', icon: '🖼️',
    title: '翻一翻相册里的旧照片',
    summary: '你打开手机相册往上划，看着以前的照片，想起当时的场景，嘴角不自觉翘了起来。',
    minutes: [8, 15],
  },
  {
    id: 'plan-tomorrow', category: 'leisure', categoryLabel: '闲', icon: '🗒️',
    title: '写下明天要做的事',
    summary: '你拿出便签纸，把明天要紧的事一条条列下来，贴在书桌边，心里顿时有了底。',
    minutes: [5, 10], periods: ['evening', 'night'],
  },
];

/** 把毫秒时长格式化成“约 15 分钟 / 约 7 小时 / 约 7 小时 30 分钟”（超过一小时按 5 分钟取整） */
export function formatDuration(ms) {
  const rawMinutes = ms / 60000;
  if (rawMinutes < 60) return `约 ${Math.max(1, Math.round(rawMinutes))} 分钟`;
  const roundedMinutes = Math.max(60, Math.round(rawMinutes / 5) * 5);
  const hours = Math.floor(roundedMinutes / 60);
  const minutes = roundedMinutes % 60;
  return minutes === 0 ? `约 ${hours} 小时` : `约 ${hours} 小时 ${minutes} 分钟`;
}

function pickInt(random, min, max) {
  const r = Math.min(0.999999999, Math.max(0, Number(random()) || 0));
  return min + Math.floor(r * (max - min + 1));
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match));
}

/** 当前时段可以发生的事情 */
export function templatesForPeriod(period) {
  return TEMPLATES.filter((t) => !t.periods || t.periods.includes(period));
}

/**
 * 随机生成一件虚拟生活事件。
 * @param {{random?: () => number, date?: Date, avoidTemplateId?: string | null, uuid?: () => string}} options
 */
export function generateEvent(options = {}) {
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const date = options.date instanceof Date ? options.date : new Date();
  const uuid = typeof options.uuid === 'function' ? options.uuid : randomUUID;

  const period = periodOf(date);
  const allowed = templatesForPeriod(period);
  let pool = allowed;
  if (options.avoidTemplateId && allowed.length > 1) {
    const without = allowed.filter((t) => t.id !== options.avoidTemplateId);
    if (without.length > 0) pool = without;
  }
  const index = pickInt(random, 0, pool.length - 1);
  const tpl = pool[index];

  // 随机细节池：每个占位符按 random 选一个值
  const values = {};
  if (tpl.options) {
    for (const key of Object.keys(tpl.options)) {
      const list = tpl.options[key];
      values[key] = list[pickInt(random, 0, list.length - 1)];
    }
  }

  const minutes = pickInt(random, tpl.minutes[0], tpl.minutes[1]);
  const durationMs = minutes * 60 * 1000;

  return {
    id: uuid(),
    templateId: tpl.id,
    category: tpl.category,
    categoryLabel: tpl.categoryLabel,
    icon: tpl.icon,
    title: fill(tpl.title, values),
    summary: fill(tpl.summary, values),
    minutes,
    durationMs,
    durationLabel: formatDuration(durationMs),
    period,
  };
}
