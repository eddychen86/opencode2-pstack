# opencode2-pstack

[English](./README.md)

讓 OpenCode v2 使用 [pstack](https://github.com/cursor/plugins/tree/main/pstack)：包含它的 skills、子代理和自動化，可依角色指定模型，模型呼叫失敗時會自動換到備援模型。

這是非官方移植，並非由 Cursor、pstack 作者或 OpenCode 製作或背書。

## 安裝

需要 OpenCode 2.6 以上。

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

### 更新

安裝後會停在當下的版本。要更新時，請在同一個資料夾依序執行：

```sh
opencode plugin list    # 重複執行，直到出現 opencode2-pstack
opencode plugin update
```

少了第一步，`update` 可能會誤報 `No plugin updates available`，因為它不會等 plugins 載入完。這是 [OpenCode 的已知問題](https://github.com/anomalyco/opencode/issues/54654)。

想自動更新，請把 `plugins` 裡的名稱改成 `github:eddychen86/opencode2-pstack#main`。OpenCode 會在啟動時和每 24 小時檢查一次，並安裝 `main` 上的最新內容。

### 手動新增

在 `~/.config/opencode/opencode.jsonc` 的 `plugins` 最後加上同樣的名稱；只想在某個專案使用，就加在該專案的 `opencode.jsonc`。OpenCode 載入設定時會自動下載。

```jsonc
{
  "plugins": ["github:eddychen86/opencode2-pstack"]
}
```

如果想從本機的副本執行，先 clone 並安裝相依套件，再填入資料夾的絕對路徑：

```sh
git clone https://github.com/eddychen86/opencode2-pstack.git
cd opencode2-pstack
npm install --omit=dev
```

```jsonc
{
  "plugins": ["/absolute/path/to/opencode2-pstack"]
}
```

如果沒有出現指令，請執行 `opencode service restart`，這會中斷執行中的 session。

### 開始使用

輸入 `/poteto-mode` 加上任務即可開始；不確定該用哪個 skill，就用 `/poteto-help` 詢問。

### 名稱重複時

pstack 的 skill ID 一律是 `pstack-<名稱>`，所以不會蓋掉你自己的 skill。指令平常使用短名稱，例如 `/how`；如果已有同名的 skill 或指令，pstack 的指令會改成 `/pstack-<名稱>`，對方移除後會自動改回來。要在提示中附加 skill，請輸入 `@pstack-<名稱>`。

不要和另一份 pstack 同時載入。

## 內容

- 66 個 skills，每個都有對應指令：pstack 全部 63 個，加上 cursor-team-kit 的 `deslop`、`control-ui`、`control-cli`。[查看清單](#skills)。
- 子代理：`poteto-agent`、`comment-sicko`、`generalPurpose`、`generalPurpose-readonly`。
- `/loop` 和 Benny 改用 OpenCode 內建的自動化。
- [Adapter](./docs/adapter.md) 會把 Cursor 的名稱對應到 OpenCode，只加入有使用 pstack 的 session。
- 每次對話壓縮後，會提醒模型該重新載入哪些 skills，讓長時間任務維持在 poteto-mode。

需要 Cursor 專屬功能（例如 Bugbot、雲端 agent）的步驟會略過，並附上一行說明。

Agent 存取 plugin 自己的資料夾時，不會跳出權限詢問。它的子代理不能向你提問，其中唯讀的那個也不能編輯檔案或啟動子代理。除此之外不會更改任何權限。

## Skills

### 開始

| 指令 | 用途 |
| --- | --- |
| `/poteto-mode` | 依任務挑選 playbook，邊做邊驗證 |
| `/poteto-help` | 回答 pstack 的問題，並推薦適合的 skill |
| `/setup-pstack` | 設定各角色使用的模型和推理等級 |
| `/figure-it-out` | 沒有合適的 playbook 時，為大型工作設計一份 |

### 理解

| 指令 | 用途 |
| --- | --- |
| `/how` | 說明程式如何運作，以及新程式該放哪裡 |
| `/why` | 找出決策的原因和歷史，並附來源 |
| `/teach` | 結合 `how` 和 `why`，用白話完整說明 |
| `/recall` | 從過往 session 和目前狀態整理近期脈絡 |
| `/ketchup` | 說明你上次發言後的變化，以及等你決定的事 |
| `/ketchup-video` | 同上，另附有字幕的短影片 |
| `/bro` | 把上一則訊息改用白話再說一次 |
| `/in-your-own-words` | 用自己的話重述你的目標和問題 |

### 釐清與設計

| 指令 | 用途 |
| --- | --- |
| `/sharpen` | 讓任務更深入而非更大，並改寫提示 |
| `/reframe` | 教你這個想法的專業用語，並據此改寫描述 |
| `/architect` | 寫程式前先規劃型別、介面和模組 |
| `/arena` | 同一任務做出多個版本，再合併各自的優點 |

### 測試與審查

| 指令 | 用途 |
| --- | --- |
| `/interrogate` | 讓多個模型設法找出改動或設計的漏洞 |
| `/blast-radius` | 實際執行程式，找出改動可能弄壞的其他地方 |
| `/tdd` | 先寫會失敗的測試，再修改程式 |
| `/benchmark-checklist` | 採信效能數據前，先檢查量測是否可靠 |
| `/create-verification-skill` | 為專案產生 skill，像使用者一樣操作 app 來驗證 |
| `/maintain-verification-skill` | 讓上述 skill 與 app 保持一致 |
| `/create-formal-verification-skill` | 為專案產生 skill，對風險最高的程式做形式驗證 |
| `/maintain-formal-verification-skill` | 讓上述驗證與程式保持一致 |
| `/statechart` | 檢查 TLA+ 模型或 Lean 4 證明，並畫成圖 |

### 並行與長時間執行

| 指令 | 用途 |
| --- | --- |
| `/swarm` | 把工作分給多個並行子代理，彙整成一份報告 |
| `/show-me-your-work` | 逐筆記錄決策和證據，方便事後檢查 |
| `/loop` | 定時重複執行提示，直到檢查通過 |

### 寫作與清理

| 指令 | 用途 |
| --- | --- |
| `/unslop` | 去除文字中的 AI 腔 |
| `/technical-writing` | 依技術寫作標準撰寫或審查文件 |
| `/no-comments` | 移除不必要的程式註解 |
| `/no-prose` | 把寫給 agent 的文字規則改成程式、型別、lint 和測試 |
| `/typescript-best-practices` | 撰寫 TypeScript 時的準則 |
| `/deslop` | 清理 diff 中的 AI 寫法 |

### 從使用經驗改進

| 指令 | 用途 |
| --- | --- |
| `/reflect` | 把這次 session 的心得寫回 skills |
| `/correct` | 找出 agent 在專案中反覆犯的錯，並從根本防止 |
| `/automate-me` | 依你的工作方式產生個人 skill |

### 操作 app 與自動化

| 指令 | 用途 |
| --- | --- |
| `/control-ui` | 操作並檢查網頁、IDE 或 Electron 介面 |
| `/control-cli` | 操作並分析互動式 CLI 或 TUI |
| `/make-bot-ui` | 建立本機頁面，按鈕可喚醒 agent session |
| `/setup-benny` | 設定 Benny，用來分類並重現 Slack 的錯誤回報 |
| `/triage-issue-reports` | Benny 的分類步驟，由自動化執行 |
| `/reproduce-and-fix-issues` | Benny 的重現步驟，由自動化執行 |

另外有 24 個 `/principle-` 開頭的指令，例如 `/principle-fix-root-causes`，其他 skills 需要時會自動載入。各項原則請見[指南](./vendor/pstack/docs/guide/08-principles.md)。

## 模型與備援

執行 `/setup-pstack`，或自行編輯 `~/.config/opencode/pstack-models.md`：

```
bug-fix: anthropic/claude-opus-5-5#high -> openai/gpt-6.2-sol#high
arena runners: anthropic/claude-opus-5-5#high -> openai/gpt-6.2-sol#high, google/gemini-4-neon#high
swarm workers: openai/gpt-6.2-sol#medium
fallback: openai/gpt-6.2-sol#medium
```

| 語法 | 意思 |
| --- | --- |
| `provider/model#variant` | `opencode models` 列出的模型，加上推理等級 |
| `A -> B` | 一個使用 `A` 的子代理，`A` 呼叫失敗時換到 `B` |
| `A, B` | 兩個並行的子代理，用於可填清單的角色 |
| `fallback:` | 模型不在任何備援鏈開頭的 pstack session 使用，例如主 session |
| `inherit-parent` | 沿用啟動子代理的 session 所用的模型 |

沒寫的角色會用 pstack 的預設模型；你沒有該模型時，沿用主 session 的模型。

切換方式：

- 登入、額度或請求錯誤會立刻切換。限流、伺服器錯誤或斷線會先試最多 3 次，備援鏈較長時次數較少。
- 同一個 session 會從失敗的那一步繼續，已執行的工具不會重跑。
- 主 session 會收到通知，列出前後兩個模型和原因。
- 使用者取消、內容過濾拒答時不會切換。TLS 憑證錯誤也不會，因為 OpenCode 不會把它交給 plugin 處理。
- 如果其他 plugin（例如 oh-my-opencode-slim）已經換過模型，就不再介入。

## 開發

```sh
bun install
bun run check
```

`check` 會執行型別檢查、單元測試和端到端測試。端到端測試使用隔離的 OpenCode server 和假供應商，不會呼叫真實模型，也不會動到你的設定；它也會打包 plugin，並從本機 registry 安裝來測試。設定 `OPENCODE_BIN` 可測試其他版本的 OpenCode。

端到端測試涵蓋：

| 範圍 | 檢查內容 |
| --- | --- |
| 安裝 | 打包後的 plugin 可以安裝，每個指令都載入自己的 skill |
| 備援 | 15 種情境，例如登入錯誤、限流、串流中斷、使用者取消、主 session |
| 名稱 | 你的 skills 和指令維持不變，在 OpenCode 執行中新增或移除也一樣 |
| 壓縮 | 之後的請求會列出該重新載入的 skills，第二次壓縮後也一樣 |

這些測試不評估真實模型的工作品質。

`vendor/` 是產生的內容，請勿直接編輯。要修改 pstack 的檔案，請在 `patches/` 新增 patch。更新到較新的 pstack：

```sh
bun scripts/sync-upstream.ts <cursor/plugins 的本機 clone> <commit>
```

已在 macOS 和 Linux 上以 OpenCode 2.6.0 和 2.6.7 測試。

## 授權

[MIT](./LICENSE)。pstack 作者為 Lauren Tan，cursor-team-kit 作者為 Cursor，兩者皆採 MIT 授權。詳見[第三方聲明](./THIRD_PARTY_NOTICES.md)。
