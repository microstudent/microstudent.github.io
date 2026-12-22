import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

export const SITE = {
  title: 'Leaves',
  description: '在 AI 时代重新思考软件、工作与生活。记录 AI 观察、开发者工具与个人项目，兼存 2015–2018 年的早期笔记。',
  github: 'https://github.com/microstudent',
  since: 2015,
};

export const PROJECTS = [
  {
    name: '岁序',
    latin: 'SuiXu',
    year: 2026,
    platform: 'macOS',
    stack: 'SwiftUI · AppKit',
    summary: '菜单栏日历。公历、农历、节气和节假日放在同一个弹窗里，点一下菜单栏就能看到。',
    url: 'https://github.com/microstudent/SuiXu',
  },
  {
    name: 'sill',
    latin: 'sill',
    year: 2026,
    platform: 'macOS',
    stack: 'Swift · AppKit · SwiftUI',
    summary: '窗口切换工具。鼠标靠边展开侧栏，键盘直接搜索窗口标题，支持拼音匹配。',
    url: 'https://github.com/microstudent/sill',
  },
  {
    name: 'ShareMe',
    latin: 'ShareMe',
    year: 2017,
    platform: 'Android',
    stack: 'Java · Wi‑Fi Direct · RTSP',
    summary: '面对面音乐共享。用 Wi‑Fi Direct 组网，一台手机做 RTSP 服务端，其余设备同步播放进度和歌单。',
    url: 'https://github.com/microstudent/ShareMe',
  },
] as const;

export const PLAYGROUNDS = [
  {
    name: '跳一跳',
    year: 2026,
    platform: 'Web · Game',
    stack: 'Three.js · Web Audio API',
    summary: '用 Three.js 打造的竖屏 3D 跳一跳小游戏。按住屏幕蓄力、松开起跳，精准落中心触发连击与粒子音效。',
    tip: '提示：按住鼠标左键、触屏或空格键蓄力，松开跳跃，连续跳中中心点可获得翻倍连击分。',
    url: '/playground/jump-jump/',
    repo: '',
  },
  {
    name: '冰封星期五 Friday Night',
    year: 2026,
    platform: 'Web · Game',
    stack: 'HTML5 · Offline Bundle',
    summary: '休闲小游戏《冰封星期五 Friday Night》。纯静态离线包，浏览器打开即玩。',
    tip: '提示：点开即可直接游玩，无需安装或登录。',
    url: '/playground/frozen-friday/',
    repo: '',
  },
  {
    name: '都市摩天楼',
    year: 2026,
    platform: 'Web · Game',
    stack: 'HTML5 · Offline Bundle',
    summary: '致敬经典诺基亚《都市摩天楼》的休闲盖楼小游戏。纯静态离线包，浏览器打开即玩。',
    tip: '提示：点开即可直接游玩，支持鼠标点击或手机触屏投放楼层，看看你能盖多高。',
    url: '/playground/city-tower/',
    repo: '',
  },
  {
    name: 'ShareMe Web',
    year: 2026,
    platform: 'Web · Cloudflare Workers',
    stack: 'Web Audio API · Durable Objects · NTP Sync',
    summary: 'ShareMe 的 Web 重构版。支持任意两台手机/电脑打开页面输入相同 4 位口令跨公网实时同步播放，内置演示曲目、NTP 时钟校准与真正的独立左右声道音量控制。',
    tip: '测试方法：用两台手机或两个浏览器标签页打开「打开演示」，输入相同的 4 位数字口令即可跨设备实时同步播放（由 Cloudflare Workers + Durable Objects 驱动）。',
    url: '/playground/shareme/',
    repo: 'https://github.com/microstudent/ShareMe',
  },
] as const;

export function isLegacy(p: Post) {
  return p.id.startsWith('legacy/');
}

export function parts(p: Post) {
  const [d, t] = p.data.date.split(' ');
  const [y, m, day] = d.split('-');
  return { y, m, d: day, t, year: Number(y) };
}

/** 与旧 Hexo 站一致的永久链接：/:year/:month/:day/:title/ */
export function postUrl(p: Post) {
  const { y, m, d } = parts(p);
  return `/${y}/${m}/${d}/${p.data.slug}/`;
}

export function isoDate(p: Post) {
  return p.data.date.replace(' ', 'T') + '+08:00';
}

export async function getPosts() {
  const all = await getCollection('posts');
  return all.sort((a, b) => (a.data.date < b.data.date ? 1 : -1));
}

export async function getActivePosts() {
  const all = await getPosts();
  return all.filter((p) => !isLegacy(p));
}

export async function getLegacyPosts() {
  const all = await getPosts();
  return all.filter((p) => isLegacy(p));
}

/** 取 <!-- more --> 之前（或第一段）的纯文本作为摘要 */
export function excerpt(p: Post, max = 96) {
  if (p.data.description) return p.data.description;
  const body = p.body ?? '';
  const head = body.split('<!-- more -->')[0];
  const text = head
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^(?: {4}|\t).*$/gm, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/^#+\s.*$/gm, '')
    .replace(/^\s*[-*>]+\s?/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/^-{3,}$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max).replace(/[，。、；：,.;:\s]+$/, '') + '…' : text;
}

export function readingMinutes(p: Post) {
  const body = (p.body ?? '').replace(/```[\s\S]*?```/g, '');
  const cjk = (body.match(/[一-鿿]/g) ?? []).length;
  const words = (body.replace(/[一-鿿]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  return Math.max(1, Math.round(cjk / 400 + words / 220));
}

export function tagSlug(t: string) {
  return encodeURIComponent(t);
}
