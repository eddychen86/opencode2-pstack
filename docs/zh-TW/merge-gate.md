# 合併關卡

[English](../en/merge-gate.md) · [所有文件](../../README.zh-TW.md#文件)

在使用 pstack 的 session 中，代理不能合併自己沒驗證過的成果。Plugin 會擋下 `gh pr merge`，直到沒寫這段程式的 `pstack:verifier` 實際執行改動，並附上證據、記錄為通過。

- 驗證結果只對當時的程式碼有效，內容變了就要重新驗證。只做 rebase、內容不變時保留結果，但 GitHub 上的檢查要重新通過。
- GitHub 上的檢查失敗時也不能合併。如果 GitHub 有設定必過的檢查，就只看那些。同一個 commit 的檢查，代理最多重跑一次。
- 通過必須附上證據檔案：介面要截圖或錄影，命令列要終端機紀錄，其他要測試輸出。只有 lint 通過不算。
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
    "uiDriver": "playwright" // 或 "browse"，使用 OpenCode Browse 擴充功能
  }
}
```

內建的敏感路徑，是包含 `auth`、`login`、`session`、`permission`、`payment`、`billing`、`checkout` 或 `secrets` 的路徑，以及 `.env*`、`.github/workflows/` 和 `.opencode/`。在你自己的設定檔中寫 `"!session"`，可以移除一個內建項目；專案的設定檔不行。驗證代理也可以把其他改動標為敏感，任何代理都不能取消這個標記。

它的限制：plugin 只知道證據存在、沒有被換掉，不知道內容是不是真的，所以重要的改動請你自己看一下。代理如果把合併指令藏在腳本裡，仍可能繞過；要封住這一點，請在 GitHub 上也設定必過的檢查。目前只支援 GitHub，而且需要已登入的 `gh`。
