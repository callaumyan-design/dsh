// 新闻来源。增删来源只改这个文件。
//
// channel 是版块：tech 科技（不写就是这个）、world 世界（国际政治、经济、市场、冲突、能源气候、社会大事）。
//
// section 决定条目进哪一栏：
//   news      科技 / 数码新闻，由 AI 挑出当天的大事、合并重复报道、写中文摘要
//   products  Product Hunt 每日新品
//   github    GitHub Trending 每日榜（总榜和几个语言分榜，怎么挑见 lib/github-list.js）
//
// category 是这家媒体最常写的门类：没有 AI、关键词也判断不出来时，归到这一类（见 lib/classify.js）。
//
// pagedUrl 是能翻页的订阅源（WordPress 的 ?paged=2、3…），补抓历史新闻时用（见 lib/sources/history.js）。
//
// 单个来源抓取失败不影响其他来源，失败情况会记在当天这一期的 sourceStatus 里。
// 改了地址先用 scripts/probe-sources.js 检查（我们的开发环境连不上这些网站时，推送后看“检查新闻来源”工作流的日志）。
// 36氪不带 www 的 /feed 会返回防爬网页；虎嗅的 www.huxiu.com/rss 在海外连不上，用 rss.huxiu.com。
export const SOURCES = [
  // 中文
  { id: 'ithome', name: 'IT之家', url: 'https://www.ithome.com/rss/', lang: 'zh', section: 'news', category: '数码' },
  { id: '36kr', name: '36氪', url: 'https://www.36kr.com/feed', lang: 'zh', section: 'news', category: '商业与政策' },
  { id: 'sspai', name: '少数派', url: 'https://sspai.com/feed', lang: 'zh', section: 'news', category: '数码' },
  { id: 'ifanr', name: '爱范儿', url: 'https://www.ifanr.com/feed', lang: 'zh', section: 'news', category: '数码', pagedUrl: 'https://www.ifanr.com/feed?paged={n}' },
  { id: 'geekpark', name: '极客公园', url: 'https://www.geekpark.net/rss', lang: 'zh', section: 'news' },
  { id: 'tmtpost', name: '钛媒体', url: 'https://www.tmtpost.com/rss.xml', lang: 'zh', section: 'news', category: '商业与政策' },
  { id: 'huxiu', name: '虎嗅', url: 'https://rss.huxiu.com/', lang: 'zh', section: 'news', category: '商业与政策' },
  // 英文
  { id: 'theverge', name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', lang: 'en', section: 'news' },
  { id: 'techcrunch', name: 'TechCrunch', url: 'https://techcrunch.com/feed/', lang: 'en', section: 'news', category: '商业与政策', pagedUrl: 'https://techcrunch.com/feed/?paged={n}' },
  { id: 'arstechnica', name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', lang: 'en', section: 'news', pagedUrl: 'https://arstechnica.com/feed/?paged={n}' },
  { id: 'engadget', name: 'Engadget', url: 'https://www.engadget.com/rss.xml', lang: 'en', section: 'news', category: '数码' },
  { id: '9to5mac', name: '9to5Mac', url: 'https://9to5mac.com/feed/', lang: 'en', section: 'news', category: '数码', pagedUrl: 'https://9to5mac.com/feed/?paged={n}' },
  { id: 'gsmarena', name: 'GSMArena', url: 'https://www.gsmarena.com/rss-news-reviews.php3', lang: 'en', section: 'news', category: '数码' },
  { id: 'mittr', name: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/', lang: 'en', section: 'news', category: '科学与前沿', pagedUrl: 'https://www.technologyreview.com/feed/?paged={n}' },
  // 新品与开源
  { id: 'producthunt', name: 'Product Hunt', url: 'https://www.producthunt.com/feed', lang: 'en', section: 'products' },
  // GitHub：总榜之外再读这几个语言的分榜（2026-11 到 12 月上榜的仓库大多是这几种语言），候选从十几个变成一两百个
  {
    id: 'github',
    name: 'GitHub Trending',
    url: 'https://github.com/trending?since=daily',
    languages: ['python', 'typescript', 'javascript', 'go', 'rust', 'c++', 'java', 'swift'],
    lang: 'en',
    section: 'github',
    kind: 'github-trending',
  },

  // ===== 世界版块 =====
  // 2026-12 在 GitHub 的服务器上实测可用、每天都有更新的订阅源。立场不同的中英文媒体都有，方便 AI 交叉核对、标明各方说法。
  // 没用上的：联合早报（订阅源已下线）、华尔街日报中文（要登录）、卫报（拒绝 Azure 服务器访问，返回 403）、
  // WSJ / 经济学人 / FT中文网 / 人民网（订阅源长期不更新）、日经亚洲（条目没有日期，没法按天筛选）。
  // 英文
  { id: 'bbc-world', name: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'bbc-business', name: 'BBC 商业', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', lang: 'en', section: 'news', channel: 'world', category: '经济' },
  { id: 'aljazeera', name: '半岛电视台', url: 'https://www.aljazeera.com/xml/rss/all.xml', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'npr-world', name: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'dw-world', name: 'DW', url: 'https://rss.dw.com/rdf/rss-en-world', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'france24', name: 'France 24', url: 'https://www.france24.com/en/rss', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'cnbc-world', name: 'CNBC', url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html', lang: 'en', section: 'news', channel: 'world', category: '市场' },
  { id: 'cnbc-economy', name: 'CNBC 经济', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html', lang: 'en', section: 'news', channel: 'world', category: '经济' },
  { id: 'nyt-world', name: '纽约时报', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'nyt-business', name: '纽约时报商业', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml', lang: 'en', section: 'news', channel: 'world', category: '经济' },
  { id: 'ft-world', name: '金融时报', url: 'https://www.ft.com/world?format=rss', lang: 'en', section: 'news', channel: 'world', category: '国际' },
  { id: 'scmp-china', name: '南华早报', url: 'https://www.scmp.com/rss/4/feed', lang: 'en', section: 'news', channel: 'world', category: '中国' },
  // 中文
  { id: 'chinanews', name: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/scroll-news.xml', lang: 'zh', section: 'news', channel: 'world', category: '中国' },
  { id: 'rfi-zh', name: '法广中文', url: 'https://www.rfi.fr/cn/rss', lang: 'zh', section: 'news', channel: 'world', category: '国际' },
  { id: 'dw-zh', name: '德国之声中文', url: 'https://rss.dw.com/rdf/rss-chi-all', lang: 'zh', section: 'news', channel: 'world', category: '国际' },
  { id: 'bbc-zh', name: 'BBC 中文', url: 'https://feeds.bbci.co.uk/zhongwen/simp/rss.xml', lang: 'zh', section: 'news', channel: 'world', category: '国际' },
  { id: 'nyt-zh', name: '纽约时报中文网', url: 'https://cn.nytimes.com/rss/', lang: 'zh', section: 'news', channel: 'world', category: '国际' },
];

/** 版块 */
export const CHANNELS = ['tech', 'world'];
export const channelOf = (source) => source.channel ?? 'tech';
export const sourcesFor = (channel) => SOURCES.filter((s) => channelOf(s) === channel);

/** 新闻的门类。AI 或关键词规则给每条新闻归到其中一类，都判断不出来时归到 OTHER。 */
export const CATEGORIES = ['数码', 'AI', '互联网', '芯片与硬件', '开发者', '科学与前沿', '商业与政策'];
export const WORLD_CATEGORIES = ['国际', '中国', '经济', '市场', '冲突与安全', '能源与气候', '社会'];
export const CATEGORIES_BY_CHANNEL = { tech: CATEGORIES, world: WORLD_CATEGORIES };
export const OTHER = '其他';
