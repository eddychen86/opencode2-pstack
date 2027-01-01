# 每週報告

[English](../en/weekly-report.md) · [所有文件](../../README.zh-TW.md#文件)

Plugin 可以每週寫一份簡短的 PR 報告，讓你看出成果是否站得住腳。預設關閉。數字來自 `gh` 和 Git，不會呼叫模型。

| 項目 | 代表什麼 |
| --- | --- |
| Merged | 最近七天合併了多少個 PR |
| Merged after a verifier passed them | 其中有多少個通過[合併關卡](./merge-gate.md)的驗證，沒通過的會另外列出 |
| Passed their first verification | 第一次驗證就通過的比例 |
| From the last verdict to the merge, median | 做好的 PR 等你合併的時間（中位數） |
| Reverted within 14 days | 合併後 14 天內被還原的比例。統計的是剛滿 14 天的那一週，並列出被還原的 PR |

在 `~/.config/opencode/opencode2-pstack.jsonc` 開啟，或寫在 `.opencode/opencode2-pstack.jsonc`，只對單一專案開啟：

```jsonc
{
  "report": {
    "weekly": true
  }
}
```

報告放在 `~/.local/share/opencode2-pstack/<專案>/reports/`，內容是英文。`/pstack:review` 會顯示最新一份的位置。

**這些數字是給你看的，不是給代理看的。** Plugin 不會把數字放進任何 session，也不設目標。代理如果以 PR 數量為目標，就會把工作拆成沒有用處的小塊，所以報告只描述發生過的事。

## 限制

- 只在 OpenCode 開著這個專案時產生，而且只支援 GitHub 上的專案。
- 只計算這台電腦上的驗證結果。
- 還原時要寫明是哪個 PR（GitHub 的 **Revert** 按鈕會自動寫）或哪個 commit（`git revert` 會自動寫），才會算進去。
