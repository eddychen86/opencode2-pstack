# 自動防再犯

[English](../en/repeated-mistakes.md) · [所有文件](../../README.zh-TW.md#文件)

代理會模仿 repo 裡現有的寫法，連錯誤也照抄。標題是 `fix:` 的 PR 通過[驗證](./merge-gate.md)後，plugin 會在背景做這些事：

1. 只能讀取的 `pstack:mistake-scout` 說明這個錯誤是什麼，並搜尋整個 repo。它回報的每一處都附檔案和行號，plugin 會確認那一行真的存在。
2. 結果寫進 `~/.local/share/opencode2-pstack/<專案>/mistakes.tsv`，換 session 也會繼續累計。這次的 bug 算一次。你糾正代理時，它也應該記進去，但這一項沒有程式強制。
3. 累計兩次以上，就由開發代理在 `prevent/` 分支另開一個 PR，修好其他位置，並加上最有效的防護，依序考慮架構、型別、lint、測試，最後才是文件。它要證明防護在舊程式碼上會失敗。
4. 要不要合併由你決定，代理必須等你用 `/pstack:approve` 核准。你關閉這個 PR 後，plugin 不會再提出同樣的防護。

每個專案同時只有一個待審的防護 PR，其他的先排隊。修 bug 的 PR 還沒合併時，防護 PR 會疊在它上面。是不是同一種錯誤由模型判斷，所以請看一下 PR 裡列出的位置。每次修 bug 會多一個代理，開防護 PR 則再多兩個。

設定和[合併關卡](./merge-gate.md)寫在同樣的兩個檔案：

```jsonc
{
  "prevention": {
    "afterBugFix": "pr", // "record" 只搜尋和記錄，"off" 完全關閉
    "weeklyScan": false // true：每週另外看一次新的 commit 和審查意見
  }
}
```

每週檢查只在 OpenCode 開著這個專案時執行，沒有新的 commit 就不會執行。
