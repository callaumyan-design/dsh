// 不靠 AI 的分类：按关键词给新闻打分，分数最高的门类胜出。
// 标题里的词算 2 分，简介里的算 1 分；来源的默认门类（config.js 里的 category）加 1 分，
// 一个词都没命中时直接用来源的默认门类，再没有就归到“其他”。
// 有 AI 时以 AI 的判断为准，AI 没给出有效门类时才用这里的结果。
import { CATEGORIES_BY_CHANNEL, OTHER } from './sources/config.js';

// 英文词按整词匹配，中文词按包含匹配。只放“出现了就基本能确定门类”的词，宁缺毋滥：
// 像 fine、shares、study、Arm 这种在普通句子里也常见的词不要加。
const TECH_KEYWORDS = {
  AI: [
    'AI', '人工智能', '大模型', '大语言模型', '生成式', '智能体', '机器学习', '深度学习', '神经网络', '推理模型', '多模态',
    'OpenAI', 'ChatGPT', 'GPT', 'Anthropic', 'Claude', 'Gemini', 'DeepSeek', '通义', '千问', '文心', '豆包', 'Kimi', 'Copilot',
    'LLM', 'LLMs', 'chatbot', 'chatbots', 'machine learning', 'deep learning', 'neural', 'generative', 'agentic', 'Sora', 'Midjourney', 'Hugging Face',
  ],
  数码: [
    'iPhone', 'iPad', 'MacBook', 'iMac', 'Mac mini', 'Apple Watch', 'AirPods', 'Vision Pro', 'iOS', 'iPadOS', 'macOS', 'watchOS',
    '手机', '平板', '笔记本', '耳机', '手表', '手环', '相机', '镜头', '折叠屏', '屏幕', '充电', '续航', '评测', '上手', '真机', '新机', '发布会', '开售', '首销',
    '小米', '华为', '荣耀', 'OPPO', 'vivo', '一加', '三星', '魅族', '真我', 'Redmi', 'iQOO', '鸿蒙', 'HarmonyOS',
    'Galaxy', 'Pixel', 'Xperia', 'OnePlus', 'Android', 'smartphone', 'smartphones', 'phone', 'phones', 'laptop', 'laptops', 'tablet', 'tablets',
    'headphones', 'earbuds', 'smartwatch', 'wearable', 'camera', 'foldable', 'PlayStation', 'PS5', 'Xbox', 'Nintendo', 'Switch 2', 'Steam Deck', '游戏机', '电视', 'TV',
  ],
  芯片与硬件: [
    '芯片', '处理器', '显卡', '半导体', '晶圆', '制程', '光刻', '台积电', '中芯国际', '英特尔', '英伟达', '高通', '骁龙', '联发科', '天玑', '麒麟', '内存', '闪存', '固态硬盘', '服务器', '数据中心', '算力',
    'chip', 'chips', 'chipmaker', 'semiconductor', 'semiconductors', 'processor', 'CPU', 'GPU', 'GPUs', 'TSMC', 'Intel', 'AMD', 'Nvidia', 'Qualcomm', 'Snapdragon',
    'MediaTek', 'RISC-V', 'DRAM', 'NAND', 'SSD', 'foundry', 'wafer', 'data center', 'datacenter', 'Ryzen', 'Xeon', 'M5', 'M6',
  ],
  开发者: [
    '开源', '编程', '开发者', '程序员', '代码', '框架', '编译器', '数据库', '云原生', '操作系统内核',
    'GitHub', 'GitLab', 'open source', 'open-source', 'developer', 'developers', 'programming', 'API', 'SDK', 'Linux', 'kernel', 'Rust', 'Python', 'JavaScript',
    'TypeScript', 'Kotlin', 'Swift', 'WebAssembly', 'Docker', 'Kubernetes', 'VS Code', 'Xcode', 'compiler', 'database', 'Postgres', 'npm', 'framework',
  ],
  科学与前沿: [
    '科学家', '研究人员', '研究团队', '论文', '太空', '航天', '火箭', '卫星', '空间站', '月球', '火星', '量子', '物理', '基因', '生物', '医学', '气候', '核聚变', '电池', '新材料', '机器人', '脑机',
    'NASA', 'SpaceX', 'Starship', 'rocket', 'satellite', 'satellites', 'space station', 'Moon', 'Mars', 'quantum', 'physics', 'scientists', 'researchers',
    'gene', 'genetic', 'climate', 'fusion', 'battery', 'batteries', 'robot', 'robots', 'robotics', 'humanoid', 'telescope', 'asteroid',
  ],
  商业与政策: [
    '融资', '收购', '并购', '上市', '财报', '营收', '净利润', '裁员', '估值', '投资', '反垄断', '监管', '罚款', '诉讼', '起诉', '法院', '政策', '关税', '制裁', '出口管制', '工信部', '欧盟', '市值', '股价', 'CEO',
    'acquire', 'acquires', 'acquisition', 'merger', 'IPO', 'funding', 'raises', 'valuation', 'earnings', 'revenue', 'profit', 'layoffs', 'layoff', 'lawsuit', 'sues', 'sued',
    'antitrust', 'regulator', 'regulators', 'regulation', 'FTC', 'DOJ', 'SEC', 'tariff', 'tariffs', 'sanctions', 'export controls', 'fined', 'EU', 'court', 'judge', 'stock', 'investors',
  ],
  互联网: [
    '微信', '抖音', '淘宝', '京东', '拼多多', '美团', '阿里巴巴', '腾讯', '字节跳动', '百度', '网易', '快手', '小红书', '微博', 'B站', '哔哩哔哩', '支付宝', '电商', '社交', '短视频', '直播', '流媒体', '浏览器', '网站', '应用商店', '隐私', '数据泄露', '黑客', '网络安全', '漏洞', '诈骗',
    'Meta', 'Facebook', 'Instagram', 'WhatsApp', 'Threads', 'TikTok', 'YouTube', 'Netflix', 'Spotify', 'Reddit', 'Bluesky', 'Twitter', 'Chrome', 'Firefox', 'browser', 'App Store',
    'social media', 'streaming', 'privacy', 'hack', 'hacked', 'hackers', 'breach', 'ransomware', 'malware', 'phishing', 'vulnerability', 'security', 'website', 'search engine',
  ],
};

