# [swarm-health] OA-Team 30 蜂群健康檢查報告

- 檢查時間：2026-12-13 22:00（Asia/Taipei, CST）
- 檢查執行：Hermes Agent 排程（cron，無人在席）
- 檢查對象：`C:\Project\esggo\oa-team-crewai`（`crew.jsonc`、`main.py`、本機端口）
- 分支：`feat/junaikey-backend-flag`（HEAD `86e9d1304`，2026-11-24）
- 整體狀態：⚠️ DEGRADED — 定義層通過，運行層阻塞

## 檢查項目 1：Hermes proxy 是否監聽 8645

**狀態：❌ DOWN（未監聽）**

證據：

- `netstat -ano` → 監聽行程僅 PID 37696：`0.0.0.0:8644`、`127.0.0.1:8642`、`[::]:8644`；**無 8645**
- `curl -s -m 3 http://127.0.0.1:8645/` → HTTP 000（exit 7，連線被拒）
- PID 37696 = `python.exe -m hermes_cli.main --profile default gateway run --quiet`（Hermes gateway 常駐；`gateway_state.json` 記錄 `gateway_state: running`）
- 端口實際對應：8642 綁 `127.0.0.1`、8644 綁 `0.0.0.0`／`[::]`，皆為同一 gateway 程序

結論：Hermes gateway 本體在運行，但其監聽埠為 8642／8644；8645 未開。這是「proxy/broker 埠未啟動或設定不符」，不是 Hermes 程序死亡。

## 檢查項目 2：crew.jsonc 結構（30 agents / 5 tasks）

**狀態：✅ 結構通過**

證據：剔除 `//` 註解與行尾逗號後以 JSON 解析 `crew.jsonc`（1926 bytes，2026-09-24）

- `name`：`oa_team_30_swarm`
- `agents`：30 個 — `sage_01–06`、`rune_07–12`、`wing_13–18`、`forge_19–24`、`verify_25–30`（五陣列各 6）
- `tasks`：5 個 — `extract_essence` → `forge_contract` → `dispatch_swarm` → `entropy_forge` → `verify_5t`
- `process`：`sequential`；`verbose`：`true`
- 所有 `task.agent` 引用均可解析，**缺失 0 項**

## 檢查項目 3：運行層 — 蜂群能否組裝與啟動（`main.py --check`）

**狀態：❌ BLOCKED**

證據：

- `.venv/Scripts/python.exe main.py --check` → **exit 1**
  `File "...\main.py", line 25, in <module>` / `from crewai.project import load_crew`
  `ImportError: cannot import name 'load_crew' from 'crewai.project'`
- 已安裝 `crewai` **1.6.1**（`.venv`）；`pyproject.toml` 與 `uv.lock` 均鎖定 `crewai[litellm]==1.15.33` → 與鎖檔不符
- `litellm` 未安裝（`crewai[litellm]` 依賴未滿足）
- `.venv_crew` 解譯器啟動即失敗：指向缺失的 `.../hermes/tools/python-3.14.7.../python.exe`
- `/c/Project/esggo/.venv` 亦無 `crewai`

結論：`crew.jsonc` 定義完整，但主要載入 API 在已安裝版本中不存在 → 蜂群無法組裝、任務無法派發。此項阻塞獨立於 8645 埠。

## 5T 聲明

| 原則 | 落實方式 |
|---|---|
| Traceable | 檢查對象、指令、檔案路徑與 commit `86e9d1304` 可回溯 |
| Trackable | 項目 1–3 逐一記錄狀態與證據，輸出留存於 `swarm-health-2026-12-13.log` |
| Tangible | 結構驗證用真實 JSON 解析；運行層用 `--check` 實際執行（exit 1） |
| Transparent | 所有狀態與錯誤字串直接取自工具輸出，未推測、未改寫 |
| Trustworthy | 埠以 `netstat` 實測、版本以套件查詢為準；未修改任何運行中服務或程式碼 |

## 建議（依序）

1. 確認 8645 的負責元件與啟動方式（本機或 VPS），並在 gateway 設定中對應 8645；若 8645 非預期埠，更正檢查基準。
2. 對齊環境：`uv sync` 至 `uv.lock`（crewai 1.15.33 + litellm），或將 `main.py` 改為 1.6.1 可用的載入 API。
3. 修復 `.venv_crew` 的 interpreter 路徑（指向現存 python），或移除該環境以免誤用。
4. 完成上述後重跑本檢查，預期項目 1 與項目 3 轉為通過。

## 狀態摘要

| 檢查 | 結果 |
|---|---|
| 1. Hermes proxy / 8645 監聽 | ❌ DOWN |
| 2. crew.jsonc 30 agents / 5 tasks | ✅ PASS |
| 3. 運行層（`main.py --check`） | ❌ BLOCKED（ImportError，crewai 1.6.1 vs 鎖定 1.15.33） |
| 整體 | ⚠️ DEGRADED（定義層 OK / 運行層阻塞） |

標籤：`[swarm-health]`
