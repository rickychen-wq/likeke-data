// 壢刻公開資料 bot：抓學校官網公告、考程公告、學校 Google 行事曆，整理成 data/school.json
// 只抓「全校公開」的東西，不碰任何人的帳號或個資。
// 用法：node scrape.mjs        （會寫入 data/school.json，內容沒變就不動檔案）
//      node scrape.mjs --dry  （只印結果，不寫檔）

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  attachmentsOf,
  contentOf,
  deadlineOf,
  eventGradesOf,
  eventKindOf,
  kindOf,
  noticeGradesOf,
  parseExamTitle,
  parseIcs,
  postedAtOf,
} from './lib/parse.mjs';

// 測試時可以用環境變數換成假的伺服器
const SITE = process.env.LIKEKE_SITE ?? 'https://www.clhs.tyc.edu.tw';
const NEWS_API = `${SITE}/ischool/widget/site_news/news_query_json.php`;
const NEWS_WIDGET = 'WID_549_2_3e2e399a2649fb6ba9918090490f4741fd4453bf';
const NEWS_PAGE = (id) => `${SITE}/ischool/public/news_view/show.php?nid=${id}`;
const ICS = process.env.LIKEKE_ICS ?? 'https://calendar.google.com/calendar/ical/document%40clhs.tyc.edu.tw/public/basic.ics';
const OUT = new URL(process.env.LIKEKE_OUT ?? './data/school.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; likeke-bot/1.0; +https://github.com/rickychen-wq/likeke-data)';

const DRY = process.argv.includes('--dry');
const RETRY_MS = Number(process.env.LIKEKE_RETRY_MS ?? 4000);
// 只有點閱數變的話，隔這麼久才存一次（不然每小時都會多一個 commit）
const CLICKS_MS = 3 * 3600000;

// 台灣時間的今天；測試時可以用 LIKEKE_TODAY 固定日期
const TODAY = process.env.LIKEKE_TODAY ?? new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** 學校網站偶爾會慢或斷一下：失敗隔幾秒再試一次 */
async function get(url, init = {}) {
  try {
    return await getOnce(url, init);
  } catch (e) {
    console.warn('再試一次：', e.message);
    await new Promise((r) => setTimeout(r, RETRY_MS));
    return getOnce(url, init);
  }
}

async function getOnce(url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { 'User-Agent': UA, ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return await r.text();
  } finally {
    clearTimeout(timer);
  }
}

async function news(keyword = '', rows = 40) {
  const body = new URLSearchParams({
    field: 'time',
    order: 'DESC',
    pageNum: '0',
    maxRows: String(rows),
    keyword,
    uid: NEWS_WIDGET,
    tf: '1',
    auth_type: 'user',
    use_cache: '0',
    news_open_mode: '0',
  });
  const text = await get(NEWS_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
    body: body.toString(),
  });
  const arr = JSON.parse(text);
  return arr.slice(1).map((x) => ({
    id: String(x.newsId),
    date: String(x.time).replace(/\//g, '-'),
    title: String(x.title ?? '').trim(),
    unit: String(x.name ?? x.unit_name ?? ''),
    category: String(x.attr_name ?? ''),
    pinned: Number(x.top) === 1,
    clicks: Number(x.clicks) || 0,
  }));
}

// ───────── 考程 ─────────
async function exams(prev) {
  const list = (await news('考程', 12)).filter((n) => /考程/.test(n.title) && /期中考|期末考/.test(n.title));
  const out = [];
  for (const n of list.slice(0, 6)) {
    const postedYear = Number(n.date.slice(0, 4));
    const info = parseExamTitle(n.title, postedYear);
    // 已經考完、標題也沒改的，內文不會再變，用上次抓的就好
    const old = prev?.find((x) => x.id === n.id && x.title === n.title);
    if (old?.scheduleUrl && info.dates.length && info.dates[info.dates.length - 1] < TODAY) {
      out.push(old);
      continue;
    }
    let html = '';
    try {
      html = await get(NEWS_PAGE(n.id));
    } catch (e) {
      console.warn('考程內文抓不到', n.id, e.message);
    }
    const files = attachmentsOf(html, n.id);
    const { text, links } = contentOf(html);
    const schedule = files.find((f) => /日程|考程/.test(f.name) && /\.pdf$/i.test(f.name)) ?? files.find((f) => /\.pdf$/i.test(f.name));
    const range = links.find((l) => /範圍/.test(l.text) || /docs\.google\.com\/spreadsheets/.test(l.url));
    out.push({
      id: n.id,
      title: n.title,
      name: info.name,
      grades: info.grades,
      dates: info.dates,
      semester: info.semester,
      postedAt: postedAtOf(html) ?? n.date,
      url: NEWS_PAGE(n.id),
      scheduleUrl: schedule?.url ?? null,
      rangeUrl: range?.url ?? null,
      attachments: files.map(({ name, url }) => ({ name, url })),
      // 公告裡「※…修正…※」這種重要更正
      notes: text.filter((s) => /※|修正|更正|更新/.test(s)).slice(0, 6),
    });
  }
  return out;
}

// ───────── 公告 ─────────
// 最近 60 天的公告（學校置頂的放寬到 200 天），去掉跟學生無關的；點閱數留著給 App 判斷熱門
async function notices() {
  const list = await news('', 200);
  const since = addDays(TODAY, -60);
  const sincePinned = addDays(TODAY, -200);
  return list
    .filter((n) => n.date >= since || (n.pinned && n.date >= sincePinned))
    .map((n) => ({
      ...n,
      kind: kindOf(n.title, n.unit),
      grades: noticeGradesOf(n.title),
      deadline: deadlineOf(n.title, n.date),
      url: NEWS_PAGE(n.id),
    }))
    .filter((n) => n.kind !== null)
    .sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id))
    .map(({ id, date, title, unit, category, pinned, clicks, kind, grades, deadline, url }) => ({
      id,
      date,
      title,
      unit,
      category,
      pinned,
      clicks,
      kind,
      grades,
      deadline,
      url,
    }));
}

