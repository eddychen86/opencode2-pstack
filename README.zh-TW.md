# opencode2-pstack

[English](./README.md)

讓 OpenCode v2 使用 [pstack](https://github.com/cursor/plugins/tree/main/pstack)：包含它的 skills、子代理和自動化，可依角色指定模型，模型呼叫失敗時會自動換到備援模型。

這是非官方移植，並非由 Cursor、pstack 作者或 OpenCode 製作或背書。

## 安裝

需要 OpenCode 2.6 以上。

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

> [!IMPORTANT]
> **建議不要和 [oh-my-opencode-slim](https://github.com/alvinunreal/oh-my-opencode-slim)（OMO Slim）同時使用。** 兩者都會把工作分派給自己的子代理、替子代理選擇模型，也都會在側邊欄加上面板，指令和設定可能互相干擾。同時啟用的情況尚未測試過，請先停用其中一個，再使用另一個。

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

## 快速開始

1. 輸入 `/pstack:poteto-mode` 加上任務即可開始，它會挑選 playbook，邊做邊驗證。
2. 不確定該用哪個 skill，就用 `/pstack:poteto-help` 詢問。
3. 想自己決定[各角色的模型](./docs/zh-TW/models.md)時，執行 `/pstack:setup-pstack`。沒設定時，會用 pstack 預設模型中你有的那些，其餘沿用 session 的模型。

這個 plugin 的指令、skill 和子代理一律以 `pstack:` 開頭，例如 `/pstack:how`，所以不會蓋掉你自己的，也不會和其他工具混淆。輸入 `/pstack:` 即可尋找指令。要在提示中附加 skill，請輸入 `@pstack:<名稱>`。pstack 自己的文件（例如[指南](./vendor/pstack/docs/guide)）沒有寫前綴：文中的 `/how` 在這裡就是 `/pstack:how`。

不要和另一份 pstack 同時載入。

## 功能

### Skills

66 個 skills，每個都有對應指令：pstack 全部 63 個，加上 cursor-team-kit 的 `deslop`、`control-ui`、`control-cli`。[查看清單](./docs/zh-TW/skills.md)。

### 模型與備援

可以為每個角色指定模型和推理等級，存成多組 preset，再用 `/pstack:preset` 切換。模型呼叫失敗時，同一個 session 會換到備援模型繼續。側邊欄會顯示目前的 preset、正在執行的角色，以及每個任務實際使用的模型。[設定模型](./docs/zh-TW/models.md)。

### 合併關卡

在使用 pstack 的 session 中，PR 要先經過另一個代理驗證並附上證據，代理才能合併。改到敏感檔案時，還需要你核准。改到使用者介面時會盡量附上錄影，也可以自行開啟 Bombadil 隨機測試介面，或擋下讓 lint 違規變多的改動。[運作方式與設定](./docs/zh-TW/merge-gate.md)。

### 自動防再犯

修好 bug 後，自動找出其他地方的相同錯誤，並開 PR 讓它不能再發生。[運作方式與設定](./docs/zh-TW/repeated-mistakes.md)。

### 每週報告

開啟後，plugin 每週記錄一次 PR 的狀況，例如有多少個被還原。只給你看，不給代理看。[報告內容](./docs/zh-TW/weekly-report.md)。

### 主管代理

`/pstack:coordinator <目標>` 會把 session 變成主管代理 `pstack:coordinator`：只派工，自己不改任何東西。[詳細說明](./docs/zh-TW/coordinator.md)。

### noodle 模式

> [!WARNING]
> **noodle 模式是仍待測試的 beta 功能，不保證能正常使用。** Linear 和 Jira 目前只用模擬的伺服器測試過。請先拿一項小工作試試，遇到問題歡迎[回報](https://github.com/eddychen86/opencode2-pstack/issues)。

noodle 模式會自動逐項處理你列好的工作，做到 PR 通過驗證為止，再由你合併。它預設關閉，輸入 `/pstack:noodle-mode` 才會啟動。[使用方式](./docs/zh-TW/noodle-mode.md)。

每種工作來源都有設定步驟和設定檔範例：[`todos.md`](./docs/zh-TW/noodle-mode.md#todosmd)、[GitHub Issues](./docs/zh-TW/noodle-mode.md#github-issues)、[Linear](./docs/zh-TW/noodle-mode.md#linear)、[Jira](./docs/zh-TW/noodle-mode.md#jira)。

### 運作方式

Cursor 專屬功能會盡量用 OpenCode 現有的功能重組，做不到的才略過，並附上一行說明。[查看圖解](./docs/zh-TW/how-it-works.md)。

- `/pstack:loop` 和 Benny 改用 OpenCode 內建的自動化。
- [Adapter](./docs/adapter.md) 會把 Cursor 的名稱對應到 OpenCode，只加入有使用 pstack 的 session。
- 每次對話壓縮後，會提醒模型該重新載入哪些 skills，讓長時間任務維持在 poteto-mode。
- 子代理：`pstack:poteto-agent`、`pstack:verifier`、`pstack:mistake-scout`、`pstack:comment-sicko`、`pstack:generalPurpose`、`pstack:generalPurpose-readonly`。

Agent 存取 plugin 自己的資料夾時，不會跳出權限詢問。它的子代理不能向你提問，其中唯讀代理和驗證代理也不能編輯檔案或啟動子代理。除此之外不會更改任何權限。

## 文件

| 頁面 | 內容 |
| --- | --- |
| [Skills](./docs/zh-TW/skills.md) | 所有指令和用途 |
| [模型與備援](./docs/zh-TW/models.md) | preset、角色，以及模型失敗時的處理 |
| [合併關卡](./docs/zh-TW/merge-gate.md) | 驗證結果、證據、核准和設定 |
| [自動防再犯](./docs/zh-TW/repeated-mistakes.md) | 修 bug 後的搜尋、防護和設定 |
| [每週報告](./docs/zh-TW/weekly-report.md) | 統計哪些項目，以及如何開啟 |
| [主管代理](./docs/zh-TW/coordinator.md) | 把包含多項工作的目標分派給開發代理 |
| [noodle 模式](./docs/zh-TW/noodle-mode.md) | 使用方式，以及 `todos.md`、GitHub、Linear、Jira 的設定 |
| [運作方式](./docs/zh-TW/how-it-works.md) | Cursor 名稱如何對應到 OpenCode，附圖解 |
| [開發](./docs/zh-TW/development.md) | 測試、更新 pstack 和發布版本 |
| [更新紀錄](./CHANGELOG.md) | 每個版本的新增、變更和修正（英文） |

## 致謝

部分想法和兩項修正來自 Michael Denyer 的 [pstack-claude](https://github.com/michael-denyer/pstack-claude)：確認子代理位於自己的 worktree、子代理的前綴、`statechart` 的修正，以及 `watch-pr` 的快取。使用的程式碼列在[授權聲明](./THIRD_PARTY_NOTICES.md)。

## 授權

[MIT](./LICENSE)。pstack 作者為 Lauren Tan，cursor-team-kit 作者為 Cursor，兩者皆採 MIT 授權。詳見[第三方聲明](./THIRD_PARTY_NOTICES.md)。
