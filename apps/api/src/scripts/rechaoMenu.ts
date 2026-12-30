// Uber Eats 外送價快照。分類、標籤、客製項目和加價是測試設定。
// 金喝呷熱炒 長春店 https://www.ubereats.com/tw/store/金喝呷熱炒-長春店/nxin7syQURm8PoJ2A4xg_Q
// 豪香熱炒 興隆店 https://www.ubereats.com/tw/store/豪香熱炒-興隆店/sS_Ftn8PXiKCxVtJ7l2upw
type Choice = [name: string, extra?: number];
function single(...options: Choice[]) {
  return {
    selectionType: 'single_choice' as const,
    minSelect: 1,
    maxSelect: 1,
    options,
  };
}
function multiple(maxSelect: number, ...options: Choice[]) {
  return {
    selectionType: 'multiple_choice' as const,
    minSelect: 0,
    maxSelect,
    options,
  };
}
export const modifiers = {
  料理方式: single(['一般（葷）'], ['全素（不含五辛）'], ['五辛素（蒜炒）']),
  辣度: single(['標準辣度'], ['不辣'], ['小辣'], ['中辣'], ['大辣']),
  鹹度: single(['正常鹹度'], ['少鹽'], ['偏鹹']),
  油量: single(['正常油量'], ['少油']),
  忌口: multiple(3, ['不加蔥'], ['不加蒜'], ['不加薑']),
  炒飯份量: single(['正常飯量'], ['飯少'], ['加飯', 20]),
  麵體: single(['油麵'], ['烏龍麵', 20]),
  主食加料: multiple(
    2,
    ['加蛋', 20],
    ['加青菜', 30],
    ['加蝦仁', 60],
    ['加肉絲', 45],
  ),
  素食加料: multiple(
    2,
    ['加青菜', 30],
    ['加豆腐', 30],
    ['加杏鮑菇', 40],
    ['加香菇', 40],
  ),
  湯品份量: single(['小鍋（2–3 人）'], ['大鍋（4–6 人）', 150]),
  湯品加料: multiple(2, ['加豆腐', 30], ['加蛤蜊', 80], ['加菇類', 50]),
};
export const tags = {
  招牌: '#C2410C',
  下酒菜: '#A16207',
  適合分享: '#047857',
  個人餐: '#0369A1',
};
export const diets = {
  vegan: {
    name: { 'zh-TW': '全素', en: 'Vegan' },
    description: '全素配方，使用植物油及純植物調味料，不含五辛、蛋、奶。',
  },
  vegetarian: {
    name: { 'zh-TW': '蛋奶素', en: 'Vegetarian' },
    description: '蛋奶素配方，含蛋，使用植物油，不含五辛。',
  },
};
type Section = {
  name: string;
  description?: string;
  choices: (keyof typeof modifiers)[];
  labels: (keyof typeof tags)[];
  items: [
    name: string,
    price: number,
    featured?: boolean,
    diet?: keyof typeof diets,
  ][];
};
export const menu: Section[] = [
  {
    name: '經典熱炒',
    choices: ['辣度', '鹹度', '油量', '忌口'],
    labels: ['下酒菜'],
    items: [
      ['蔥爆牛肉', 250, true],
      ['客家小炒', 230, true],
      ['五更腸旺', 260],
      ['蒜苗臘肉', 320],
      ['蒜苗鹹豬肉', 320],
      ['沙茶羊肉', 250],
      ['四季牛肉', 270],
    ],
  },
  {
    name: '海味快炒',
    choices: ['辣度', '鹹度', '油量', '忌口'],
    labels: ['適合分享'],
    items: [
      ['炒海瓜子', 260, true],
      ['三杯中卷', 410, true],
      ['薑爆小卷', 380],
      ['芹菜中卷', 280],
      ['油條鮮蚵', 270],
      ['蔭鼓鮮蚵', 270],
    ],
  },
  {
    name: '酥炸椒鹽',
    choices: ['鹹度'],
    labels: ['下酒菜'],
    items: [
      ['椒鹽杏鮑菇', 240],
      ['椒鹽軟殼蟹', 370, true],
      ['椒鹽排骨', 300],
      ['鹹酥雞', 260],
    ],
  },
  {
    name: '冷盤與炸物',
    choices: [],
    labels: ['適合分享'],
    items: [
      ['香蔥油雞', 350],
      ['月亮蝦餅', 330, true],
      ['紅糟肉', 320],
      ['金沙絲瓜', 240],
    ],
  },
  {
    name: '時蔬與蛋料理',
    choices: ['鹹度', '油量'],
    labels: [],
    items: [
      ['香煸四季豆', 239],
      ['辣椒蛋', 230],
      ['蚵仔烘蛋', 270, true],
      // 以下取自豪香興隆店
      ['鹹蛋苦瓜', 260],
      ['肉絲炒水蓮', 180],
      ['蛤蜊炒絲瓜', 270],
      ['蝦仁煎蛋', 230],
    ],
  },
  {
    name: '熱湯鍋物',
    choices: ['湯品份量', '湯品加料', '鹹度'],
    labels: ['適合分享'],
    items: [
      // 金喝呷長春店
      ['鮮蚵豆腐湯', 260],
      ['蒜頭蛤蠣田雞湯', 450, true],
      ['酸菜肉片湯', 260],
    ],
  },
  // 以下主食取自豪香興隆店
  {
    name: '炒飯',
    choices: ['炒飯份量', '辣度', '鹹度', '油量', '主食加料', '忌口'],
    labels: ['個人餐'],
    items: [
      ['蝦仁炒飯', 185, true],
      ['肉絲炒飯', 180],
      ['牛肉炒飯', 180],
    ],
  },
  {
    name: '炒麵',
    choices: ['麵體', '辣度', '鹹度', '油量', '主食加料', '忌口'],
    labels: ['個人餐'],
    items: [
      ['蝦仁炒麵', 185],
      ['什錦炒麵', 185],
      ['牛肉炒麵', 180],
      ['肉絲炒麵', 180],
    ],
  },
  {
    name: '熱炒飯盒',
    choices: ['鹹度', '主食加料'],
    labels: ['個人餐'],
    items: [
      ['蔥爆牛肉飯', 190],
      ['糖醋里肌飯', 190],
      ['宮保雞丁飯', 190],
      ['醬爆肉絲飯', 190],
      ['排骨飯', 175],
    ],
  },
  {
    name: '燴飯與河粉',
    choices: ['鹹度', '油量', '忌口'],
    labels: ['個人餐'],
    items: [
      ['蠔油牛肉飯', 175],
      ['滑蛋蝦仁飯', 175],
      ['什錦燴飯', 175],
      ['干炒牛河', 240],
    ],
  },
  // 以下為自訂測試配方及定價，非來源餐廳的飲食聲明。
  {
    name: '現炒青菜',
    description:
      '一般用豬油。全素和五辛素均用植物油及純植物調味料，全素不加五辛，五辛素加蒜。與葷食共用廚房。',
    choices: ['料理方式', '鹹度', '油量', '素食加料'],
    labels: ['適合分享'],
    items: [
      ['炒高麗菜', 120],
      ['炒水蓮', 150],
      ['炒時蔬', 130],
    ],
  },
  {
    name: '蔬食小炒',
    choices: ['鹹度', '油量', '素食加料'],
    labels: ['適合分享'],
    items: [
      ['全素清炒高麗菜', 120, false, 'vegan'],
      ['全素清炒水蓮', 150, false, 'vegan'],
      ['塔香杏鮑菇', 180, false, 'vegan'],
      ['三杯豆腐', 180, true, 'vegan'],
      ['菜脯蛋', 150, false, 'vegetarian'],
      ['金沙杏鮑菇', 200, false, 'vegetarian'],
    ],
  },
  {
    name: '蔬食炒飯',
    choices: ['炒飯份量', '鹹度', '油量', '素食加料'],
    labels: ['個人餐'],
    items: [
      ['素什錦炒飯', 130, false, 'vegan'],
      ['蔬菜蛋炒飯', 140, false, 'vegetarian'],
    ],
  },
];
