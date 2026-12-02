# Microsoft Edge Add-ons 上架資料

> 2026-12-02 已送審 v0.3.3（Partner Center 帳號 a0902028305@gmail.com，個人帳號）。Store ID `0RDCKG0RKFX4`，Product ID `5fbf3562-d27f-42dd-9f42-dc3ee6ccb8dc`，CRX ID `piiginapaebdogbmflphibgibelldong`。

Edge Add-ons 免費上架（不需要註冊費），只收 Manifest V3。

## 0. 送審前

1. 先把網站部署到 Render，確認 <https://maskvault.onrender.com/privacy> 打得開（隱私權政策網址審核會點進去看）。
2. 打包：

   ```powershell
   node scripts/package-store.mjs
   ```

   會產生：
   - `release/maskvault-store.zip`：要上傳的套件（`host_permissions` 只有 `https://maskvault.onrender.com/*`，沒有 localhost）
   - `release/store-assets/logo-300.png`：商店圖示

3. 截圖（建議 1280×800 或 640×400，最多 10 張）：
   - ChatGPT 輸入框旁的 **Mask (3)** 按鈕
   - 按下 Mask 後輸入框變成 `[NAME_1]` 等代號
   - AI 回覆裡代號被還原（虛線底線）
   - 擴充功能的 popup

   截圖裡只能用假資料（例如 王小明、A123456789 這類範例），不要出現真實個資。

## 1. 註冊（你自己操作）

1. 到 Partner Center 的 Microsoft Edge 計畫註冊：<https://partner.microsoft.com/dashboard/microsoftedge/>
2. 用個人的 Microsoft 帳號，帳號類型選 **Individual**（個人帳號不需要公司驗證）。
3. 登入、驗證碼、條款同意都在你那邊完成。

## 2. 填寫欄位

### Packages
上傳 `release/maskvault-store.zip`。

### Availability
- Visibility：**Public**
- Markets：全部市場

### Properties
- Category：**Productivity**
- Privacy policy requirements：**Yes**（擴充功能會處理個人資料）
- Privacy policy URL：`https://maskvault.onrender.com/privacy`
- Website URL：`https://maskvault.onrender.com`
- Support contact：`https://github.com/17291856/maskvault/issues`
- Mature content：No

### Store listings

建議兩個語系：English 和 Chinese (Traditional)。

**Display name**：MaskVault

**Short description (EN)**
> Mask personal data in ChatGPT, Claude and Gemini before you send. Replies are restored on your screen; the map stays in a TEE vault.

（manifest 的 description 上限 132 字元，這句就是 manifest 裡的那句。）

**Short description (繁中)**
> 在 ChatGPT、Claude、Gemini 送出前遮罩個資，AI 回覆在你的畫面上自動還原，對照表封存在 TEE 保險庫。

**Description (EN)**
```
People paste leases, medical notes, CVs and customer emails into AI chat every day, and with them names, ID numbers, phone numbers and home addresses. MaskVault swaps those details for tokens like [NAME_1] in your browser before you send, so the AI only ever sees placeholders.

How it works
• A Mask button sits by the chat box on chatgpt.com, claude.ai and gemini.google.com. It shows how many personal details it found, for example "Mask (3)". Click it or press Alt+M.
• Detection runs locally: Taiwanese national ID and resident certificate numbers (checksum-validated), mobile and landline numbers, addresses, emails, payment cards (Luhn-checked), dates of birth, passport, NHI card and bank account numbers, labelled names, and your own custom terms.
• When the AI replies, tokens are turned back into the real values on your screen only. The AI never receives them.
• The token map is sealed in your private Terminal 3 (T3N) vault inside a trusted execution environment, so old chats still restore after a browser restart. Sign in with email (optional) to restore on another device.
• Right-click any text and choose "always mask" to add it as a custom term.

Privacy
• Your original message is never sent to MaskVault. Only the token map is sent, through the MaskVault server, to your T3N vault.
• No ads, no analytics, no tracking, no request logging.
• Delete everything from the popup at any time.
• Open source: https://github.com/17291856/maskvault

Detection is pattern-based. Review the masked text before you send it.
```

