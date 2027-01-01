# 運作方式

[English](../en/how-it-works.md) · [所有文件](../../README.zh-TW.md#文件)

pstack 是為 Cursor 寫的：它的 skills 會要求模型使用 Cursor 的工具、模型和自動化。這個 plugin 不改寫那些 skills，而是幾乎原封不動地載入，再附上一份 [adapter](../adapter.md)，告訴模型每個 Cursor 名稱在 OpenCode 裡對應什麼。光靠文字說明做不到的部分，就由 plugin 的程式處理。

## 從 pstack 到 OpenCode

```mermaid
flowchart LR
  subgraph package["套件內容"]
    upstream["cursor/plugins<br/>固定在某個 commit"] --> vendor["vendor/<br/>pstack 的原始檔案"]
    patches["patches/<br/>4 個小修改"] --> vendor
    adapter["docs/adapter.md<br/>Cursor 名稱對應 OpenCode 名稱"]
  end
  yours["opencode2-pstack.jsonc<br/>你選的模型"]
  vendor --> plugin(["opencode2-pstack"])
  adapter --> plugin
  yours --> plugin
  subgraph opencode["OpenCode 裡"]
    skills["66 個 skills<br/>pstack:*"]
    commands["74 個指令<br/>/pstack:how、/pstack:loop 等"]
    agents["1 個代理、6 個子代理"]
    hooks["Hooks<br/>adapter、備援、壓縮"]
  end
  plugin --> skills
  plugin --> commands
  plugin --> agents
  plugin --> hooks
```

## 執行指令時

只有使用 pstack 的 session 才會加入 adapter，其他 session 不受影響。

```mermaid
sequenceDiagram
  actor You as 你
  participant Plugin as opencode2-pstack
  participant Main as 主模型
  participant Sub as 子代理
  You->>Plugin: /pstack:how 登入是怎麼運作的？
  Plugin->>Main: pstack:how skill，內容維持 pstack 原文
  Plugin->>Main: adapter、實際路徑、各角色使用的模型
  Note over Main: skill 寫的是 Task、generalPurpose、readonly<br/>adapter 對應到 subagent、pstack:generalPurpose-readonly
  Main->>Sub: 用 OpenCode 自己的工具啟動
  Plugin->>Sub: 子代理的 session 也會加入 adapter
  Sub-->>Main: 調查結果
  Main-->>You: 說明
```

## Cursor 專屬的部分

skill 裡提到的每個 Cursor 名稱，會有三種處理方式：

```mermaid
flowchart TD
  step["pstack 的步驟提到 Cursor 的東西"] --> has{"OpenCode 有什麼？"}
  has -->|"有同樣的東西，<br/>只是名稱不同"| rename["換成 OpenCode 的名稱<br/>Task、AskQuestion、模型名稱、路徑"]
  has -->|"沒有，但能用<br/>其他功能做到"| rebuild["用現有功能重組<br/>雲端 agent、/loop、Benny、Custom Mode"]
  has -->|"完全沒有"| skip["略過該步驟，用一行說明，<br/>然後繼續<br/>設定 Bugbot、雲端儀表板"]
```

| 在 Cursor | 在 OpenCode | 差異 |
| --- | --- | --- |
| `claude-...-high` 這類模型名稱 | 你電腦上的同一個模型，寫成 `provider/model#variant` | 你沒有該模型時，沿用主 session 的模型 |
| `/poteto-mode` 的 Custom Mode | skill 會留在 session 裡，壓縮後由提醒帶回來 | 開新 session 要重新輸入 `/pstack:poteto-mode` |
| 雲端 agent | 在獨立 Git worktree 裡工作的 `pstack:poteto-agent` | 在你的電腦上執行，不在雲端。plugin 會讓它直接從該 worktree 開始，做不到就不啟動 |
| `/loop` 和 Automations | OpenCode 內建的自動化 | 只在 OpenCode 服務執行時運作 |
| Benny 的 Slack 觸發和動作 | 用自動化透過你的 Slack MCP server 定時查看 | 需要自行連接該 server |
| `/make-bot-ui` 的 webhook | 網頁的本機 server 執行 `opencode run --session` | 資料不會離開你的電腦 |
| `~/.cursor` 裡的對話紀錄 | `opencode session export` | skills 讀的是 OpenCode 的 session，不是 Cursor 的 |
| Cursor 的 pull request 工具 | `gh pr create` 這類指令 | 需要先安裝該指令 |
| Bugbot | 仍會處理它在 GitHub pull request 上留下的留言 | 啟動或設定 Bugbot 的步驟會略過 |

模型是把 adapter 當成指示來遵守，所以這些步驟的效果取決於你使用的模型。名稱、worktree 位置、模型備援、權限和壓縮後的提醒，則由 plugin 的程式直接處理。

## Loop 和 Benny

兩者都使用 OpenCode 的自動化，在你的電腦上執行：

```mermaid
flowchart LR
  loop["/pstack:loop 1h babysit PR 12"] --> every["自動化<br/>每小時一次"]
  every --> same["在同一個 session<br/>執行工作"]
  same --> done{"檢查通過？"}
  done -->|"否"| every
  done -->|"是"| remove["刪除自動化"]
```

```mermaid
flowchart LR
  slack["Slack 有<br/>新回報"] --> poll["自動化每分鐘查看<br/>沒有新回報就不呼叫模型"]
  poll --> triage["分類<br/>啟動新的 pstack:poteto-agent"]
  triage --> reply["在討論串回覆一次<br/>附上判斷結果"]
  reply --> bug{"是 bug 或<br/>效能問題？"}
  bug -->|"是"| repro["重現問題，需要你先啟用<br/>可能會開 draft pull request"]
  bug -->|"否"| stop["結束"]
```

## 模型失敗時

備援模型由你在[模型與備援](./models.md)設定。每次呼叫失敗後，plugin 會這樣判斷：

```mermaid
flowchart TD
  fail["pstack session 的<br/>模型呼叫失敗"] --> kind{"是內容過濾，或你、<br/>其他 plugin 已換過模型？"}
  kind -->|"是"| leave["不介入"]
  kind -->|"否"| next{"有備援模型？"}
  next -->|"沒有"| report["OpenCode 照常重試，<br/>最後回報錯誤"]
  next -->|"有"| retry{"短時間內重試有用嗎？"}
  retry -->|"有用：限流、<br/>伺服器錯誤、斷線"| again["用同一個模型再試<br/>總共最多 3 次"]
  again -->|"仍然失敗"| move
  retry -->|"沒用：登入、額度、<br/>請求被拒、要等很久"| move["同一個 session<br/>換到備援模型"]
  move --> go["從失敗的那一步繼續<br/>並通知主 session"]
```

## 對話壓縮後

session 變長時，OpenCode 會用摘要取代舊訊息，已載入的 skill 內容也會跟著消失：

```mermaid
flowchart LR
  long["session 變長"] --> compact["OpenCode 寫成摘要<br/>skill 內容消失"]
  compact --> note["plugin 加上提醒<br/>列出載入過的 skills"]
  note --> reload["模型先重新載入<br/>poteto-mode"]
  reload --> resume["依摘要繼續<br/>原本的工作"]
```
