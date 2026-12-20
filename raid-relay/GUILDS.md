# 同一台 Render 的公會登入

沿用目前的 Node Web Service、原網址和 A 的 Turso 資料庫。請先確認兩邊突襲都已結束，才調整正式環境或合併到 main。Render 重啟會中斷監聽，兩個公會共用同一份運算與流量額度。

## Render Environment

| 用途 | A 原公會 | B 新公會 |
|---|---|---|
| 公會登入密碼 | GUILD_A_PASSWORD | GUILD_B_PASSWORD |
| GameHive 應用程式 | WATCHER_APP_TOKEN | B_WATCHER_APP_TOKEN |
| 公會成員 | WATCHER_PLAYER_TOKEN | B_WATCHER_PLAYER_TOKEN |
| Turso 網址 | TURSO_DATABASE_URL | B_TURSO_DATABASE_URL |
| Turso 金鑰 | TURSO_AUTH_TOKEN | B_TURSO_AUTH_TOKEN |

- 請選用兩組不同的隨機長密碼，至少 12 字元。舊版網頁曾公開遊戲 Token，請撤銷舊值並換發，僅存於 Render。
- A 保留原本資料庫。B 使用另一個全新的 Turso 資料庫，兩組 Player Token 必須確實屬於各自公會。程式只檢查主機名稱及 Player Token 不重複，無法確認玩家所屬公會。請在發放密碼前分別核對名單。
- 尚未設定 B 時可完全省略 GUILD_B_PASSWORD，只啟用 A。若已設定 B 密碼但缺少 B_WATCHER_APP_TOKEN，服務只啟用 A，B 無法登入。補上 B_WATCHER_APP_TOKEN 前須填妥其餘 B 設定。
- B 的選用設定一律使用 B_ 前綴。若使用 GitHub 備份，兩邊請各用不同的私人儲存庫。健康檢查使用 /。
- 同步更新 GitHub Pages 與 Render，網頁須包含 guild-auth.js。請勿將任何密碼或金鑰提交到 GitHub。

## 驗收

1. 用兩個獨立瀏覽器設定檔登入，確認各自的名單、戰況與歷史紀錄。直接開啟未驗證的 /current-boss-status 應回應 401。登入後可在網頁透過已驗證的 fetch 查詢 /watcher-debug，確認 connected 和 lastSubscribe.subscribed。
2. 從突襲頁上方「切換公會」登入另一公會，之後直接點「切換至」即可。在「管理登入」可登出單一公會或此裝置所有公會。切換不會登出原公會。相同瀏覽器的分頁共用登入狀態。共用裝置請用獨立瀏覽器設定檔，快取分區不會抹除裝置上的舊資料。
3. 登入自輸入密碼起算 90 天，切換不會延長到期日。舊版登入升級時會失效一次。各 Turso 資料庫的 web_sessions 表只存登入憑證摘要、設定指紋及到期日。Render 重啟後仍可登入，但背景推播需重新開啟。更換公會密碼或 Turso 存取金鑰後，該公會的舊登入會失效。使用單一 Render instance。外部讀取工具也須先 POST /auth/login，JSON 只帶 password，再用 Authorization Bearer 登入憑證讀取資料。
4. 共用密碼無法辨認個別成員。密碼外流請在 Render 更換並重啟，讓舊登入失效。

在 raid-relay 目錄執行 npm ci 和 node --test *.test.js 可測試權限。
