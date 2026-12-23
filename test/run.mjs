// 離線測試：開一個假的學校網站（用 fixtures 裡從真網站存下來的資料），跑一次 scrape.mjs
// 用法：node test/run.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

import { datesOf, deadlineOf, eventGradesOf, eventKindOf, gradesOf, kindOf, noticeGradesOf, parseExamTitle } from '../lib/parse.mjs';

const fx = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

// ── 單元測試 ──
assert.deepEqual(datesOf('115.12.1-3'), ['2026-12-01', '2026-12-02', '2026-12-03']);
assert.deepEqual(datesOf('115.12.28-29'), ['2026-12-28', '2026-12-29']);
assert.deepEqual(datesOf('115.6.26、6.29-30'), ['2026-06-26', '2026-06-29', '2026-06-30']);
assert.deepEqual(datesOf('115.4.29'), ['2026-04-29']);
assert.deepEqual(datesOf('115.12.31-1.2'), ['2026-12-31', '2027-01-01', '2027-01-02']);
assert.deepEqual(datesOf(''), []);
assert.deepEqual(gradesOf('高一二三第二次期中考'), [1, 2, 3]);
assert.deepEqual(gradesOf('高三期末考'), [3]);
assert.deepEqual(gradesOf('高一高二期末考'), [1, 2]);

const t1 = parseExamTitle('【115.12.1-3高一二三第二次期中考】本校115學年度第1學期高一二三第二次期中考考試範圍暨考程表', 2026);
assert.equal(t1.name, '第二次期中考');
assert.deepEqual(t1.grades, [1, 2, 3]);
assert.deepEqual(t1.semester, { schoolYear: 115, term: 1 });
const t2 = parseExamTitle('【高一二期末考】本校114學年度第1學期高一二期末考試範圍暨考程表', 2026);
assert.equal(t2.name, '期末考');
assert.deepEqual(t2.dates, []);
assert.deepEqual(t2.grades, [1, 2]);