// ───────── 行事曆 ─────────
// 往後 120 天；往前也留 10 天，App 的課表要知道「這週已經過去的那天是不是放假」
async function events() {
  const ics = await get(ICS);
  const since = addDays(TODAY, -10);
  const until = addDays(TODAY, 120);
  return parseIcs(ics)
    .filter((e) => e.end >= since && e.start <= until)
    .map((e) => ({ ...e, kind: eventKindOf(e.title), grades: eventGradesOf(e.title) }))
    .filter((e) => e.kind !== null)
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
    .map(({ start, end, title, kind, grades }) => ({ start, end, title, kind, grades }));
}

// ───────── 主程式 ─────────
async function main() {
  let prev = null;
  try {
    prev = JSON.parse(await readFile(OUT, 'utf8'));
  } catch {
    prev = null;
  }

  const status = {};
  const take = async (name, fn) => {
    try {
      const v = await fn(prev?.[name]);
      // 本來有、突然變 0 筆：多半是學校網站改版，先留著舊的
      if (v.length === 0 && prev?.[name]?.length) throw new Error('抓到 0 筆，可能是學校網站改版');
      status[name] = 'ok';
      return v;
    } catch (e) {
      status[name] = `失敗：${e.message}`;
      console.warn(name, '失敗，沿用上次的資料：', e.message);
      return prev?.[name] ?? [];
    }
  };

  const data = {
    version: 1,
    school: '國立中央大學附屬中壢高級中學',
    exams: await take('exams', exams),
    notices: await take('notices', notices),
    events: await take('events', events),
    status,
  };

  // 全部失敗就讓排程變紅色（GitHub 會寄信），資料維持上次的
  if (Object.values(status).every((s) => s !== 'ok')) {
    console.error('三個來源都抓不到', JSON.stringify(status));
    process.exitCode = 1;
    return;
  }

  // 內容沒變就不寫檔；只有點閱數變的話，三小時存一次就好
  const body = (d, clicks) =>
    JSON.stringify({ ...d, updatedAt: undefined, status: undefined, notices: clicks ? d.notices : d.notices.map((n) => ({ ...n, clicks: 0 })) });
  const same = !!prev && body(prev, true) === body(data, true);
  const recent = !!prev && Date.now() - Date.parse(prev.updatedAt) < CLICKS_MS;
  const onlyClicks = !!prev && !same && body(prev, false) === body(data, false);
  const skip = same || (onlyClicks && recent);
  const result = { updatedAt: skip ? prev.updatedAt : new Date().toISOString(), ...data };

  console.log(
    `考程 ${result.exams.length} 筆、公告 ${result.notices.length} 筆、行事曆 ${result.events.length} 筆`,
    same ? '（沒有變化）' : skip ? '（只有點閱數變，晚點再存）' : '（有更新）',
    JSON.stringify(status),
  );
  if (DRY) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (skip) return;
  await mkdir(dirname(OUT.pathname), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(result, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
