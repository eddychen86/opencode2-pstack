# Skills

[English](../en/skills.md) · [所有文件](../../README.zh-TW.md#文件)

## 開始

| 指令 | 用途 |
| --- | --- |
| `/pstack:poteto-mode` | 依任務挑選 playbook，邊做邊驗證 |
| `/pstack:poteto-help` | 回答 pstack 的問題，並推薦適合的 skill |
| `/pstack:setup-pstack` | 設定各角色使用的模型和推理等級 |
| `/pstack:preset` | 選擇目前 session 使用哪一組模型 preset |
| `/pstack:figure-it-out` | 沒有合適的 playbook 時，為大型工作設計一份 |

## 理解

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

## 釐清與設計

| 指令 | 用途 |
| --- | --- |
| `/pstack:sharpen` | 讓任務更深入而非更大，並改寫提示 |
| `/pstack:reframe` | 教你這個想法的專業用語，並據此改寫描述 |
| `/pstack:architect` | 寫程式前先規劃型別、介面和模組 |
| `/pstack:arena` | 同一任務做出多個版本，再合併各自的優點 |

## 測試與審查

| 指令 | 用途 |
| --- | --- |
| `/pstack:interrogate` | 讓多個模型設法找出改動或設計的漏洞 |
| `/pstack:blast-radius` | 實際執行程式，找出改動可能弄壞的其他地方 |
| `/pstack:tdd` | 先寫會失敗的測試，再修改程式 |
| `/pstack:evidence` | 顯示 PR 的狀態、驗證結果和證據位置 |
| `/pstack:review` | 列出等你處理的 PR，以及上次查看之後發生的事，並顯示最新[每週報告](./weekly-report.md)的位置 |
| `/pstack:approve` | 核准改到敏感檔案的 PR |
| `/pstack:skip-gate` | 讓一個 PR 不經驗證就能合併 |
| `/pstack:benchmark-checklist` | 採信效能數據前，先檢查量測是否可靠 |
| `/pstack:create-verification-skill` | 為專案產生 skill，像使用者一樣操作 app 來驗證 |
| `/pstack:maintain-verification-skill` | 讓上述 skill 與 app 保持一致 |
| `/pstack:create-formal-verification-skill` | 為專案產生 skill，對風險最高的程式做形式驗證 |
| `/pstack:maintain-formal-verification-skill` | 讓上述驗證與程式保持一致 |
| `/pstack:statechart` | 檢查 TLA+ 模型或 Lean 4 證明，並畫成圖 |

## 並行與長時間執行

| 指令 | 用途 |
| --- | --- |
| `/pstack:coordinator` | 把這個 session 變成主管，將目標分派給其他代理 |
| `/pstack:noodle-mode` | 自動從 `todos.md`、GitHub、Linear 或 Jira 取得工作，做到 PR 通過驗證（beta） |
| `/pstack:swarm` | 把工作分給多個並行子代理，彙整成一份報告 |
| `/pstack:show-me-your-work` | 逐筆記錄決策和證據，方便事後檢查 |
| `/pstack:loop` | 定時重複執行提示，直到檢查通過 |

## 寫作與清理

| 指令 | 用途 |
| --- | --- |
| `/pstack:unslop` | 去除文字中的 AI 腔 |
| `/pstack:technical-writing` | 依技術寫作標準撰寫或審查文件 |
| `/pstack:no-comments` | 移除不必要的程式註解 |
| `/pstack:no-prose` | 把寫給 agent 的文字規則改成程式、型別、lint 和測試 |
| `/pstack:typescript-best-practices` | 撰寫 TypeScript 時的準則 |
| `/pstack:deslop` | 清理 diff 中的 AI 寫法 |

## 從使用經驗改進

| 指令 | 用途 |
| --- | --- |
| `/pstack:reflect` | 把這次 session 的心得寫回 skills |
| `/pstack:correct` | 找出 agent 在專案中反覆犯的錯，並從根本防止 |
| `/pstack:automate-me` | 依你的工作方式產生個人 skill |

## 操作 app 與自動化

| 指令 | 用途 |
| --- | --- |
| `/pstack:control-ui` | 操作並檢查網頁、IDE 或 Electron 介面 |
| `/pstack:control-cli` | 操作並分析互動式 CLI 或 TUI |
| `/pstack:make-bot-ui` | 建立本機頁面，按鈕可喚醒 agent session |
| `/pstack:setup-benny` | 設定 Benny，用來分類並重現 Slack 的錯誤回報 |
| `/pstack:triage-issue-reports` | Benny 的分類步驟，由自動化執行 |
| `/pstack:reproduce-and-fix-issues` | Benny 的重現步驟，由自動化執行 |

另外有 24 個 `/pstack:principle-` 開頭的指令，例如 `/pstack:principle-fix-root-causes`，其他 skills 需要時會自動載入。各項原則請見[指南](../../vendor/pstack/docs/guide/08-principles.md)。