// 世界版块。地名、组织名按整词或包含匹配；“strike”这类歧义词不放（罢工还是空袭分不清）。
const WORLD_KEYWORDS = {
  国际: [
    '外交', '峰会', '联合国', '安理会', '北约', '欧盟', '七国集团', '二十国集团', '访问', '会谈', '会晤', '大使', '总统', '首相', '总理', '大选', '选举', '议会', '国会', '白宫', '克里姆林宫', '外长', '联合声明', '建交', '断交',
    'diplomacy', 'diplomatic', 'summit', 'United Nations', 'UN', 'Security Council', 'NATO', 'EU', 'G7', 'G20', 'president', 'prime minister', 'election', 'elections', 'parliament', 'Congress', 'White House', 'Kremlin', 'foreign minister', 'ambassador', 'treaty',
  ],
  中国: [
    '中国', '北京', '国务院', '中共', '中央', '习近平', '李强', '全国人大', '政协', '发改委', '商务部', '外交部', '国台办', '港澳', '香港', '澳门', '台湾', '两岸', '内地', '国内',
    'China', 'Chinese', 'Beijing', 'Xi Jinping', 'Hong Kong', 'Taiwan', 'Taipei', 'CCP',
  ],
  经济: [
    '经济', 'GDP', '通胀', '通货膨胀', 'CPI', 'PPI', '就业', '失业率', '利率', '加息', '降息', '央行', '美联储', '欧洲央行', '财政', '预算', '赤字', '债务', '关税', '贸易', '出口', '进口', '制造业', 'PMI', '消费', '零售', '房地产', '楼市', '衰退', '增长',
    'economy', 'economic', 'inflation', 'jobs', 'unemployment', 'interest rate', 'interest rates', 'rate cut', 'rate hike', 'Federal Reserve', 'Fed', 'central bank', 'ECB', 'budget', 'deficit', 'debt', 'tariff', 'tariffs', 'trade', 'exports', 'imports', 'manufacturing', 'recession', 'growth', 'retail sales', 'housing',
  ],
  市场: [
    '股市', '股价', '美股', 'A股', '港股', '道指', '标普', '纳斯达克', '恒指', '日经', '汇率', '人民币', '美元', '日元', '欧元', '黄金', '金价', '原油', '油价', '债券', '国债', '收益率', '比特币', '加密货币', '大涨', '大跌', '暴跌', '市值', '上市', 'IPO',
    'stocks', 'stock market', 'shares', 'markets', 'Dow', 'S&P 500', 'Nasdaq', 'Nikkei', 'yields', 'bond', 'bonds', 'Treasury', 'Treasuries', 'dollar', 'yen', 'euro', 'yuan', 'gold', 'oil prices', 'crude', 'Brent', 'bitcoin', 'crypto', 'rally', 'selloff', 'sell-off', 'plunge', 'investors',
  ],
  冲突与安全: [
    '战争', '冲突', '袭击', '空袭', '导弹', '无人机', '军队', '军事', '军方', '停火', '和谈', '恐怖', '爆炸', '枪击', '人质', '难民', '制裁', '乌克兰', '俄罗斯', '加沙', '以色列', '哈马斯', '伊朗', '也门', '胡塞', '朝鲜', '核武',
    'war', 'conflict', 'attack', 'attacks', 'airstrike', 'airstrikes', 'missile', 'missiles', 'drone', 'drones', 'military', 'troops', 'ceasefire', 'peace talks', 'terror', 'terrorist', 'explosion', 'shooting', 'hostage', 'hostages', 'refugees', 'sanctions',
    'Ukraine', 'Ukrainian', 'Russia', 'Russian', 'Gaza', 'Israel', 'Israeli', 'Hamas', 'Iran', 'Iranian', 'Houthi', 'Houthis', 'North Korea', 'nuclear weapons',
  ],
  能源与气候: [
    '能源', '石油', '天然气', '电力', '电价', '核电', '光伏', '风电', '新能源', '碳排放', '碳中和', '气候', '气候变化', '极端天气', '高温', '热浪', '洪水', '干旱', '台风', '飓风', '野火', '山火', '欧佩克',
    'energy', 'oil', 'natural gas', 'LNG', 'OPEC', 'electricity', 'power grid', 'nuclear power', 'solar', 'wind power', 'renewable', 'renewables', 'emissions', 'carbon', 'climate', 'climate change', 'heatwave', 'flood', 'floods', 'drought', 'hurricane', 'typhoon', 'wildfire', 'wildfires',
  ],
  社会: [
    '地震', '灾害', '事故', '遇难', '死亡', '伤亡', '疫情', '病毒', '疾病', '医疗', '卫生', '教育', '移民', '签证', '人口', '生育', '养老', '抗议', '示威', '罢工', '犯罪', '判决',
    'earthquake', 'disaster', 'accident', 'killed', 'dead', 'deaths', 'outbreak', 'virus', 'disease', 'health', 'hospital', 'education', 'immigration', 'migrants', 'visa', 'visas', 'population', 'protest', 'protests', 'protesters', 'crime', 'verdict', 'sentenced',
  ],
};

