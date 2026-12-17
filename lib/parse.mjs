// 純解析：不碰網路，方便測試

/** 民國年 → 西元年 */
const ad = (y) => (y < 1000 ? y + 1911 : y);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

const CN = { 一: 1, 二: 2, 三: 3 };

/** 「高一二三」「高三」「高一高二」「高一、二」→ [1,2,3] */
export function gradesOf(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/高([一二三、與及和\s高]+)/g)) {
    for (const ch of m[1]) if (CN[ch]) out.add(CN[ch]);
  }
  return [...out].sort();
}

/**
 * 標題裡的日期：「115.12.1-3」「115.12.28-29」「115.6.26、6.29-30」「115.4.29」「12.31-1.2」
 * fallbackYear：標題沒寫年份時用（西元）
 */
export function datesOf(part, fallbackYear) {
  if (!part) return [];
  let year = fallbackYear ?? null;
  let month = null;
  const out = [];
  for (const piece of part.split(/[、,，]/)) {
    const [a, b] = piece.split(/[-~～至]/).map((s) => s.trim()).filter((s, i) => i === 0 || s);
    if (!a) continue;
    const head = a.split('.').map(Number);
    let d1;
    if (head.length >= 3) [year, month, d1] = [ad(head[0]), head[1], head[2]];
    else if (head.length === 2) [month, d1] = head;
    else d1 = head[0];
    if (!year || !month || !d1) continue;
    let y2 = year;
    let m2 = month;
    let d2 = d1;
    if (b) {
      const tail = b.split('.').map(Number);
      if (tail.length === 2) [m2, d2] = tail;
      else d2 = tail[0];
      if (m2 < month) y2 = year + 1; // 跨年
    }
    const start = new Date(Date.UTC(year, month - 1, d1));
    const end = new Date(Date.UTC(y2, m2 - 1, d2));
    for (let t = start; t <= end && out.length < 15; t = new Date(t.getTime() + 86400000)) {
      out.push(ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()));
    }
    year = y2;
    month = m2;
  }
  return out;
}

/** 「115學年度第1學期」→ { schoolYear: 115, term: 1 } */
export function semesterOf(title) {
  const m = String(title).match(/(\d{3})\s*學年度?\s*第\s*([12一二])\s*學期/);
  if (!m) return null;
  return { schoolYear: Number(m[1]), term: m[2] === '2' || m[2] === '二' ? 2 : 1 };
}

/** 考程公告標題 → 考試資訊 */
export function parseExamTitle(title, postedYear) {
  const t = String(title);
  const bracket = t.match(/【([^】]*)】/);
  const inner = bracket ? bracket[1] : t;
  const datePart = inner.match(/^\s*([\d.、,，\-~～]+)/)?.[1] ?? '';
  const rest = inner.slice(datePart.length);
  const grades = gradesOf(rest).length ? gradesOf(rest) : gradesOf(t);
  const name =
    rest.match(/第[一二三四1-4]次期中考/)?.[0] ??
    t.match(/第[一二三四1-4]次期中考/)?.[0] ??
    (/(期末考)/.test(inner) || /期末考/.test(t) ? '期末考' : /期中考/.test(t) ? '期中考' : '考試');
  return {
    name,
    grades: grades.length ? grades : [1, 2, 3],
    dates: datesOf(datePart, postedYear),
    semester: semesterOf(t),
  };
}

/** ischool 附件：g_attached_file_json_data → [{name, url, size}] */
export function attachmentsOf(html, newsId, root = 'https://www.clhs.tyc.edu.tw/ischool/') {
  const m = String(html).match(/g_attached_file_json_data\s*=\s*"((?:[^"\\]|\\.)*)"/);
  if (!m) return [];
  let arr;
  try {
    arr = JSON.parse(JSON.parse(`"${m[1]}"`));
  } catch {
    return [];
  }
  return arr
    .filter((x) => Array.isArray(x) && x.length >= 3)
    .map((x) => {
      const name = unescape(String(x[2]));
      return {
        name,
        size: Number(x[1]) || 0,
        url: `${root}news/attached/${newsId}/${encodeURIComponent(name).replace(/%20/g, '+')}`,
      };
    });
}

const decodeEntities = (s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** 公告內文：純文字段落＋連結 */
export function contentOf(html) {
  const m = String(html).match(/<div id="content"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/);
  const body = m ? m[1] : '';
  const links = [...body.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((x) => ({
    url: decodeEntities(x[1]),
    text: decodeEntities(x[2].replace(/<[^>]+>/g, '')).trim(),
  }));
  const text = decodeEntities(
    body
      .replace(/<\/p>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/[ \t]+/g, ' '),
  )
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return { text, links };
}

/** 發佈時間 */
export function postedAtOf(html) {
  return String(html).match(/id="info_time">([^<]+)</)?.[1]?.trim() ?? null;
}

// ───────── 公告分類 ─────────
const NOISE = /恭賀|恭喜|榮獲|榮譽榜|幹事|職員|約用|代理教師|代課教師|人事|徵才|招標|採購|教師專業|研習(?!營)|轉知.*(公開測驗|講座)/;

/** 公告標題 → 種類；回傳 null 代表跟學生沒什麼關係 */
export function kindOf(title) {
  const t = String(title);
  if (/放假|停課|補課|調課|補假|颱風/.test(t)) return 'holiday';
  if (/考程|期中考|期末考|模擬考|補考/.test(t) && !/成績/.test(t)) return 'exam';
  if (/成績/.test(t)) return 'grade';
  if (/截止|報名|申請|簽核|繳交|繳費/.test(t)) return NOISE.test(t) ? null : 'deadline';
  if (NOISE.test(t)) return null;
  return 'info';
}

// ───────── 行事曆（ICS）─────────

function unfold(ics) {
  return String(ics).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}

const icsText = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

function icsDate(v) {
  const m = String(v).match(/(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const minusDay = (d) => {
  const t = new Date(`${d}T00:00:00Z`).getTime() - 86400000;
  return new Date(t).toISOString().slice(0, 10);
};

/** 解析 ICS → [{ start, end, title }]（end 包含當天） */
export function parseIcs(ics) {
  const out = [];
  for (const block of unfold(ics).split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const field = (name) => {
      const m = body.match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'm'));
      return m ? m[1].trim() : null;
    };
    const title = field('SUMMARY');
    const s = field('DTSTART');
    if (!title || !s) continue;
    const start = icsDate(s);
    const e = field('DTEND');
    const allDay = /^\d{8}$/.test(s);
    let end = e ? icsDate(e) : start;
    if (allDay && e && end > start) end = minusDay(end); // 全天活動的 DTEND 是隔天
    if (!start) continue;
    out.push({ start, end: end || start, title: icsText(title), rrule: field('RRULE') });
  }
  return out;
}

const STAFF = /會議|研究會|IGP|IEP|主管|行政|抽查|諮詢|輸入|書展|教師|導師會|家長日籌備|期初會|期末會|校務|評鑑|研習/;

/** 行事曆活動 → 種類；null 代表學生不需要 */
export function eventKindOf(title) {
  const t = String(title);
  if (STAFF.test(t)) return null;
  if (/截止/.test(t)) return 'deadline';
  if (/考(?!核)|測驗/.test(t)) return 'exam';
  if (/放假|補假|紀念日|元旦|除夕|春節|連假|停課|國慶|和平紀念|兒童節|清明|端午|中秋|彈性|休業式|開學|寒假|暑假|新年/.test(t)) return 'holiday';
  return 'event';
}
