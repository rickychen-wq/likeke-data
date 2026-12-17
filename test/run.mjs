// 離線測試：開一個假的學校網站（用 fixtures 裡從真網站存下來的資料），跑一次 scrape.mjs
// 用法：node test/run.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';

import { datesOf, eventKindOf, gradesOf, kindOf, parseExamTitle } from '../lib/parse.mjs';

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

assert.equal(kindOf('恭賀本校英辯隊於西塞羅英語辯論賽榮獲優勝！'), null);
assert.equal(kindOf('本校116年度文教行政幹事甄選簡章(報名自即日起至115/12/21)'), null);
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
console.log('單元測試 OK');

// ── 整套跑一次 ──
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/ischool/widget/site_news/news_query_json.php') {
      const kw = new URLSearchParams(body).get('keyword');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(kw === '考程' ? fx('exams.json') : fx('news.json'));
    }
    if (url.pathname === '/ischool/public/news_view/show.php') {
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
assert.ok(!data.notices.some((n) => /恭賀|幹事/.test(n.title)), '恭賀、徵人要濾掉');
assert.ok(data.notices.some((n) => n.kind === 'deadline'));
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

server.close();
console.log('整套測試 OK');
