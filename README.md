# likeke-data

壢刻（壢中學生 App）的公開資料 bot。

**只抓全校公開的資料，不需要任何帳號密碼，也不碰任何人的個資。**

| 來源 | 抓什麼 | 輸出 |
|---|---|---|
| 校網公告（`news_query_json.php`） | 最近 60 天的公告（學校置頂的放寬到 200 天）：點閱數、種類、年級、標題裡的期限。徵人、老師研習、別校的事會濾掉 | `notices` |
| 校網公告，關鍵字「考程」 | 最近 6 次段考：日期、年級、考程表 PDF、考試範圍連結、更正事項 | `exams` |
| 學校 Google 行事曆（公開 ICS） | 前 10 天到之後 120 天：考試、放假、截止日、活動（濾掉老師的會議） | `events` |

結果寫在 `data/school.json`，內容沒變就不改檔案。App 從這裡讀：

```
https://raw.githubusercontent.com/rickychen-wq/likeke-data/main/data/school.json
```

## 自動執行

GitHub Actions 白天每小時跑一次（`.github/workflows/scrape.yml`），也可以在 Actions 頁面手動按「Run workflow」。不用開電腦、不用錢。

- GitHub 的排程**不保證準時**，忙的時候會晚幾個小時才跑，所以實際間隔會比一小時長。
- 內容有變才會多一個 commit；只有點閱數變的話，三小時存一次。
- 某個來源抓不到、或突然變成 0 筆（學校網站改版），會沿用上次的資料；三個都抓不到時這次執行會變紅色，GitHub 會寄信。

## 自己電腦跑

需要 Node.js 20 以上，點兩下 `run-local.bat`，或：

```
node scrape.mjs --dry   只印結果，不寫檔
node scrape.mjs         寫入 data/school.json
node test/run.mjs       離線測試（用 test/fixtures 裡從校網存下來的資料）
```

## 還沒做

- 考程表 PDF 裡「哪天第幾節考什麼、哪個班群」的表格：表格有很多合併儲存格，先只提供 PDF 連結，之後再處理。
