# 免費層 基礎設施盤點（OA-Team 30 靈魂簽核基準）

> 來源：pasted text #14（資源狀態清單 + 簽核摘要），2026-08-21 收錄。
> 用途：OA-Team 雙蜂隊基礎設施定位與 30/30 靈魂簽核的事實基準。

## 資源清單（真實 OCID）

| 資源 | 狀態 | 真實 OCID |
|---|---|---|
| ARM 實例 A (<VPS_SHAPE> 24GB) | RUNNING, keep-alive active | <RESOURCE_ID> |
| ARM 實例 B (<VPS_SHAPE> 6GB) | RUNNING, keep-alive active* | <RESOURCE_ID> |
| Autonomous Database (ADB) | AVAILABLE | <RESOURCE_ID> |
| Reserved IP | RESERVED | <VPS_HOST> |
| Block Volume | AVAILABLE | <RESOURCE_ID> |
| Load Balancer | ACTIVE | <RESOURCE_ID> |

*註：ARM 實例 B 狀態清單標記 keep-alive active，但分身側（esggo_original 私鑰）實測 SSH 仍 Permission denied。
此項為「使用者側聲稱 active」，未經分身親驗，列為 29/30 誠實缺口。

## 簽核摘要（來源清單原述）

- Soul 30 (QA): Both ARM have keep-alive + crontab
- Soul 06 (Opti-bee): exponential backoff deployed
- Soul 20 (Ops-bee): AMD retry in final phase (poll 21/200)
- Final AMD capacity check in 30s. Deliverable: oracle_always_free_setup.sh fully verified & patched.
- Still active: amd_retry.log background polling.
- Status: 29/30 Souls signed-off | AMD watcher pending.
- Ready to report once AMD flips to success or completes 200 attempts.

## 實測勘誤（分身側 2026-08-21 補註）

- AMD 實例已於第 35 次重試成功 RUNNING（OCID: <RESOURCE_ID>）。
- ARM 實例序列控制台自動化路徑經 8+ 輪實測證實不可行（供應商 代理拒絕所有自動化 key），僅 供應商 網頁終端可注入。
- 最終誠實狀態：資源層 30/30 全齊；驗證層 29/30（ARM 實例 B keepalive 未經分身親驗）。