assert.equal(kindOf('恭賀本校英辯隊於西塞羅英語辯論賽榮獲優勝！'), 'honor');
assert.equal(kindOf('本校116年度文教行政幹事甄選簡章(報名自即日起至115/12/21)'), null);
assert.equal(kindOf('公告本校115學年度第7次教師甄選(第三次招考)正、備取名單'), null);
assert.equal(kindOf('宣導行政中立相關規定', '人事室'), null);
assert.equal(kindOf('115-1高二班際排球賽(成績公告)1205'), 'event');
assert.equal(kindOf('115學年度第2學期通學租賃車登記公告'), 'deadline');
assert.equal(kindOf('因應颱風來襲，10/22夜自習暫停乙次'), 'holiday');
assert.equal(kindOf('中大壢中K書中心 管理辦法 與 預約系統 暨 家長同意書'), 'info');
assert.equal(kindOf('轉知「外語能力測驗（FLPT）」116年度海報、宣傳單及成績參照表，請參閱附件。'), 'info');
assert.deepEqual(noticeGradesOf('【116繁星推薦】中大壢中校內推薦辦法'), [3]);
assert.deepEqual(noticeGradesOf('115-1高二班際排球賽(成績公告)1205'), [2]);
assert.deepEqual(noticeGradesOf('中大壢中K書中心 管理辦法'), []);
// 期限
const dl = [
  ['115學年度第2學期各類學雜費減免及就學費用補助申請【截止日期:115年12月31日(三)止】', '2026-12-02', '2026-12-31'],
  ['「116年度桃園之光」表揚大會實施計畫1207更新(校內申請至116/1/6)', '2026-12-07', '2027-01-06'],
  ['高一自主學習計畫家長尚未完成名單與家長線上簽核說明(統計至12/17)家長簽核到12/20為止', '2026-12-17', '2026-12-20'],
  ['欲申請教育部助學金(學雜費減免)者，請於12/31前辦理。', '2026-11-25', '2026-12-31'],
  ['115學年度高二轉班群申請請於115/12/15(二)12:30前送', '2026-12-04', '2026-12-15'],
  ['115年11月份新書推薦，至11/22(日)截止', '2026-11-16', '2026-11-22'],
  ['報名自11/1至11/30', '2026-10-25', '2026-11-30'],
  ['寒假營隊請於1/5前報名', '2026-12-20', '2027-01-05'],
  ['115-1高一二三第2次期中考成績學生確認通知,請於12/11上午10時前完成。', '2026-12-10', '2026-12-11'],
  ['【115.12.28-29高三期末考】本校115學年度第1學期高三期末考考試範圍暨考程表', '2026-12-09', null],
  ['原定10/23(五)校園流感疫苗接種活動因颱風停課，改至11/13(五)', '2026-10-22', null],
  ['115/12/12大考中心英語聽力測驗第二次考試相關試務', '2026-12-12', null],
  ['【重要公告】115年12月10日(四)職業趨勢講座。場地變更至行政大樓', '2026-12-08', null],
  ['轉知2027年1至3月 TOEIC公開測驗專屬報名資訊', '2026-12-16', null],
  ['本校將於12/5(六)舉辦校慶', '2026-11-20', null],
  ['12/1前往中央大學參訪', '2026-11-20', null],
];
for (const [title, posted, want] of dl) assert.equal(deadlineOf(title, posted), want, title);
assert.equal(kindOf('115-1高一二三第2次期中考成績優良名單'), 'grade');
assert.equal(kindOf('115學年度第2學期各類學雜費減免及就學費用補助申請【截止日期:115年12月31日(三)止】'), 'deadline');
assert.equal(kindOf('[輔導課停課通知]因應期中考及英聽測驗考場佈置，輔導課停課日期如附件'), 'holiday');
assert.equal(kindOf('2027德國紹爾兄妹文理學校參訪團甄選報名開始囉'), 'deadline');
assert.equal(eventKindOf('主管會議'), null);
assert.equal(eventKindOf('高二音樂班IGP會議'), null);
assert.equal(eventKindOf('行憲紀念日'), 'holiday');
assert.equal(eventKindOf('高三學生確認期末考成績截止'), 'deadline');
assert.equal(eventKindOf('高三期末考成績輸入截止'), null);
assert.equal(eventKindOf('高三期末考'), 'exam');
assert.equal(eventKindOf('開學日'), 'event');
assert.equal(eventKindOf('結業式'), 'event');
assert.equal(eventKindOf('校慶補假'), 'holiday');
assert.equal(eventKindOf('學測'), 'exam');
assert.equal(eventKindOf('學測考場佈置'), 'event');
assert.equal(eventKindOf('學測考場服務'), 'event');
assert.equal(eventKindOf('高三學生確認第五學期補考前成績'), 'grade');
assert.equal(eventKindOf('學期補考'), 'exam');
assert.deepEqual(eventGradesOf('學測'), [3]);
assert.deepEqual(eventGradesOf('學測考場佈置'), []);
assert.deepEqual(eventGradesOf('高一二期末考'), [1, 2]);
console.log('單元測試 OK');

// ── 整套跑一次 ──
/** 測試中可以切換：down 整個網站掛掉、empty 公告變 0 筆、clicks 點閱數加多少、flaky 第一次先失敗 */
const mode = { down: false, empty: false, clicks: 0, flaky: false };
const hits = { detail: 0 };
const newsBody = (name) => {
  if (mode.empty) return '[{}]';
  if (!mode.clicks) return fx(name);
  const arr = JSON.parse(fx(name));
  return JSON.stringify(arr.map((x, i) => (i && x.clicks !== undefined ? { ...x, clicks: String(Number(x.clicks) + mode.clicks) } : x)));
};

const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    if (mode.down || mode.flaky) {
      mode.flaky = false;
      res.statusCode = 502;
      return res.end('bad gateway');
    }
    if (url.pathname === '/ischool/widget/site_news/news_query_json.php') {
      const kw = new URLSearchParams(body).get('keyword');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(newsBody(kw === '考程' ? 'exams.json' : 'news.json'));
    }
    if (url.pathname === '/ischool/public/news_view/show.php') {
      hits.detail++;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      if (url.searchParams.get('nid') === '45872') return res.end(fx('detail-45872.html'));
      return res.end('<html><body><div id="content"><p>（測試：沒有內文）</p></div></div></body></html>');
    }
    if (url.pathname === '/calendar.ics') {
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      return res.end(fx('calendar.ics'));
    }
    res.statusCode = 404;
    res.end('not found');
  });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const out = new URL('../test/out.json', import.meta.url);
rmSync(out, { force: true });

