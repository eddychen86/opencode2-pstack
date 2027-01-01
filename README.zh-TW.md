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

輸入 `/pstack:poteto-mode` 加上任務即可開始；不確定該用哪個 skill，就用 `/pstack:poteto-help` 詢問。

### 名稱

這個 plugin 的指令、skill 和子代理一律以 `pstack:` 開頭，例如 `/pstack:how`，所以不會蓋掉你自己的，也不會和其他工具混淆。輸入 `/pstack:` 即可尋找指令。要在提示中附加 skill，請輸入 `@pstack:<名稱>`。pstack 自己的文件（例如[指南](./vendor/pstack/docs/guide)）沒有寫前綴：文中的 `/how` 在這裡就是 `/pstack:how`。

不要和另一份 pstack 同時載入。

## 內容

- 66 個 skills，每個都有對應指令：pstack 全部 63 個，加上 cursor-team-kit 的 `deslop`、`control-ui`、`control-cli`。[查看清單](#skills)。
- 主管代理 `pstack:coordinator`：只派工，不改任何東西。[說明](#主管代理)。
- 修好 bug 後，自動找出其他地方的相同錯誤，並開 PR 讓它不能再發生。[說明](#自動防再犯)。
- noodle 模式（beta，預設關閉）：自動逐項處理你列好的工作，做到 PR 通過驗證為止。[說明](#noodle-模式)。
- 子代理：`pstack:poteto-agent`、`pstack:verifier`、`pstack:mistake-scout`、`pstack:comment-sicko`、`pstack:generalPurpose`、`pstack:generalPurpose-readonly`。
- 合併關卡：在使用 pstack 的 session 中，PR 要先經過另一個代理驗證，代理才能合併。[詳細說明](#合併關卡)。
- `/pstack:loop` 和 Benny 改用 OpenCode 內建的自動化。
- [Adapter](./docs/adapter.md) 會把 Cursor 的名稱對應到 OpenCode，只加入有使用 pstack 的 session。
- 每次對話壓縮後，會提醒模型該重新載入哪些 skills，讓長時間任務維持在 poteto-mode。

Cursor 專屬功能會盡量用 OpenCode 現有的功能重組，做不到的才略過，並附上一行說明。[查看運作方式](#運作方式)。

Agent 存取 plugin 自己的資料夾時，不會跳出權限詢問。它的子代理不能向你提問，其中唯讀代理和驗證代理也不能編輯檔案或啟動子代理。除此之外不會更改任何權限。

## Skills

### 開始

| 指令 | 用途 |
| --- | --- |
| `/pstack:poteto-mode` | 依任務挑選 playbook，邊做邊驗證 |
| `/pstack:poteto-help` | 回答 pstack 的問題，並推薦適合的 skill |
| `/pstack:setup-pstack` | 設定各角色使用的模型和推理等級 |
| `/pstack:preset` | 選擇目前 session 使用哪一組模型 preset |
| `/pstack:figure-it-out` | 沒有合適的 playbook 時，為大型工作設計一份 |

### 理解

| 指令 | 用途 |
| --- | --- |
| `/pstack:how` | 說明程式如何運作，以及新程式該放哪裡 |
| `/pstack:why` | 找出決策的原因和歷史，並附來源 |
| `/pstack:teach` | 結合 `how` 和 `why`，用白話完整說明 |
| `/pstack:recall` | 從過往 session 和目前狀態整理近期脈絡 |
| `/pstack:ketchup` | 說明你上次發言後的變化，以及等你決定的事 |
| `/pstack:ketchup-video` | 同上，另附有字幕的短影片 |
| `/pstack:bro` | 把上一則訊息改用白話再說一次 |
| `/pstack:in-your-own-words` | 用自己的話重述你的目標和問題 |

### 釐清與設計

| 指令 | 用途 |
| --- | --- |
| `/pstack:sharpen` | 讓任務更深入而非更大，並改寫提示 |
| `/pstack:reframe` | 教你這個想法的專業用語，並據此改寫描述 |
| `/pstack:architect` | 寫程式前先規劃型別、介面和模組 |
| `/pstack:arena` | 同一任務做出多個版本，再合併各自的優點 |

### 測試與審查

| 指令 | 用途 |
| --- | --- |
| `/pstack:interrogate` | 讓多個模型設法找出改動或設計的漏洞 |
| `/pstack:blast-radius` | 實際執行程式，找出改動可能弄壞的其他地方 |
| `/pstack:tdd` | 先寫會失敗的測試，再修改程式 |
| `/pstack:evidence` | 顯示 PR 的狀態、驗證結果和證據位置 |
| `/pstack:review` | 列出等你處理的 PR，以及上次查看之後發生的事 |
| `/pstack:approve` | 核准改到敏感檔案的 PR |
| `/pstack:skip-gate` | 讓一個 PR 不經驗證就能合併 |
| `/pstack:benchmark-checklist` | 採信效能數據前，先檢查量測是否可靠 |
| `/pstack:create-verification-skill` | 為專案產生 skill，像使用者一樣操作 app 來驗證 |
| `/pstack:maintain-verification-skill` | 讓上述 skill 與 app 保持一致 |
| `/pstack:create-formal-verification-skill` | 為專案產生 skill，對風險最高的程式做形式驗證 |
| `/pstack:maintain-formal-verification-skill` | 讓上述驗證與程式保持一致 |
| `/pstack:statechart` | 檢查 TLA+ 模型或 Lean 4 證明，並畫成圖 |

### 並行與長時間執行

| 指令 | 用途 |
| --- | --- |
| `/pstack:coordinator` | 把這個 session 變成主管，將目標分派給其他代理 |
| `/pstack:noodle-mode` | 自動從 `todos.md`、GitHub、Linear 或 Jira 取得工作，做到 PR 通過驗證（beta） |
| `/pstack:swarm` | 把工作分給多個並行子代理，彙整成一份報告 |
| `/pstack:show-me-your-work` | 逐筆記錄決策和證據，方便事後檢查 |
| `/pstack:loop` | 定時重複執行提示，直到檢查通過 |

### 寫作與清理

| 指令 | 用途 |
| --- | --- |
| `/pstack:unslop` | 去除文字中的 AI 腔 |
| `/pstack:technical-writing` | 依技術寫作標準撰寫或審查文件 |
| `/pstack:no-comments` | 移除不必要的程式註解 |
| `/pstack:no-prose` | 把寫給 agent 的文字規則改成程式、型別、lint 和測試 |
| `/pstack:typescript-best-practices` | 撰寫 TypeScript 時的準則 |
| `/pstack:deslop` | 清理 diff 中的 AI 寫法 |

### 從使用經驗改進

| 指令 | 用途 |
| --- | --- |
| `/pstack:reflect` | 把這次 session 的心得寫回 skills |
| `/pstack:correct` | 找出 agent 在專案中反覆犯的錯，並從根本防止 |
| `/pstack:automate-me` | 依你的工作方式產生個人 skill |

### 操作 app 與自動化

| 指令 | 用途 |
| --- | --- |
| `/pstack:control-ui` | 操作並檢查網頁、IDE 或 Electron 介面 |
| `/pstack:control-cli` | 操作並分析互動式 CLI 或 TUI |
| `/pstack:make-bot-ui` | 建立本機頁面，按鈕可喚醒 agent session |
| `/pstack:setup-benny` | 設定 Benny，用來分類並重現 Slack 的錯誤回報 |
| `/pstack:triage-issue-reports` | Benny 的分類步驟，由自動化執行 |
| `/pstack:reproduce-and-fix-issues` | Benny 的重現步驟，由自動化執行 |

另外有 24 個 `/pstack:principle-` 開頭的指令，例如 `/pstack:principle-fix-root-causes`，其他 skills 需要時會自動載入。各項原則請見[指南](./vendor/pstack/docs/guide/08-principles.md)。

## 模型與備援

執行 `/pstack:setup-pstack`，或自行編輯 `~/.config/opencode/opencode2-pstack.jsonc`。檔案裡可以有一或多組 preset，每組各自設定每個角色的模型：

```jsonc
{
  "preset": "quality", // 新 session 的預設值
  "presets": {
    "quality": {
      "bug-fix": {
        "model": [
          { "id": "anthropic/claude-opus-5-5", "variant": "high" },
          { "id": "openai/gpt-6.2-sol", "variant": "high" } // 第一個失敗時接手
        ]
      },
      "arena runners": [
        { "model": "anthropic/claude-opus-5-5#high" },
        { "model": "google/gemini-4-neon#high" }
      ],
      "fallback": { "model": "openai/gpt-6.2-sol#medium" }
    },
    "cheap": {
      "extends": "quality", // 沿用 quality，只改下面的角色
      "bug-fix": { "model": "openai/gpt-6.2-sol#medium" }
    }
  }
}
```

| 寫法 | 意思 |
| --- | --- |
| `{ "id": "provider/model", "variant": "high" }` | `opencode models` 列出的模型，以及推理等級。可以簡寫成 `"provider/model#high"` |
| `"model": [A, B]` | 一個子代理先用 `A`，`A` 呼叫失敗時換成 `B` |
| `[{ "model": A }, { "model": B }]` | 兩個子代理同時執行，用於可以填多個模型的角色 |
| `"extends"` | 沿用另一組 preset，只改你寫出來的角色 |
| `"fallback"` | 給沒有設定備援的 pstack session 使用，例如主 session |
| `"inherit-parent"` | 使用啟動子代理的那個 session 的模型 |

角色有 `feature, refactoring`、`bug-fix`、`perf-issue`、`hillclimb`、`judgment and prose`、`arena runners`、`arena cross-judge pool`、`swarm workers`、`interrogate reviewers`。沒寫的角色會用 pstack 的預設模型；你沒有該模型時，沿用主 session 的模型。另外有一個 `coordinator` 角色，設定[主管代理](#主管代理)的模型；沒設定時沿用 session 目前的模型。

### 選擇目前 session 的 preset

`/pstack:preset` 會開啟選單，`/pstack:preset cheap` 則直接切換。兩者都不會呼叫模型。

- 只影響目前的 session，重新啟動後仍然有效。其他 session 和預設值都不變。
- 切換後才啟動的子代理會使用新的 preset。已經在執行的子代理會保留原本的模型和備援。
- 不會改變主 session 的模型，請照平常的方式在 OpenCode 裡切換。
- 選單只在終端機介面顯示。使用其他介面時，請直接輸入名稱。

舊版的 `pstack-models.md` 在 `opencode2-pstack.jsonc` 建立之前仍然有效。`/pstack:setup-pstack` 會把裡面的角色移到 preset。

切換方式：

- 備援請選不同供應商的模型。同一家的模型可能共用額度，額度用完時備援也會失敗。
- 登入、額度或請求錯誤會立刻切換。限流、伺服器錯誤或斷線會先試最多 3 次，備援鏈較長時次數較少。
- 同一個 session 會從失敗的那一步繼續，已執行的工具不會重跑。
- 主 session 會收到通知，列出前後兩個模型和原因。
- 使用者取消、內容過濾拒答時不會切換。TLS 憑證錯誤也不會，因為 OpenCode 不會把它交給 plugin 處理。
- 如果其他 plugin（例如 oh-my-opencode-slim）已經換過模型，就不再介入。

## 合併關卡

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

## 自動防再犯

代理會模仿 repo 裡現有的寫法，連錯誤也照抄。標題是 `fix:` 的 PR 通過[驗證](#合併關卡)後，plugin 會在背景做這些事：

1. 只能讀取的 `pstack:mistake-scout` 說明這個錯誤是什麼，並搜尋整個 repo。它回報的每一處都附檔案和行號，plugin 會確認那一行真的存在。
2. 結果寫進 `~/.local/share/opencode2-pstack/<專案>/mistakes.tsv`，換 session 也會繼續累計。這次的 bug 算一次。你糾正代理時，它也應該記進去，但這一項沒有程式強制。
3. 累計兩次以上，就由開發代理在 `prevent/` 分支另開一個 PR，修好其他位置，並加上最有效的防護，依序考慮架構、型別、lint、測試，最後才是文件。它要證明防護在舊程式碼上會失敗。
4. 要不要合併由你決定，代理必須等你用 `/pstack:approve` 核准。你關閉這個 PR 後，plugin 不會再提出同樣的防護。

每個專案同時只有一個待審的防護 PR，其他的先排隊。修 bug 的 PR 還沒合併時，防護 PR 會疊在它上面。是不是同一種錯誤由模型判斷，所以請看一下 PR 裡列出的位置。每次修 bug 會多一個代理，開防護 PR 則再多兩個。

```jsonc
{
  "prevention": {
    "afterBugFix": "pr", // "record" 只搜尋和記錄，"off" 完全關閉
    "weeklyScan": false // true：每週另外看一次新的 commit 和審查意見
  }
}
```

每週檢查只在 OpenCode 開著這個專案時執行，沒有新的 commit 就不會執行。

## 主管代理

目標包含好幾項工作時，用 `/pstack:coordinator <目標>` 把 session 變成只負責派工的主管。它會拆解目標、為每項工作建立 worktree 並啟動開發代理、安排驗證每個 PR，再回報每項工作的狀態。只有一個小改動時，用 `/pstack:poteto-mode` 比較快，也比較省。

- 主管不能改檔案、commit、push、開 PR 或合併。它的 shell 只能執行查詢指令、`git fetch`、`git worktree add`，以及更改 issue 的標籤和狀態。其他指令由 plugin 擋下，不依賴模型自律。開發代理的權限不受影響。
- PR 由你合併，或請另一個 session 合併。`/pstack:review` 會列出這些 PR。
- 決策記錄在 `~/.local/share/opencode2-pstack/<專案>/<session>/decisions.tsv`。代理只能新增，不能修改。壓縮對話或重啟後，主管會從這裡接續。
- `/pstack:coordinator off` 換回原本的代理和模型。

## noodle 模式

> [!WARNING]
> **noodle 模式是仍待測試的 beta 功能，不保證能正常使用。** Linear 和 Jira 目前只用模擬的伺服器測試過。請先拿一項小工作試試，遇到問題歡迎[回報](https://github.com/eddychen86/opencode2-pstack/issues)。

noodle 模式會在你離開時逐項處理工作清單。plugin 會為每項工作建立分支和 worktree、啟動開發代理，再由另一個代理驗證結果，你只需要合併。它預設關閉，只有你能啟動。

### 使用方式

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
- 執行期間，這個 session 會是[主管代理](#主管代理)。不論 `gate.merge` 怎麼設定，專案裡的代理都不能合併，而且使用者介面必須有錄影作為證據。
- 沒有工作時不會呼叫模型。OpenCode 重新啟動後，再次開啟該專案就會接續進行。

### 工作來源與設定檔

設定寫在專案的 `.opencode/opencode2-pstack.jsonc`。也可以寫在你自己的 `~/.config/opencode/opencode2-pstack.jsonc`，兩者都有時以專案為準。只需要寫你使用的來源。

#### `todos.md`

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

#### GitHub Issues

```jsonc
{
  "noodle": {
    "source": "github",
    "label": "pstack:ready"
  }
}
```

請先用 `gh auth login` 登入，並在 repo 建立 `pstack:ready` 標籤。

#### Linear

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

#### Jira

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

#### GitHub、Linear、Jira 的 issue

在 issue 寫清楚要做什麼、怎樣才算完成，再加上 `pstack:ready` 標籤。plugin 會先處理優先度最高的，並顯示進度：

| 階段 | 標籤 | Linear 和 Jira |
| --- | --- | --- |
| 開發中 | `pstack:in-progress` | 移到進行中的狀態 |
| 驗證中 | `pstack:verifying` | |
| 等你合併 | `pstack:awaiting-approval` | issue 會附上 PR 連結 |
| 受阻 | `pstack:blocked` | 以留言說明原因 |
| 已合併 | 無 | 移到完成的狀態 |

加上標籤後才被編輯的 issue 會先擱置，等你重新加上標籤。這樣代理只會處理你看過的內容。

### 所有設定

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

## 運作方式

pstack 是為 Cursor 寫的：它的 skills 會要求模型使用 Cursor 的工具、模型和自動化。這個 plugin 不改寫那些 skills，而是幾乎原封不動地載入，再附上一份 [adapter](./docs/adapter.md)，告訴模型每個 Cursor 名稱在 OpenCode 裡對應什麼。光靠文字說明做不到的部分，就由 plugin 的程式處理。

### 從 pstack 到 OpenCode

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

### 執行指令時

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

### Cursor 專屬的部分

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

### Loop 和 Benny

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

### 模型失敗時

備援模型由你在[模型與備援](#模型與備援)設定。每次呼叫失敗後，plugin 會這樣判斷：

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

### 對話壓縮後

session 變長時，OpenCode 會用摘要取代舊訊息，已載入的 skill 內容也會跟著消失：

```mermaid
flowchart LR
  long["session 變長"] --> compact["OpenCode 寫成摘要<br/>skill 內容消失"]
  compact --> note["plugin 加上提醒<br/>列出載入過的 skills"]
  note --> reload["模型先重新載入<br/>poteto-mode"]
  reload --> resume["依摘要繼續<br/>原本的工作"]
```

## 致謝

部分想法和兩項修正來自 Michael Denyer 的 [pstack-claude](https://github.com/michael-denyer/pstack-claude)：確認子代理位於自己的 worktree、子代理的前綴、`statechart` 的修正，以及 `watch-pr` 的快取。使用的程式碼列在[授權聲明](./THIRD_PARTY_NOTICES.md)。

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
| 名稱 | 每個指令都有前綴，你的同名 skills 和指令維持不變 |
| Worktree | 子代理會從指定的 worktree 開始，路徑錯誤或指向主 checkout 時不會啟動 |
| Automations | 迴圈會回到原本的 session 並自行結束；Benny 的輪詢從假的 Slack server 逐則啟動分類；`opencode run` 能像 `make-bot-ui` 那樣喚醒 session |
| 腳本 | `statechart` 修正的 2 個 bug，以及 `watch-pr` 能在唯讀的套件中執行 |
| 壓縮 | 之後的請求會列出該重新載入的 skills，第二次壓縮後也一樣 |

這些測試不評估真實模型的工作品質。

`vendor/` 是產生的內容，請勿直接編輯。要修改 pstack 的檔案，請在 `patches/` 新增 patch。更新到較新的 pstack：

```sh
bun scripts/sync-upstream.ts <cursor/plugins 的本機 clone> <commit>
```

已在 macOS 和 Linux 上以 OpenCode 2.6.0 和 2.7.0 測試。

發布新版本：

1. 在 [CHANGELOG.md](./CHANGELOG.md) 把 `Unreleased` 改成版本和日期，例如 `0.3.0 - 2027-01-05`，並把 `package.json` 改成相同版本。有連字號的版本（例如 `0.4.0-beta`）會發布為預先發行版。
2. 合併到 `main` 後，在 `main` 的 commit 加上 tag（例如 `v0.3.0`）並推送。workflow 會用該段內容建立 GitHub Release；tag 不在 `main` 上或缺少該段時會失敗。

## 授權

[MIT](./LICENSE)。pstack 作者為 Lauren Tan，cursor-team-kit 作者為 Cursor，兩者皆採 MIT 授權。詳見[第三方聲明](./THIRD_PARTY_NOTICES.md)。
