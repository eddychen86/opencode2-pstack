# 開發

[English](../en/development.md) · [所有文件](../../README.zh-TW.md#文件)

```sh
bun install
bun run check
```

`check` 會執行型別檢查、單元測試和端到端測試。端到端測試使用隔離的 OpenCode server 和假供應商，不會呼叫真實模型，也不會動到你的設定；它也會打包 plugin，並從本機 registry 安裝來測試。設定 `OPENCODE_BIN` 可測試其他版本的 OpenCode。

端到端測試涵蓋：

| 範圍 | 檢查內容 |
| --- | --- |
| 安裝 | 打包後的 plugin 可以安裝，每個指令都載入自己的 skill |
| 側邊欄 | 終端機會從安裝好的套件畫出 `pstack` 區塊，開始使用 pstack 後狀態會改變 |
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

1. 在 [CHANGELOG.md](../../CHANGELOG.md) 把 `Unreleased` 改成版本和日期，例如 `0.3.0 - 2027-01-05`，並把 `package.json` 改成相同版本。有連字號的版本（例如 `0.4.0-beta`）會發布為預先發行版。
2. 合併到 `main` 後，在 `main` 的 commit 加上 tag（例如 `v0.3.0`）並推送。workflow 會用該段內容建立 GitHub Release；tag 不在 `main` 上或缺少該段時會失敗。
