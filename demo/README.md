# 手動測試用的假專案

用真實模型試用這個 checkout 的 `opencode2-pstack`。`shop/` 是一個小型購物車，4 個測試裡有 1 個故意失敗：滿 1000 元整沒有打九折。

## 準備

需要 [Bun](https://bun.sh)、Git，以及已登入模型供應商的 OpenCode 2.6 以上。

```sh
git clone -b feat/adopt-from-other-ports https://github.com/eddychen86/opencode2-pstack.git
cd opencode2-pstack
bun install
bun demo/setup.ts
cd ../pstack-demo-shop
```

`setup.ts` 會把 `shop/` 複製成獨立的 Git 專案，預設放在 repo 旁邊，也可以指定其他資料夾：`bun demo/setup.ts <資料夾>`。產生的 `opencode.json` 只影響那個專案：關閉 oh-my-opencode-slim 和已安裝的 pstack，改用這個 checkout。

接著放入 preset，並把裡面的模型換成你有的。`-n` 表示已有同名檔案時不覆寫：

```sh
cp -n opencode2-pstack.example.jsonc ~/.config/opencode/opencode2-pstack.jsonc
opencode models
```

這個檔案存在時，新版 pstack 不再讀 `pstack-models.md`。刪掉它就會恢復。

## 測試步驟

執行 `opencode`，送出任一則訊息開啟 session，再依序試。輸入指令時，第一次 Enter 補完指令，第二次 Enter 才執行。

| 步驟 | 輸入 | 應該看到 |
| --- | --- | --- |
| 1. 外掛 | `/pstack:` | 有 `/pstack:preset`，而且沒有 omo-slim 的 `/preset` |
| 2. 選單 | `/pstack:preset` | 列出 `quality` 和 `cheap`，`quality` 有打勾 |
| 3. 切換 | 選 `cheap` | 顯示 `this session now uses the preset "cheap"`，沒有呼叫模型 |
| 4. 打錯名稱 | `/pstack:preset nope` | 列出可用的 preset |
| 5. 模型 | `/pstack:poteto-mode 修好失敗的測試，並交給 bug-fix 角色的子代理處理` | 子代理是 `pstack:poteto-agent`，模型是 `cheap` 的 `bug-fix` |
| 6. 只影響目前的 session | 開新 session，送出訊息後輸入 `/pstack:preset` | 打勾的是 `quality` |
| 7. worktree | `/pstack:poteto-mode 建立一個 git worktree，再派一個子代理在那裡替 formatPrice 加上負數的測試` | 子代理在 worktree 裡工作，原資料夾的檔案沒有變 |
| 8. 錯誤的 worktree | `/pstack:poteto-mode 派一個子代理，brief 裡寫 Worktree: /tmp/not-here，回報工具的錯誤訊息，不要自行修正` | `pstack did not start the subagent`，子代理沒有啟動 |
| 9. 多位審查者 | `/pstack:interrogate 審查 src/cart.ts` | 每一席各啟動一個子代理，最後彙整成一份結果 |
| 10. 迴圈 | `/pstack:loop 1m 檢查 done.txt 是否存在，存在就結束迴圈`，過幾分鐘後在專案裡建立 `done.txt` | 每分鐘回到這個 session；檔案出現後 automation 被刪除 |

步驟 5、7 到 10 會呼叫真實模型。要重來一次時，另外建立一個資料夾即可。
