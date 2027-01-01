# noodle 模式

[English](../en/noodle-mode.md) · [所有文件](../../README.zh-TW.md#文件)

> [!WARNING]
> **noodle 模式是仍待測試的 beta 功能，不保證能正常使用。** Linear 和 Jira 目前只用模擬的伺服器測試過。請先拿一項小工作試試，遇到問題歡迎[回報](https://github.com/eddychen86/opencode2-pstack/issues)。

noodle 模式會在你離開時逐項處理工作清單。plugin 會為每項工作建立分支和 worktree、啟動開發代理，再由另一個代理驗證結果，你只需要合併。它預設關閉，只有你能啟動。

## 使用方式

1. 決定工作要從哪裡來，並[完成該來源的設定](#工作來源與設定檔)。`todos.md` 不需要設定。
2. 在 session 輸入 `/pstack:noodle-mode`；要用其他來源時，加上下表的參數。
3. 用 `/pstack:noodle-mode status` 查看進度，並合併通過驗證的成果。
4. 用 `/pstack:noodle-mode stop` 結束。

| 接在 `/pstack:noodle-mode` 後面 | 作用 |
| --- | --- |
| 不加任何文字 | 使用設定檔的 `source` 啟動，預設是 `todos.md`；已在執行時則顯示狀態 |
| `--todo`、`--github`、`--linear`、`--jira` | 使用指定的來源啟動 |
| `--auto` | 使用找到的可用來源啟動；有多個時會問你，都沒有則用 `todos.md` |
| `--for 3h` | 超過這段時間就不再接新工作，可以和來源參數一起用 |
| 一般文字，例如「改動盡量小」 | 交給每個開發代理，請寫在參數後面 |
| `status` | 顯示每項工作的狀態，`/pstack:review` 也會顯示 |
| `pause`、`resume` | 暫停接新工作、繼續 |
| `stop` | 等進行中的工作做完再結束 |
| `stop --now` | 立即中斷進行中的工作，並保留 worktree |

`/pstack:poteto-mode --noodle` 也能啟動，參數相同。

每項工作會這樣處理：

- **驗證失敗：** 退回開發代理一次，第二次失敗就標為受阻。
- **受阻：** 狀態會說明原因。重新啟動，或在 issue 重新加上可開始的標籤，就會再試一次。
- **通過驗證：** PR 等你合併。合併後，plugin 會勾選該項目或關閉 issue。
- **工作期間你改了內容：** 工作會停下來等你決定。
- **專案沒有 GitHub remote：** 成果是一個通過驗證的本機分支。請用 `git merge` 合併；squash 或 rebase 後，plugin 無法得知已經合併。

整體的限制：

- 同時最多處理兩項。滿 8 小時，或有五個 PR 等你處理時，就不再接新工作。連續三項受阻，或模型沒有回應又沒有備援時會暫停。
- 執行期間，這個 session 會是[主管代理](./coordinator.md)。不論 `gate.merge` 怎麼設定，專案裡的代理都不能合併，而且使用者介面必須有錄影作為證據，`gate.uiRecording` 設為 `false` 時也一樣。
- 沒有工作時不會呼叫模型。OpenCode 重新啟動後，再次開啟該專案就會接續進行。

## 工作來源與設定檔

設定寫在專案的 `.opencode/opencode2-pstack.jsonc`。也可以寫在你自己的 `~/.config/opencode/opencode2-pstack.jsonc`，兩者都有時以專案為準。只需要寫你使用的來源。

### `todos.md`

```jsonc
{
  "noodle": { "source": "todo" } // 預設值，可以不寫
}
```

把工作寫在專案根目錄的 `todos.md`。plugin 會處理 `## Ready` 底下未勾選的項目，代理不能編輯這個檔案：

```md
## Ready

- [ ] 訂單頁加上 CSV 匯出
  下方縮排的文字屬於同一項工作。
```

### GitHub Issues

```jsonc
{
  "noodle": {
    "source": "github",
    "label": "pstack:ready"
  }
}
```

請先用 `gh auth login` 登入，並在 repo 建立 `pstack:ready` 標籤。

### Linear

在 OpenCode 連接 Linear 的 MCP server 並登入一次即可。noodle 模式會沿用這個登入，不需要 API 金鑰。不要使用唯讀網址 `/mcp/readonly`，因為 noodle 模式要更新標籤和狀態。

```sh
opencode mcp add linear --url https://mcp.linear.app/mcp --global
opencode mcp auth linear
```

```jsonc
{
  "noodle": {
    "source": "linear",
    "label": "pstack:ready",
    "linear": {
      "team": "ENG",      // 必填：ENG-5 編號前面的部分
      "project": "Shop",  // 選填：只處理這個 Linear project 的 issue
      "server": "linear"  // 選填：這個 MCP server 在 OpenCode 裡的名稱
    }
  }
}
```

啟動時，plugin 會在該 team 建立需要的標籤。

### Jira

支援 Jira Cloud。網址要保留 `?tools=all`，否則會缺少讀取變更紀錄和工作流程的工具。你的 Atlassian 管理員可能要先允許這個連線。

```sh
opencode mcp add jira --url "https://mcp.atlassian.com/v2/mcp?tools=all" --global
opencode mcp auth jira
```

```jsonc
{
  "noodle": {
    "source": "jira",
    "label": "pstack:ready", // 不能有空格
    "jira": {
      "project": "SHOP",               // 必填：SHOP-7 編號前面的部分
      "site": "example.atlassian.net", // 你的登入可存取多個網站時才必填
      "startStatus": "In Progress",    // 開始開發時的狀態
      "doneStatus": "Done",            // 合併後的狀態
      "server": "jira"                 // 選填：這個 MCP server 在 OpenCode 裡的名稱
    }
  }
}
```

如果工作流程不能直接移到指定狀態，issue 會留在原處，並以留言說明。

### GitHub、Linear、Jira 的 issue

在 issue 寫清楚要做什麼、怎樣才算完成，再加上 `pstack:ready` 標籤。plugin 會先處理優先度最高的，並顯示進度：

| 階段 | 標籤 | Linear 和 Jira |
| --- | --- | --- |
| 開發中 | `pstack:in-progress` | 移到進行中的狀態 |
| 驗證中 | `pstack:verifying` | |
| 等你合併 | `pstack:awaiting-approval` | issue 會附上 PR 連結 |
| 受阻 | `pstack:blocked` | 以留言說明原因 |
| 已合併 | 無 | 移到完成的狀態 |

加上標籤後才被編輯的 issue 會先擱置，等你重新加上標籤。這樣代理只會處理你看過的內容。

## 所有設定

以下是預設值，`linear` 和 `jira` 的設定見上方。

```jsonc
{
  "noodle": {
    "source": "todo",            // 或 "github"、"linear"、"jira"、"auto"
    "label": "pstack:ready",     // 代表 issue 可以開始的標籤
    "checkEvery": "10 minutes",  // 多久檢查一次新工作
    "maxParallel": 2,            // 同時進行的工作數
    "maxAwaitingApproval": 5,    // 有這麼多項等你處理時，不再接新工作
    "stopAfter": "8 hours"       // 超過這段時間就不再接新工作
  }
}
```
