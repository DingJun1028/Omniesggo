# JunAiKey Dashboard · 萬能系統控制中心

**Clean SaaS Monochrome Design System v2.1** (Oct 2024)

---

## 🎯 定位

JunAiKey Dashboard 是 Omniesggo 生態系的統一控制介面，提供：

- **Trust Score 監控**：即時顯示各服務的信任分數（R1-R7 規則引擎）
- **API Key 管理**：氣密艙憑證生成、輪替、撤銷
- **審計日誌**：所有操作的不可竄改記錄（Supabase → Audit 站）
- **快速部署**：一鍵觸發 CI/CD 管線（FTG / OmniNote / OESG 五站）

---

## 🏗️ 架構

```
apps/junaikey-dashboard/
├── src/
│   ├── components/     # 儀表板專用組件
│   ├── pages/          # 頁面（Dashboard / Settings / Audit / Deployments）
│   ├── hooks/          # React Hooks（useTrustScore, useApiKeys, useAuditLogs）
│   └── lib/            # API 客戶端（Supabase / MCP Gateway / OCI）
├── public/             # 靜態資源
├── package.json
├── tailwind.config.ts  # 繼承 @esggo/ui preset
└── tsconfig.json
```

---

## 🚀 快速啟動

### 前置條件

```bash
# 安裝 monorepo 依賴
cd /root/repos/Omniesggo
pnpm install

# 啟動開發伺服器
cd apps/junaikey-dashboard
pnpm dev  # → http://localhost:3005
```

### 環境變數（需設定）

```bash
# .env.local
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...
NEXT_PUBLIC_MCP_GATEWAY_URL=http://localhost:8765
OCI_API_KEY=~/.oci/api_key.pem
OCI_API_FINGERPRINT=bc1c688c...
```

---

## 🎨 設計系統整合

### 使用 @esggo/ui 組件

```tsx
import { Button, Card, Alert, Chip } from '@esggo/ui/components';
import { colors, typography } from '@esggo/ui/tokens';

function MyComponent() {
  return (
    <Card className="p-6">
      <Alert variant="info" title="System Ready" />
      <Button variant="primary">Deploy</Button>
      <Chip variant="success">✓ Passed</Chip>
    </Card>
  );
}
```

### 自訂主題擴展

```ts
// tailwind.config.ts
import { junaikeyPreset } from '@esggo/ui/styles/tailwind-preset';

export default {
  presets: [junaikeyPreset],
  theme: {
    extend: {
      colors: {
        // 覆蓋或擴充色彩 token
        brand: {
          50: '#f0f9ff',
          500: '#0ea5e9',
          900: '#0c4a6e',
        },
      },
    },
  },
};
```

---

## 🔐 憑證氣密艙原則

**永不寫入**：
- ❌ 憑證明文不入倉庫
- ❌ 不入對話、知識庫
- ❌ 不 commit `.env` 檔案

**正確做法**：
- ✅ 使用 GitHub Secrets
- ✅ Supabase `vault_secrets`（service_role）
- ✅ VPS `.env.secrets`（權限 600）
- ✅ OneTimeSecret v2 兩段式交接

---

## 📊 頁面清單

| 路徑 | 功能 | 資料來源 |
|---|---|---|
| `/` | 主儀表板（Trust Score、Activity Feed） | Supabase RLS |
| `/settings/api-keys` | API Key 管理 | Supabase vault_secrets |
| `/audit/logs` | 審計日誌查詢 | Supabase audit_logs |
| `/deployments` | 部署歷史與觸發 | GitHub Actions API |
| `/vault/secrets` | 機密管理（僅讀） | MCP Gateway `rag_search` |

---

## 🧪 E2E 測試（Playwright）

```bash
pnpm test:e2e

# 測試項目：
# - 首頁載入（LCP < 2.5s）
# - Trust Score Widget 可見
# - Quick Actions CTA 可點（≥ 44px）
# - 375px 視口零水平捲動
```

---

## 📦 部署

### Docker

```dockerfile
FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm@12.16.1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM node:22-alpine AS runner
USER node
WORKDIR /app
COPY --from=builder /app/apps/junaikey-dashboard/.next .next
COPY --from=builder /app/apps/junaikey-dashboard/public public
COPY --from=builder /app/apps/junaikey-dashboard/package.json .
EXPOSE 3005
CMD ["pnpm", "start"]
```

### VPS 部署腳本

```bash
#!/bin/bash
# vps/deploy-junaikey.sh
set -euo pipefail

cd /opt/omniesggo
git pull origin main
docker compose build junaikey-dashboard
docker compose up -d junaikey-dashboard
```

---

## 🔗 相關文件

- [Omniesggo OMNIBOOK.md](../../docs/vault-canon/OMNIBOOK.md)
- [12 大萬能 OMNI-CANON](../../docs/vault-canon/12 大萬能%20OMNI-CANON.md)
- [5T Protocol](../../docs/vault-canon/5T%20Protocol.md)
- [UI Styleguide HTML](/var/minis/attachments/uploads/Product-UI-Styleguide-Clean-SaaS-Monochrome.html)
- [儀表板設計稿 HTML](/var/minis/attachments/uploads/JunAiKey-儀表板-Clean-SaaS-Monochrome.html)

---

**版本**: 1.0.0  
**最後更新**: 2026-12-07  
**維護者**: DingJun + Omniesggo Agents