const run = () =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [new URL('../scrape.mjs', import.meta.url).pathname], {
      env: {
        ...process.env,
        LIKEKE_SITE: `http://127.0.0.1:${port}`,
        LIKEKE_ICS: `http://127.0.0.1:${port}/calendar.ics`,
        LIKEKE_OUT: './test/out.json',
        LIKEKE_TODAY: '2026-12-17',
        LIKEKE_RETRY_MS: '10',
      },
    });
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.on('close', (code) => resolve({ code, log }));
  });

const first = await run();
console.log(first.log.trim());
assert.equal(first.code, 0);
const data = JSON.parse(readFileSync(out, 'utf8'));

// 考程
const mid = data.exams.find((e) => e.id === '45872');
assert.equal(mid.name, '第二次期中考');
assert.deepEqual(mid.dates, ['2026-12-01', '2026-12-02', '2026-12-03']);
assert.match(mid.scheduleUrl, /attached\/45872\/115\.12\.1-3%E7%AC%AC/);
assert.match(mid.rangeUrl, /docs\.google\.com\/spreadsheets/);
assert.equal(mid.attachments.length, 3);
assert.ok(mid.notes.some((n) => n.includes('修正')));
assert.ok(!data.exams.some((e) => e.id === '42901'), '課務調整不是考程');
// 公告
const byId = (id) => data.notices.find((n) => n.id === id);
assert.ok(!data.notices.some((n) => /幹事|教師甄選|評審委員|行政中立/.test(n.title)), '徵人、老師、別校的事要濾掉');
assert.equal(byId('46139').kind, 'honor', '恭賀留著，算榮譽榜');
assert.equal(byId('46134').clicks, 801);
assert.equal(byId('46067').deadline, '2026-12-31');
assert.equal(byId('46071').deadline, '2027-01-06');
assert.equal(byId('46164').deadline, '2026-12-20');
assert.deepEqual([byId('46087').kind, byId('46087').grades], ['event', [2]]);
assert.deepEqual(byId('45600').grades, [3]);
assert.ok(byId('44850'), '學校置頂的舊公告留著');
assert.ok(!byId('45100'), '超過 60 天的一般公告不要');
assert.equal(data.notices[0].date, '2026-12-17', '新的排前面');
assert.equal(data.notices.length, 15);
// 行事曆
assert.ok(!data.events.some((e) => /會議/.test(e.title)), '老師的會議要濾掉');
assert.ok(!data.events.some((e) => e.title.includes('開學')), '過去的活動要濾掉');
const final = data.events.find((e) => e.title === '高一二期末考');
assert.deepEqual([final.start, final.end, final.kind, final.grades], ['2027-01-19', '2027-01-21', 'exam', [1, 2]]);

// 第二次跑：內容一樣就不改 updatedAt
const before = data.updatedAt;
const second = await run();
assert.equal(second.code, 0);
assert.match(second.log, /沒有變化/);
assert.equal(JSON.parse(readFileSync(out, 'utf8')).updatedAt, before);

const read = () => JSON.parse(readFileSync(out, 'utf8'));
const age = (h) => writeFileSync(out, `${JSON.stringify({ ...read(), updatedAt: new Date(Date.now() - h * 3600000).toISOString() }, null, 2)}\n`);

// 考完的考程不用一直重抓內文
hits.detail = 0;
await run();
const done = data.exams.filter((e) => e.dates.length && e.dates.at(-1) < '2026-12-17' && e.scheduleUrl).length;
assert.ok(done > 0);
assert.equal(hits.detail, data.exams.length - done, '只抓還沒考完的');

// 只有點閱數變：三小時內不存，超過才存
mode.clicks = 5;
let r = await run();
assert.match(r.log, /只有點閱數變/);
assert.equal(read().updatedAt, before);
age(4);
r = await run();
assert.match(r.log, /有更新/);
assert.equal(read().notices.find((n) => n.id === '46134').clicks, 806);

// 斷一下會自己重試
mode.flaky = true;
r = await run();
assert.equal(r.code, 0);
assert.doesNotMatch(r.log, /失敗，沿用/);

// 公告突然變 0 筆：留著舊的
mode.empty = true;
r = await run();
assert.match(r.log, /0 筆/);
assert.equal(read().notices.length, 15);
assert.equal(r.code, 0, '行事曆還是好的，不算全掛');
mode.empty = false;

// 整個網站掛掉：資料不動、這次執行要變紅色
mode.down = true;
const text = readFileSync(out, 'utf8');
r = await run();
assert.equal(r.code, 1);
assert.equal(readFileSync(out, 'utf8'), text);

server.close();
console.log('整套測試 OK');