**Description (繁中)**
```
大家每天都會把租約、病歷、履歷和客戶 email 貼進 AI 對話，裡面的姓名、身分證字號、電話和住址也跟著送出去了。MaskVault 會在你送出前，直接在瀏覽器裡把這些個資換成 [NAME_1] 這類代號，AI 只會看到代號。

使用方式
• 在 chatgpt.com、claude.ai、gemini.google.com 的輸入框旁會出現 Mask 按鈕，並顯示找到幾處個資，例如「Mask (3)」。點一下或按 Alt+M。
• 偵測在本機完成：身分證字號與居留證號（含檢查碼驗證）、手機與市話、地址、Email、信用卡號（Luhn 驗證）、生日、護照、健保卡、銀行帳號、標示的姓名，以及你自訂的字詞。
• AI 回覆時，代號只會在你的畫面上還原成真實資料，AI 不會收到。
• 對照表封存在你在 Terminal 3（T3N）上、位於可信執行環境（TEE）裡的私人保險庫，瀏覽器重開後舊對話一樣能還原。用 Email 登入（選填）就能在其他裝置還原。
• 選取任何文字按右鍵，可以設成「一律遮罩」。

隱私
• 你訊息的原文不會傳給 MaskVault，只有代號對照表會經過 MaskVault 伺服器存進你的 T3N 保險庫。
• 沒有廣告、分析、追蹤，也不記錄請求內容。
• 隨時可以從 popup 刪除所有資料。
• 開放原始碼：https://github.com/17291856/maskvault

偵測依規則比對，送出前請再檢查一次遮罩後的文字。
```

**Search terms**（最多 7 個）：privacy, PII, ChatGPT, data masking, personal data, AI privacy, redact

**Store logo**：`release/store-assets/logo-300.png`

## 3. 權限說明（審核問到時照這裡填）

| 權限 | 用途 |
|---|---|
| `storage` | 存使用者的設定、自訂遮罩字詞和登入權杖；對照表的工作副本只放在 `storage.session`（記憶體），關閉瀏覽器就清除。 |
| `contextMenus` | 在支援的 AI 網站上，右鍵選單加一個「always mask」項目，把選取的文字加入自訂遮罩字詞。 |
| `host_permissions: https://maskvault.onrender.com/*` | 連到 MaskVault 自己的伺服器，把代號對照表封存到使用者的 T3N 保險庫，以及還原代號。不連其他網站。 |
| Content scripts：chatgpt.com、claude.ai、gemini.google.com | 在這三個 AI 對話網站的輸入框旁加上 Mask 按鈕，在本機偵測並遮罩個資，並在畫面上還原 AI 回覆裡的代號。 |
| `commands`（Alt+M） | 用鍵盤快捷鍵觸發遮罩。 |

沒有遠端程式碼：所有 JavaScript 都包在套件裡，`mask.js` 透過 `chrome.runtime.getURL` 從套件內載入。

## 4. Notes for certification（給審核員，英文）

```
MaskVault masks personal data in the chat box of chatgpt.com, claude.ai and gemini.google.com before the user sends a message, and restores tokens in AI replies on screen.

No account or test credentials are needed. To test:
1. Open https://chatgpt.com (or claude.ai / gemini.google.com) and paste into the chat box (sample data, Taiwanese format):
   姓名：王小明，身分證 A123456789，手機 0912-345-678，Email test@example.com
2. The MaskVault button next to the chat box shows "Mask (4)".
3. Click it: a panel lists the 4 items; click "Mask 4". (Alt+M masks everything without the panel.)
4. The text becomes 姓名：[NAME_1]，身分證 [ID_1]，手機 [PHONE_1]，Email [EMAIL_1]. Send it.
5. Tokens in the AI reply are shown with the real values on screen (dotted underline).
6. Open the extension popup to see settings. "Delete my vault data" removes all stored mappings.

The first Mask creates a guest identity on the MaskVault server (https://maskvault.onrender.com). The server runs on a free plan and may take up to 60 seconds to wake up on the first request.

The extension only talks to https://maskvault.onrender.com. All code is bundled; no remote code is loaded. Source: https://github.com/17291856/maskvault
Privacy policy: https://maskvault.onrender.com/privacy
```

## 5. 送出後

- 審核通常要幾個工作天，最長大約 7 個工作天。進度在 Partner Center 的 Overview 看。
- 上架後把 Edge 商店連結加到 `public/install.html`，讓 Edge 使用者直接一鍵安裝，不必用開發人員模式。
- 之後更新：改 `extension/manifest.json` 的 `version`，重跑 `node scripts/package-store.mjs`，在 Partner Center 上傳新套件。
