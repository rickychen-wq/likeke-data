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

/** 跟學生無關：徵人、老師研習、別校或行政的事 */
const STAFF_NEWS =
  /幹事|職員|約用|約聘|代理教師|代課教師|教師甄選|教甄|人事|徵才|招標|採購|教師專業|研習(?!營)|行政中立|評審委員|國小辦理|國民中小學|充實行政人力|助理人員|工友|技工/;

export function isStaffNotice(title, unit = '') {
  return String(unit).trim() === '人事室' || STAFF_NEWS.test(String(title));
}

const SPORT = /班際|運動會|校慶|啦啦|比賽|競賽|錦標|盃/;

/**
 * 公告標題 → 種類；回傳 null 代表跟學生無關（不收）
 * exam 考試、grade 成績、holiday 停課放假、deadline 要報名／申請／繳交、
 * honor 榮譽榜、event 活動、info 一般
 */
export function kindOf(title, unit = '') {
  const t = String(title);
  if (isStaffNotice(t, unit)) return null;
  if (/放假|停課|補課|調課|補假|颱風|暫停/.test(t)) return 'holiday';
  if (/考程|期中考|期末考|模擬考|補考|考試範圍|學測|分科測驗|英聽|聽力測驗/.test(t) && !/成績/.test(t) && !SPORT.test(t)) return 'exam';
  if (/成績/.test(t) && !SPORT.test(t) && !/轉知|參照/.test(t)) return 'grade';
  if (/恭賀|恭喜|榮獲|佳績|優勝|獲獎|獲奬|得獎|榮譽榜/.test(t)) return 'honor';
  if (/截止|報名|申請|簽核|繳交|繳費|登記|甄選|徵件|徵選|招募|調查/.test(t)) return 'deadline';
  if (/活動|比賽|競賽|講座|營|晚會|運動會|校慶|班際|社團|發表會|說明會|展|音樂會|演講|參訪|體驗|交流/.test(t)) return 'event';
  return 'info';
}

/** 公告的年級：標題有寫「高X」就用；升大學的事算高三；沒寫就是全校 */
export function noticeGradesOf(title) {
  const g = gradesOf(title);
  if (g.length) return g;
  if (/繁星|學測|分科測驗|應屆|獨招|單獨招生|指考/.test(String(title))) return [3];
  return [];
}

const DATE_IN = /(?:(1\d{2}|20\d{2})\s*[年\/.\-]\s*)?(\d{1,2})\s*[月\/.]\s*(\d{1,2})\s*日?/g;
// 日期前面是這些字 → 是期限（「統計至」「改至」這種不算）
const BEFORE = /(?:截止|期限|(?<!統計|截|改|延|移|順延)至|到|請於|須於|需於|應於|務必於)[^，。,；;\d]{0,5}$/;
// 日期後面緊接著「前／止／截止」→ 是期限
const AFTER = /^[^，。,；;\d]{0,8}?(?:前(?!往)|止|截止)/;

/**
 * 標題裡的期限：「截止日期:115年12月31日」「申請至116/1/6」「請於12/31前」「簽核到12/20為止」
 * posted：公告日期（YYYY-MM-DD），標題沒寫年份時用來推年份
 * 回傳最晚的那個期限（YYYY-MM-DD）或 null
 */
export function deadlineOf(title, posted) {
  const t = String(title);
  const base = posted ? Date.parse(`${posted}T00:00:00Z`) : NaN;
  let best = null;
  for (const m of t.matchAll(DATE_IN)) {
    const before = t.slice(Math.max(0, m.index - 8), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (/統計|截至|改至|延至|移至|順延/.test(before)) continue;
    if (!BEFORE.test(before) && !AFTER.test(after)) continue;
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    let year;
    if (m[1]) year = ad(Number(m[1]));
    else if (!Number.isNaN(base)) {
      year = new Date(base).getUTCFullYear();
      // 年底公告寫「1/5 前」→ 明年
      if (Date.UTC(year, month - 1, day) < base - 30 * 86400000) year += 1;
    } else continue;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCMonth() !== month - 1) continue;
    const s = ymd(year, month, day);
    if (!best || s > best) best = s;
  }
  return best;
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
  // 「確認…成績」是看成績、「考場佈置／服務」是活動，都不是考試
  if (/成績/.test(t)) return 'grade';
  if (/(考場|試場).*(佈置|布置|服務)/.test(t)) return 'event';
  if (/考(?!核)|測驗|學測/.test(t)) return 'exam';
  // 開學、結業式要到校，不是放假
  if (/開學|結業|休業/.test(t)) return 'event';
  if (/放假|補假|紀念日|元旦|除夕|春節|連假|停課|國慶|和平紀念|兒童節|清明|端午|中秋|彈性|寒假|暑假|新年/.test(t)) return 'holiday';
  return 'event';
}

/** 行事曆的年級：標題有寫就用；學測、分科測驗本身算高三，考場佈置那種全校都會影響 */
export function eventGradesOf(title) {
  const g = gradesOf(title);
  if (g.length) return g;
  return /學測|學科能力測驗|分科測驗/.test(String(title)) && eventKindOf(title) === 'exam' ? [3] : [];
}
