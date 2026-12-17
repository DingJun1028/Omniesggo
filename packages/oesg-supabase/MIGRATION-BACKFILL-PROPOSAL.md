# oesg 5 表 migration 補回提案（2026-12-18，待逐項核准，未套用）

## 現況（唯讀查證）
- `packages/oesg-supabase/src/sinks.ts`（Omniesggo main `2847452`）宣稱表結構對應
  migration `oesg_pulse_report_tables`（RLS 僅 service_role），並提及
  `oesg_audit_verdicts_table` / `oesg_exchange_lots_table` / `oesg_dao_actions_table`；
  上述 migration 檔不在 repo（`db/migrations/` 僅 001、universal_notes、skill_sync），
  production 是否存在、RLS 是否如宣稱，皆不可驗證。
- 寫入路徑：server-only service key 經 PostgREST insert（`Prefer: return=minimal`）；
  `apps/mcp-gateway/src/sll.ts` 以 service key 唯讀 `oesg_pulse_ticks` 指定欄位。
- 既有 Supabase 連接器（custom.supabase）為 bearer-only，PostgREST 回 401
  「No API key found」（缺 apikey header），無法唯讀確認 production 表/RLS；
  本提案未讀任何資料列、未改 production。

## 5 表與程式碼推定欄位（僅供對照，非 production 事實）
| 表 | sink 寫入欄位（sinks.ts） |
|---|---|
| `oesg_pulse_ticks` | tick_uuid, org_id, period_start, period_end, total_kgco2e, verified, attestation_hash, payload（sll.ts 另讀 created_at） |
| `oesg_reports` | report_uuid, org_id, period_start, period_end, tick_count, total_kgco2e, verified, attestation_hash, scope_shares, top_emission, payload |
| `oesg_audit_verdicts` | verdict_uuid, report_uuid, org_id, period_start, period_end, verdict, findings, attestation_hash, payload |
| `oesg_exchange_lots` | lot_uuid, verdict_uuid, report_uuid, org_id, period_start, period_end, kgco2e, status, attestation_hash, payload |
| `oesg_dao_actions` | action_uuid, lot_uuid, verdict_uuid, report_uuid, org_id, to_org_id, action, kg_co2e, period_start, period_end, attestation_hash, payload |

型別/主鍵/唯一鍵/索引/預設值皆未知，不得以推定值直接建表掩蓋 drift。

## 補回步驟（每步逐項核准）
1. **唯讀匯出 production schema**（DingJun 親手或核准後執行，只匯結構不匯資料）：
   `supabase db dump --schema public`（或 Dashboard / `pg_dump --schema-only -t 'oesg_*'`），
   另匯 `pg_policies` 中 `oesg_%` 列與 `information_schema.role_table_grants`。
2. **對照**：匯出結果 vs 上表推定欄位 vs sinks/sll 實際讀寫欄位；差異列清單裁決
   （以 production 為準補回，或另開修正 migration）。
3. **補回 repo**：整理為 `db/migrations/<timestamp>_oesg_pulse_report_tables.sql`
   （含建表、索引、RLS），開 PR 不合併；合併逐項核准。
4. **RLS 定版**（若 production 與宣稱不符，另開收緊 migration）：
   5 表 `enable row level security`；不建 anon/authenticated 政策（預設全拒）；
   `revoke all on <表> from anon, authenticated;`
   service_role 依 Supabase 預設 bypass RLS，sink/mcp-gateway 不受影響。
5. **回驗**：anon key 讀寫 5 表應被拒；service key insert 測試列後刪除（需核准）；
   `pg_policies` 無 `qual='true'`。
6. 若 production 根本無此 5 表：裁決是「尚未部署」→ 以推定欄位起草正式 migration
   並在 staging 先驗型別（uuid/text/timestamptz/numeric/jsonb 逐欄定版），再核准套用。

## 風險
- 未補回前，任何人以 anon key 對 production 的實際存取面未知；若表存在且 RLS
  未啟用或政策全開，payload（含 org 排放/稽核資料）可能公開讀寫——優先做第 1 步唯讀確認。
- 本提案不含任何密鑰值；service key 名稱僅 `SUPABASE_SERVICE_ROLE_KEY`（環境注入）。
