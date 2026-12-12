# Bridges Terminal 雲端開通與部署指南（5 分鐘版）

這份指南教你如何用免費的 **Supabase（雲端資料庫＋帳號登入）** 和 **Vercel（網頁上架）**，讓你的電腦與手機都能同步使用 Bridges Terminal。完全不用自己寫設定或管主機，照著下面步驟點選即可。

---

## 第一步：建立免費 Supabase 組織與雲端資料庫

1. 打開 [Supabase 官網](https://supabase.com/)，點右上角 **Start your project**，使用你的 **GitHub 帳號**（或頁面提供的登入方式）免費登入，不需綁定信用卡。
2. 第一次登入會先看到 **Create a new organization**（建立組織資料夾）畫面（這頁還不會設定資料庫密碼）：
   - **Name**：填 `bridges-terminal`（或任意名稱）。
   - **Plan**：確認為 `Free - $0/month`。
   - **下方問題（Optional）**：依實際情況選擇即可，點右下角 **Create organization**。
3. 接著會進入 **Create a new project**（建立資料庫專案）畫面：
   - **Name**：填 `bridges-terminal`。
   - **Database Password**：點自動產生或填一組密碼（記下來備用，這組密碼是在這個畫面出現的）。
   - **Region**：選離台灣最近的 **Northeast Asia (Tokyo)** 或 **Southeast Asia (Singapore)**。
   - 點 **Create new project**，等約 1～2 分鐘建立完成。

---

## 第二步：一鍵建立資料表

1. 進入你的 Supabase 專案後，看左側選單，點 **SQL Editor**（圖示像 `>_`）。
2. 點 **New query**。
3. 打開本專案裡的 [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql)，把**整份檔案內容全部複製**，貼進 SQL Editor 裡。
4. 點右下角的 **Run**（或按 `Ctrl + Enter`）。下方出現 `Success. No rows returned` 就代表所有資料表與安全鎖設定完成了！

---

## 第三步：調整登入設定（讓 Email＋密碼能直接登入）

1. 左側選單點 **Authentication**（人像圖示）→ **Sign In / Providers**。
2. 確認 **Email** 已開啟。
3. （建議）如果你只打算給自己用、不想註冊時還要去信箱收驗證信：在 **Email** 展開設定中，暫時關閉 **Confirm email**，點 **Save**。（若想保持收驗證信也可以保留開啟。）

---

## 第四步：取得你的雲端網址與金鑰

1. **Project URL**：
   - 在左側選單 **Project Settings（齒輪圖示）→ Data API**（或點頁面上方的 **Connect** 按鈕）。
   - 複製 **Project URL**，只需保留前半段 `https://xxxxxxxxxxxx.supabase.co`（不要尾巴的 `/rest/v1/`；程式端也會自動幫你去除多餘尾巴）。
2. **Publishable key（公開金鑰）**：
   - Supabase 新版介面把金鑰拆到獨立分頁了，請點左側選單 **Project Settings（齒輪圖示）→ API Keys**（在 **Publishable and secret API keys** 分頁裡），或直接點頁面上方的 **Connect** 按鈕。
   - 複製 **`Publishable key`**（開頭為 `sb_publishable_...`；若看到舊版 `anon public` 也同樣相容）。

> [!NOTE]
> `Publishable key`（以及舊版 `anon public`）是給前端瀏覽器用的公開連線金鑰（因為我們在第二步已經開啟了嚴格的 Row Level Security 資料鎖，必須登入你的帳號才看得到你的資料，所以很安全）。**千萬不要複製或公開 `Secret key`（或舊版 `service_role`）。**

---

## 第五步：上架到 Vercel（讓電腦與手機都能用固定網址開）

1. 打開 [Vercel 官網](https://vercel.com/)，用同一個 **GitHub** 帳號免費登入。
2. 把本專案資料夾推進你的 GitHub 倉庫後，在 Vercel 點 **Add New... → Project**，選擇你的倉庫。
3. 展開 **Environment Variables**，新增以下兩個環境變數（貼上第四步複製的內容）：
   - `VITE_SUPABASE_URL` ＝ 你的 Project URL（`https://xxxxxxxxxxxx.supabase.co`）
   - `VITE_SUPABASE_PUBLISHABLE_KEY` ＝ 你的 `Publishable key`（`sb_publishable_...`；系統也同時相容舊版名稱 `VITE_SUPABASE_ANON_KEY`）
4. 點 **Deploy**，等 1 分鐘就會拿到專屬的 `https://xxxxx.vercel.app` 網址！
5. **加到手機主畫面**：用手機瀏覽器打開該網址 → 登入你的 Email／密碼 → 選「加入主畫面」，就能像原生 App 一樣隨時承接與交付訂單了。

---

## 想先在電腦本機試連雲端？

在專案根目錄建立一個 `.env.local` 檔案（可參考 `.env.example`）：

```env
VITE_SUPABASE_URL=貼上你的Project_URL
VITE_SUPABASE_PUBLISHABLE_KEY=貼上你的Publishable_key
```

存檔後重新啟動開發伺服器即可從「本機預覽模式」無痛切換為「Supabase 雲端同步模式」。
