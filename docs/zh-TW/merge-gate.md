# 合併關卡

[English](../en/merge-gate.md) · [所有文件](../../README.zh-TW.md#文件)

在使用 pstack 的 session 中，代理不能合併自己沒驗證過的成果。Plugin 會擋下 `gh pr merge`，直到沒寫這段程式的 `pstack:verifier` 實際執行改動，並附上證據、記錄為通過。

- 驗證結果只對當時的程式碼有效，內容變了就要重新驗證。只做 rebase、內容不變時保留結果，但 GitHub 上的檢查要重新通過。
- GitHub 上的檢查失敗時也不能合併。如果 GitHub 有設定必過的檢查，就只看那些。同一個 commit 的檢查，代理最多重跑一次。
- 通過必須附上證據檔案：介面要錄影或截圖，命令列要終端機紀錄，其他要測試輸出。只有 lint 通過不算。
- 介面改動會由驗證代理錄影，也可以再用 Bombadil 測試。[運作方式](#使用者介面)。
- 證據存在 `~/.local/share/opencode2-pstack/`，不會上傳。`/pstack:evidence 12` 顯示 PR 12 的狀態和證據位置，不呼叫模型。
- `/pstack:skip-gate 12 <原因>` 讓 PR 12 以目前的內容通過，只有你能執行。`/pstack:skip-gate push <原因>` 則放行一次推送到預設分支。
- 改到登入、付款、密鑰或關卡本身的 PR，還需要你核准：`/pstack:approve 12` 會列出相關檔案和驗證結果，再請你確認。在聊天中說「都合併」不算核准。內容變了就要重新核准。
- 一個 bug 只有一個 PR。同一個 issue 的第二個 `fix:` PR 會被擋下，並附上第一個 PR 的連結。功能可以拆成多個 PR。
- `/pstack:review` 列出等你核准的、可以合併的、卡住的 PR 和原因，以及上次查看之後合併、擋下或放行的紀錄。
- 你自己在 GitHub 或終端機做的合併，以及沒有使用 pstack 的 session，都不受影響。

設定寫在 `~/.config/opencode/opencode2-pstack.jsonc`（所有專案），或專案裡的 `.opencode/opencode2-pstack.jsonc`（單一專案），以專案的值為準。專案設定讀取的是目標分支上的版本，所以 PR 不能替自己關掉關卡。

```jsonc
{
  "gate": {
    "merge": "block", // "warn" 只提醒你，"off" 完全不檢查
    "sensitivePaths": ["admin/", "*.pem"], // 加在內建清單之後
    "onePrPerBug": "block", // 或 "warn"、"off"
    "ciReruns": 1, // 每個 commit 的次數
    "uiDriver": "playwright", // 或 "browse"，使用 OpenCode Browse 擴充功能
    "uiRecording": true, // false 表示不要求錄影
    "bombadil": false, // true 表示再用 Bombadil 測試介面
    "noNewLintViolations": false // true 表示 lint 違規變多時不算通過
  }
}
```

內建的敏感路徑，是包含 `auth`、`login`、`session`、`permission`、`payment`、`billing`、`checkout` 或 `secrets` 的路徑，以及 `.env*`、`.github/workflows/` 和 `.opencode/`。在你自己的設定檔中寫 `"!session"`，可以移除一個內建項目；專案的設定檔不行。驗證代理也可以把其他改動標為敏感，任何代理都不能取消這個標記。

## 使用者介面

**錄影預設開啟，但不是必要條件。** 改到使用者介面時，驗證代理會在瀏覽器中實際操作並錄影，你看影片就能知道效果，不必讀程式碼。它會優先使用專案原有的 Playwright 或 Cypress，沒有的話就把 Playwright 裝在 repo 之外。無法錄影時，有截圖就可以，電腦上沒有瀏覽器時附上測試紀錄也行，`/pstack:evidence` 和 `/pstack:review` 會顯示沒有錄影的原因。Plugin 會依改動的檔案判斷，例如 `.html`、`.css`、`.vue`、`.tsx`，所以驗證代理不能說這不是介面改動來跳過錄影。把 `gate.uiRecording` 設為 `false`，就不再要求錄影。[noodle 模式](./noodle-mode.md)比較嚴格：它在你離開時工作，所以不論這個設定為何，介面改動都必須錄影。

**[Bombadil](https://github.com/antithesishq/bombadil) 預設關閉。** 它會隨機點擊和輸入，找出沒人想到的問題，例如以特殊順序點擊後出現的錯誤。把 `gate.bombadil` 設為 `true` 即可使用。驗證代理做完自己的檢查後，會再執行 Bombadil 兩分鐘，並告訴你發現了什麼。它只回報：找到問題不會讓驗證失敗，也不會擋下合併。開啟前請注意：

- 它會隨機送出表單、刪除資料。驗證代理會被要求只在本機的 app 上執行，所以請確認你的本機環境沒有連到真實資料。
- 專案有自己的 Bombadil 和規則時，就使用專案的。沒有的話，會把 Bombadil 下載到 repo 之外的資料夾，並使用內建規則，例如「不能有未處理的錯誤」。電腦上必須有 Chrome 或 Chromium。
- 沒找到問題，不代表沒有 bug。

錄影和測試紀錄可能包含畫面內容。它們和其他證據一樣，只留在你的電腦上。

## lint 違規不能變多

預設關閉。把 `gate.noNewLintViolations` 設為 `true` 後，驗證代理會用專案自己的 linter，比較改動前後的程式碼。有以下情況就不算通過：

- 錯誤加警告的總數比改動前多。
- 改動中有註解關閉了某條規則，卻沒有寫原因。

原有的違規不會擋下任何東西，所以違規很多的專案也能開啟。刪除或放寬規則的改動，需要你用 `/pstack:approve` 核准。專案沒有 linter 時不做檢查，`/pstack:evidence` 會註明。數量由驗證代理回報，再由 plugin 比較。新規則來自[自動防再犯](./repeated-mistakes.md)，不設數量目標，因為為了湊數而寫的規則只會增加干擾。

## 限制

它的限制：plugin 只知道證據存在、沒有被換掉，不知道內容是不是真的，所以重要的改動請你自己看一下。代理如果把合併指令藏在腳本裡，仍可能繞過；要封住這一點，請在 GitHub 上也設定必過的檢查。目前只支援 GitHub，而且需要已登入的 `gh`。
