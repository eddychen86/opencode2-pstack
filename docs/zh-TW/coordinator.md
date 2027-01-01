# 主管代理

[English](../en/coordinator.md) · [所有文件](../../README.zh-TW.md#文件)

目標包含好幾項工作時，用 `/pstack:coordinator <目標>` 把 session 變成只負責派工的主管。它會拆解目標、為每項工作建立 worktree 並啟動開發代理、安排驗證每個 PR，再回報每項工作的狀態。只有一個小改動時，用 `/pstack:poteto-mode` 比較快，也比較省。

- 主管不能改檔案、commit、push、開 PR 或合併。它的 shell 只能執行查詢指令、`git fetch`、`git worktree add`，以及更改 issue 的標籤和狀態。其他指令由 plugin 擋下，不依賴模型自律。開發代理的權限不受影響。
- PR 由你合併，或請另一個 session 合併。`/pstack:review` 會列出這些 PR。
- 決策記錄在 `~/.local/share/opencode2-pstack/<專案>/<session>/decisions.tsv`。代理只能新增，不能修改。壓縮對話或重啟後，主管會從這裡接續。
- `/pstack:coordinator off` 換回原本的代理和模型。
