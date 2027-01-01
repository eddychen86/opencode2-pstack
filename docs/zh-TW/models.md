# 模型與備援

[English](../en/models.md) · [所有文件](../../README.zh-TW.md#文件)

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

角色有 `feature, refactoring`、`bug-fix`、`perf-issue`、`hillclimb`、`judgment and prose`、`arena runners`、`arena cross-judge pool`、`swarm workers`、`interrogate reviewers`。沒寫的角色會用 pstack 的預設模型；你沒有該模型時，沿用主 session 的模型。另外有一個 `coordinator` 角色，設定[主管代理](./coordinator.md)的模型；沒設定時沿用 session 目前的模型。

## 子代理會用到哪個模型

代理只註明每個子代理的角色，模型和推理等級由 plugin 依照 preset 填入，所以代理不會抄錯。

- 想讓某個任務改用其他模型，直接在 prompt 裡說明，例如「這次用 `openai/gpt-6.2-sol`，推理等級 low」。代理會在呼叫時標記，plugin 就保留你的選擇。
- 角色填了多個模型時，子代理會依序分到清單中的下一個模型。代理也可以從清單中挑一個，例如選擇不同供應商的評審。
- 代理填了不屬於該角色的模型，又沒有標記是你的選擇時，子代理不會啟動。代理會收到這個角色該用的模型，再重新呼叫。
- 設為 `"inherit-parent"`，或代理找不到適合的角色時，plugin 不會填入模型。

## 選擇目前 session 的 preset

`/pstack:preset` 會開啟選單，`/pstack:preset cheap` 則直接切換。兩者都不會呼叫模型。

- 只影響目前的 session，重新啟動後仍然有效。其他 session 和預設值都不變。
- 切換後才啟動的子代理會使用新的 preset。已經在執行的子代理會保留原本的模型和備援。
- 不會改變主 session 的模型，請照平常的方式在 OpenCode 裡切換。
- 選單只在終端機介面顯示。使用其他介面時，請直接輸入名稱。

舊版的 `pstack-models.md` 在 `opencode2-pstack.jsonc` 建立之前仍然有效。`/pstack:setup-pstack` 會把裡面的角色移到 preset。

## 在側邊欄查看狀態

在終端機介面中，session 的側邊欄有一個 `pstack` 區塊。每個角色各有一種顏色，取自你的主題。它每兩秒向 server 讀取一次狀態，不會呼叫模型。

| 內容 | 意思 |
| --- | --- |
| `● in use` | 這個 session 已載入 pstack 的指示。`○ not used yet` 表示還沒用過任何 pstack 指令、skill 或代理。`✗ error` 表示 server 上的 plugin 沒有回應，原因會顯示在下方 |
| `Preset` | 這個 session 使用的 preset；與預設值不同時，也會列出預設值。點一下可以切換 |
| `Mode` | 只在 session 是 coordinator，或專案正在執行 noodle 模式時顯示 |
| `!` | 模型設定檔的問題，例如你沒有的模型或推理等級 |
| `Roles` | 列出 preset 的每個角色。有子代理在執行某個角色時，下方會列出它的任務：正在做什麼，以及目前使用的模型和推理等級。換到備援後，顯示的就是備援模型。`+1 backup` 是剩下的備援數量。點任務可以打開它的 session |

在 pstack 的 session 中，代理每次呼叫 `subagent` 都會註明角色，面板就依此分類。沒有註明時，如果只有一個角色從同一個模型開始，就採用那個角色。都無法判斷時，任務會列在角色之後，以代理的名稱為標題。

點標題可以收合。終端機太窄時，以及在子代理的 session 中，OpenCode 不會顯示側邊欄。

## 換到備援模型的方式

每一步的判斷請見[流程圖](./how-it-works.md#模型失敗時)。

- 備援請選不同供應商的模型。同一家的模型可能共用額度，額度用完時備援也會失敗。
- 登入、額度或請求錯誤會立刻切換。限流、伺服器錯誤或斷線會先試最多 3 次，備援鏈較長時次數較少。
- 同一個 session 會從失敗的那一步繼續，已執行的工具不會重跑。
- 主 session 會收到通知，列出前後兩個模型和原因。
- 使用者取消、內容過濾拒答時不會切換。TLS 憑證錯誤也不會，因為 OpenCode 不會把它交給 plugin 處理。
- 如果其他 plugin（例如 oh-my-opencode-slim）已經換過模型，就不再介入。
