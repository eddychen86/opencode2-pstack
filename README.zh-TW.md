# opencode2-pstack

[English](./README.md)

讓 OpenCode v2 使用 [pstack](https://github.com/cursor/plugins/tree/main/pstack)：包含它的 skills、子代理和自動化，可依角色指定模型，模型呼叫失敗時會自動換到備援模型。

這是非官方移植，並非由 Cursor、pstack 作者或 OpenCode 製作或背書。

## 安裝

需要 OpenCode 2.6 以上。

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

安裝後會停在當下的版本，要更新請執行 `opencode plugin update`。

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

如果其他 plugin 註冊了同名的 skill（例如 `reflect`），請把 `opencode2-pstack` 放在 `plugins` 的最後。不要和另一份 pstack 同時載入。

## 內容

- 所有 pstack skills 都有對應指令，例如 `/poteto-mode`、`/how`、`/arena`、`/interrogate`，另含 cursor-team-kit 的 `deslop`、`control-ui`、`control-cli`。
- 子代理：`poteto-agent`、`comment-sicko`、`generalPurpose`、`generalPurpose-readonly`。
- `/loop` 和 Benny 改用 OpenCode 內建的自動化。
- [Adapter](./docs/adapter.md) 會把 Cursor 的名稱對應到 OpenCode，只加入有使用 pstack 的 session。

需要 Cursor 專屬功能（例如 Bugbot、雲端 agent）的步驟會略過，並附上一行說明。

Agent 存取 plugin 自己的資料夾，以及含有相同 pstack skill 的資料夾時，不會跳出權限詢問。它的子代理不能向你提問，其中唯讀的那個也不能編輯檔案或啟動子代理。除此之外不會更改任何權限。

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

`vendor/` 是產生的內容，請勿直接編輯。要修改 pstack 的檔案，請在 `patches/` 新增 patch。更新到較新的 pstack：

```sh
bun scripts/sync-upstream.ts <cursor/plugins 的本機 clone> <commit>
```

已在 macOS 上以 OpenCode 2.6.0 和 2.6.7 測試。

## 授權

[MIT](./LICENSE)。pstack 作者為 Lauren Tan，cursor-team-kit 作者為 Cursor，兩者皆採 MIT 授權。詳見[第三方聲明](./THIRD_PARTY_NOTICES.md)。