const KEYWORDS_BY_CHANNEL = { tech: TECH_KEYWORDS, world: WORLD_KEYWORDS };

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isAscii = (s) => /^[\x20-\x7e]+$/.test(s);

// 每个门类编译成两个正则：英文整词（区分大小写的缩写如 AI、EU 单独处理）、中文包含
function compile(keywords) {
  return Object.fromEntries(
    Object.entries(keywords).map(([cat, words]) => {
      const ascii = words.filter(isAscii);
      // 全大写的短缩写（AI、EU、TV、SEC…）必须大小写完全一致，否则 "said"/"sec" 之类会误中
      const strict = ascii.filter((w) => w.length <= 4 && w === w.toUpperCase());
      const loose = ascii.filter((w) => !strict.includes(w));
      const cjk = words.filter((w) => !isAscii(w));
      return [
        cat,
        [
          strict.length && new RegExp(`(?<![A-Za-z0-9])(?:${strict.map(escape).join('|')})(?![A-Za-z0-9])`, 'g'),
          loose.length && new RegExp(`(?<![A-Za-z0-9])(?:${loose.map(escape).join('|')})(?![A-Za-z0-9])`, 'gi'),
          cjk.length && new RegExp(cjk.map(escape).join('|'), 'g'),
        ].filter(Boolean),
      ];
    }),
  );
}
const MATCHERS = Object.fromEntries(Object.entries(KEYWORDS_BY_CHANNEL).map(([ch, kw]) => [ch, compile(kw)]));

function hits(text, regexes) {
  let n = 0;
  for (const re of regexes) n += (String(text ?? '').match(re) ?? []).length;
  return n;
}

/**
 * 给一条新闻归类。
 * @param {{title: string, summary?: string|null, sourceCategory?: string|null}} item
 * @param {'tech'|'world'} [channel]
 * @returns {string} 这个版块的门类之一，或 OTHER
 */
export function classify({ title, summary, sourceCategory }, channel = 'tech') {
  const categories = CATEGORIES_BY_CHANNEL[channel];
  const matchers = MATCHERS[channel];
  let best = null;
  let bestScore = 0;
  for (const cat of categories) {
    const m = matchers[cat];
    let score = hits(title, m) * 2 + Math.min(hits(summary, m), 3);
    if (score > 0 && cat === sourceCategory) score += 1;
    if (score > bestScore) {
      best = cat;
      bestScore = score;
    }
  }
  if (best) return best;
  return categories.includes(sourceCategory) ? sourceCategory : OTHER;
}
