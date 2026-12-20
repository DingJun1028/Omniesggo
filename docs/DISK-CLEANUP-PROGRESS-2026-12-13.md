# 磁碟清理進度報告（2026-12-13）

> 5T: source_origin=disk-cleanup-progress

## 結果摘要

| 項目 | 清理前 | 清理後（2026-12-13 批次完成；2026-12-21 最終驗證 Free 89.22 GB，見文末） |
|---|---|---|
| C: Free | 3.42 GB | **156.57 GB** |
| C: Used | 471.73 GB | 約 318.5 GB |

## 硬碟被什麼吃掉（du64 實測 on-disk）

| 項目 | 大小 | 處置 |
|---|---|---|
| Docker `docker_data.vhdx` | 134.15 GB | 已刪（內部檔案系統已滿，daemon 無法開機自清；下次啟動 Docker 自動重建**空的**磁碟——此 vhdx 含本機容器與映像資料，刪除即重置本機 Docker 資料、自動重建不會還原，屬資料遺失而非快取清理；重演前務必先備份 volumes/映像，見 Docker backup and restore guide） |
| `AppData\Local\hermes` | 31.14 GB | `state.db` 8.68GB 使用中保留；`state.db.pre-update-emergency-*.partial` 4.89GB 已刪；`venv.stale.*` 0.53GB 已刪；`cache\pnpm` 1.07GB、`cache\uv` 0.79GB、tools 舊版清理中 |
| `C:\Project\_verify_*`、`_oatwins1207_nm2_trash`、`_ci_logs` | 邏輯 >130GB（多為 pnpm 硬連結，實體遠小於此） | `_ci_logs` 已刪；`nm2_trash`、`_verify_cf908`、`_verify_pr890` 已刪；其餘批次刪中，刪後 `pnpm store prune` 回收 store 實體 |
| `C:\c`（worktrees） | 13.42 GB | `esggo-wt1`、`wt-pr1173-rebase`、`C:\tmp\esggo-main`、`wt-pnpmfix` 在刪除批次；`wt-merge-main` 已移除 |
| `AppData\Roaming` | 17.25 GB | 保留（應用程式資料） |
| `AppData\Local\Programs` | 10.53 GB | 保留（使用者安裝程式） |
| `iCloudDrive` | 6.97 GB on-disk | 保留（雲端資料夾，多為佔位） |
| `Documents` | 6.26 GB | 保留 |
| `Packages` / `.hermes` / `ProgramData` | 4.75 / 1.62 / 0.85 GB | 保留 |
| `pagefile.sys` | 4.78 GB | 危機期間膨脹，Windows 管理 |
| `C:\` 根目錄雜項（oa/go/Go_old/opt…） | 各 <0.4 GB | `Go_old`（舊 Go SDK）已刪 |

## 大型影片與 iCloud

- 盤點 >20MB 影音 195 檔（邏輯 96GB），但多數已是 iCloud/OneDrive 佔位（實佔 0）；真正本機實佔約 10GB。
- OneDrive `Pictures\相機相簿` 三支 WIN 影片（1.206 / 1.993 / 4.159GB）已於 OneDrive 網頁搜尋驗證雲端存在。
- **iCloud Photos 遷移驗證失敗**：Windows 版 iCloud 上傳初始化因檔案鎖定失敗，產生無母本的假佔位（以 `server_items` 資料庫比對確認無伺服器記錄；對照組既有照片則有記錄）。本次檔案鎖定失敗下，移動到 iCloud 改用 iCloud.com 網頁、iPhone 或 Mac 完成；此為本次故障的因應，不代表 Windows 資料夾複製普遍不可用（Apple 文件記載以檔案總管拖入 iCloud Photos 為 iCloud for Windows 支援的上傳路徑），待鎖定問題排除後可再驗證。
- 試點影片 `WIN_20261116_22_44_49_Pro.mp4` 在發現假佔位時來源已被刪，改由 OneDrive 雲端下載救回並驗證 SHA256 與原檔一致（`d13b7a203f80...e63`），已放回原路徑。壞佔位已清除。
- WIN 三支影片本機副本仍為實體（`attrib +U` 已下達，provider 未收回）；在 Explorer 右鍵「Free up space」即可收回 7.36GB，雲端副本不受影響。
- 既有 iCloud 照片本機實體已收回：`IMG_3996.MOV` 2.125GB、`IMG_2308.MOV`、`IMG_8249.MOV` 等已轉佔位。

## 其他清理

- 快取：`pnpm store prune`（1.95GB）、npm cache clean、pip cache（pip 未在 PATH，僅記錄）。
- `C:\Go_old`（舊 Go SDK）、`wt-merge-main`（10/27 舊 main checkout，乾淨）已刪。
- 有未提交修改的 worktree 先存 patch 再議刪除：
  - `C:\c\Project\esggo-pr8` 差異 → `iCloudDrive\Cleanup-Patches\esggo-pr8-dirty-2026-12-13.patch`
  - `C:\c\Project\esggo\wt-fix-aistation-body` 差異 → `iCloudDrive\Cleanup-Patches\wt-fix-aistation-body-dirty-2026-12-13.patch`
- Friday AI Desktop `spawn UNKNOWN` 錯誤與磁碟滿高度相關，空間釋放後已重啟。

## 進行中 / 待辦

- [x] 批次刪除 `_verify_*` 過期副本與註冊 worktrees，完後 `pnpm store prune`（1.26GB）
- [x] Hermes cache/tools 舊版清理
- [x] WIN 三支影片收回本機 7.36GB（登入同步完成後自動收回，phys=0 實測）
- [ ] 確認 Friday AI 重啟後無錯誤對話框
- [x] `esggo-pr8`、`wt-fix-aistation-body` 已移除（patch 已備份至 iCloudDrive，排除 `.env`）

## 更新（2026-12-13 續）

- Free 152.76GB、Used 328GB（持續下降中）
- `Go_old`（0.37GB 舊 Go SDK）已刪；`C:\go` go1.27 為現行版
- `wt-merge-main`（10/27 舊 main worktree，乾淨）經 `git worktree remove --force` 移除並 prune
- Dirty worktree 差異已存 patch：`iCloudDrive\Cleanup-Patches\esggo-pr8-dirty-2026-12-13.patch`（20KB）、`wt-fix-aistation-body-dirty-2026-12-13.patch`（57KB），原 worktree 保留
- Hermes：`state.db.pre-update-emergency-*.partial` 4.89GB 已刪（12/9 緊急備份，系統其後正常運行）；`hermes-agent\venv.stale.*` 0.53GB 已刪；`cache\pnpm`/`cache\uv` 與 tools 舊版排隊清（等批次刪除完成自動續跑）
- Friday AI Desktop：空間釋放後重啟，程序自 01:18 正常運行（舊錯誤對話框程序已結束）
- WIN 三支影片本機仍為實體（attrib +U 已下達，provider 未收回）；Explorer 右鍵「Free up space」為確定路徑

## 最終結果（2026-12-13 批次完成）

- 批次刪除完成：`_oatwins1207_nm2_trash`、`_verify_cf908`、`_verify_pr890`、`_verify_cf`、`_verify_5tb` 及小型 `_verify_*` 已刪；註冊 worktrees `_verify_oatwins1006`、`_verify_oatwins1207`、`_verify_oatwins_zod`、`_verify_rg`、`esggo-wt1`、`wt-pr1173-rebase`、`C:\tmp\esggo-main`、`wt-pnpmfix` 已移除並 prune（esggo worktree list 僅剩主 clone、本報告分支工作樹、`wt-fix-aistation-body` 與 `esggo-pr8`（dirty 已存 patch）、`.worktrees/t_34bbb3ce`、`esggo-wt-ftgsync`）。
- `pnpm store prune`（刪除過期副本後執行）：Removed 27,807 files（1.26 GB）、245 packages。
- Hermes：`cache\pnpm`、`cache\uv`、`cache\pruned/spillover/web/browser` 已清；tools 舊版已刪（cua-driver 0.21、llamacpp-vulkan 11671/11370、chromium-1208、git 2.53、python 3.14.7、npm 12.0.2、node 26.7.0、`.staging-yvicc6j9`，以 `tools\facts.json` 現行版本為準）；`backups` 1.5GB zip、`profiles`、`skills`、`state.db`（使用中）保留。
- 磁碟：Free **156.57GB**（2026-12-13 finalize 腳本 END 實測），總容量 475.14GB。
- 待使用者手動：Explorer 右鍵 WIN 三支檔案「Free up space」收回本機 7.36GB（雲端副本已驗證存在）；確認 Friday AI 無錯誤對話框。

## 驗證方法備註

- 大小：Sysinternals `du64 -c`（on-disk）、`GetCompressedFileSizeW` 實體大小（區分佔位 vs 實體）
- pnpm 硬連結：`fsutil hardlink list`
- iCloud 上傳：iCloudPhotos `client.db` 的 `server_items`（filename + orig_size）— 佔位檔本身**不是**上傳完成證明
- OneDrive 雲端存在：OneDrive 網頁搜尋結果（`Pictures/相機相簿` 路徑）

## 補充（2026-12-13 收尾）

- Dirty worktrees 已刪：`esggo-pr8` 與 `wt-fix-aistation-body` 的未提交差異先以二進位正確的 patch 保存（排除 `apps/universal-translator/.env` 機密、逆向 `apply --check` 通過）至 `iCloudDrive\Cleanup-Patches\`，再經 `git worktree remove --force` 移除；分支與 commit 保留於共用 repo。
- 第二次 `pnpm store prune`：Removed 26,393 files（1.31 GB）、198 packages。
- `git worktree list`（esggo）僅剩：主 clone、`.worktrees/t_34bbb3ce`、`esggo-main`、`esggo-wt-ftgsync`。
- WIN 影片 OneDrive 收回調查：`attrib +U -P` 與 `CfSetPinState`（`cldapi.dll`）皆成功，但 `CfDehydratePlaceholder` 回 362「雲端檔案提供者未執行」/ 376「不是雲端檔案」；註冊表 `HKCU\Software\Microsoft\OneDrive\Accounts` 無帳號子鍵，判定桌面版 OneDrive 已登出、sync root 未連線。登入桌面版後即可用 Explorer「Free up space」或 `CfDehydratePlaceholder` 收回本機 7.36GB（登入前先勿啟動同步刪除，試點檔案已放回原路徑，登入安全）。
- ✅ 最終驗證（2026-12-21）：使用者登入桌面版 OneDrive 後，同步完成，三支 WIN 影片全數自動收回為雲端佔位（實測 phys=0）；Free 89.22GB（登入初同步下載使 Free 由 156GB 降至 89GB，屬一次性同步）。
- 磁碟：Free **89.22GB**（2026-12-21 最終驗證，總 475.14GB；舊值約 155.9GB 為 2026-12-13 收尾、OneDrive 登入初同步前，已被上行最終驗證取代）。
