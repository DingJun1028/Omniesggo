# JunAiKey 萬能系統整合指南

## 📦 已建立的文件結構

```
Omniesggo/
├── packages/ui/src/
│   ├── tokens/
│   │   └── design-tokens.ts          # 設計 Token（色彩、字體、間距、陰影）
│   ├── styles/
│   │   └── tailwind-preset.ts        # Tailwind 配置擴展
│   └── components/
│       ├── Button.tsx                # 按鈕組件（4 種變體、3 種尺寸）
│       ├── Input.tsx                 # 輸入框、Textarea、Select
│       ├── Card.tsx                  # 卡片（3 種變體）
│       ├── Alert.tsx                 # 警告提示（4 種變體）
│       ├── Chip.tsx                  # 標籤組件
│       └── index.ts                  # 組件導出
├── apps/junaikey-dashboard/
│   ├── src/
│   │   ├── pages/
│   │   │   └── Dashboard.tsx         # 主儀表板頁面
│   │   ├── components/               # 專用組件
│   │   ├── hooks/                    # React Hooks
│   │   └── lib/                      # 工具函數
│   ├── package.json
│   └── tailwind.config.ts
└── docs/
    └── junaikey-integration.md       # 本文件
```

---

## 🎨 設計系統規範（Clean SaaS Monochrome）

### 色彩系統
| Token | Value | Usage |
|-------|-------|-------|
| `--color-primary` | `#0A1A3F` | 主色調、品牌識別 |
| `--color-secondary` | `#6B7280` | 次要元素、邊框 |
| `--color-success` | `#10B981` | 成功狀態、正向指標 |
| `--color-warning` | `#F59E0B` | 警告提示 |
| `--color-error` | `#EF4444` | 錯誤狀態 |
| `--color-info` | `#3B82F6` | 資訊提示 |

### 字體層級
- **Display**: 32px / 40px (font-weight: 700)
- **Title Large**: 24px / 32px (600)
- **Title Medium**: 20px / 28px (600)
- **Body Large**: 18px / 28px (400)
- **Body Medium**: 16px / 24px (400)
- **Body Small**: 14px / 20px (400)
- **Label Large**: 14px / 20px (500)
- **Label Medium**: 12px / 16px (500)
- **Label Small**: 11px / 16px (500)

### 間距系統
基於 4px 網格：`4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80`

### 圓角半徑
- **Small**: 4px
- **Medium**: 8px
- **Large**: 12px
- **Full**: 9999px (Pills/Chips)

### 陰影層級
- **Shadow Small**: `0 1px 2px rgba(0,0,0,0.05)`
- **Shadow Medium**: `0 4px 6px -1px rgba(0,0,0,0.1)`
- **Shadow Large**: `0 10px 15px -3px rgba(0,0,0,0.1)`
- **Shadow Hover**: `0 20px 25px -5px rgba(0,0,0,0.1)`

---

## 🔧 安裝步驟

### 1. 安裝依賴
```bash
cd /root/repos/Omniesggo
pnpm install
```

### 2. 啟動 JunAiKey Dashboard
```bash
cd apps/junaikey-dashboard
pnpm dev
```

訪問 `http://localhost:3000` 查看儀表板。

### 3. 在現有專案中使用設計系統

在任意 Omniesggo 應用程式中引入設計系統：

```tsx
// tailwind.config.ts
import type { Config } from 'tailwindcss';
import { junaikeyPreset } from '@esggo/ui/styles/tailwind-preset';

const config: Config = {
  presets: [junaikeyPreset],
  // ...其他配置
};
```

```tsx
// 使用組件
import { Button, Card, Alert } from '@esggo/ui/components';

function MyComponent() {
  return (
    <Card variant="elevated">
      <Alert title="歡迎" description="JunAiKey 設計系統已就緒" />
      <Button variant="primary">開始使用</Button>
    </Card>
  );
}
```

---

## 🏛️ 12 大萬能模組對照表

| 模組 | 功能 | 儀表板狀態 |
|------|------|-----------|
| **OmniPerception** | 感知層（視覺、語音、感測器） | 👁️ 負載 78% |
| **OmniCognition** | 認知層（推理、決策） | 🧠 負載 65% |
| **OmniAction** | 行動層（執行、控制） | 🎯 負載 42% |
| **OmniEmotion** | 情感層（情緒識別、共鳴） | 💫 負載 89% ⚠️ |
| **OmniLearning** | 學習層（強化學習、微調） | 📚 負載 34% |
| **OmniMemory** | 記憶層（向量資料庫、CRDT） | 💾 負載 56% |
| **OmniComm** | 溝通層（NLP、多語言） | 💬 負載 71% |
| **OmniCoord** | 協調層（多代理協作） | 🔗 負載 95% ❌ |
| **OmniAdapt** | 適應層（動態調整） | 🔄 負載 23% |
| **OmniCreate** | 創造層（生成式 AI） | ✨ 負載 48% |
| **OmniGovern** | 治理層（5T Protocol、稽核） | ⚖️ 負載 61% |
| **OmniEvolve** | 進化層（自我迭代） | 🦋 離線 |

---

## 📊 儀表板功能清單

### 總覽頁面
- ✅ Trust Score 即時監控
- ✅ 活躍代理數量
- ✅ 任務成功率
- ✅ 平均回應時間
- ✅ 12 大萬能模組健康狀態
- ✅ 最近活動日誌

### 模組詳情頁面（待實作）
- [ ] 單一模組深度指標
- [ ] 歷史趨勢圖表
- [ ] 警報閾值設定
- [ ] 模組間依賴關係圖

### 代理網絡頁面（待實作）
- [ ] 代理列表與篩選
- [ ] 個別代理詳細資訊
- [ ] 代理任務分配
- [ ] Hive Award 分發記錄

---

## 🔐 與 Omniesggo 核心整合點

### 1. TypeBox 契約驗證
```typescript
import { Type } from '@sinclair/typebox';

export const TrustLabelSchema = Type.Object({
  trustScore: Type.Number({ minimum: 0, maximum: 1 }),
  trustGate: Type.Boolean(),
  entropy: Type.Number(),
});

export type TrustLabel = Static<typeof TrustLabelSchema>;
```

### 2. Supabase 資料層
```sql
-- 新增 JunAiKey 相關資料表
CREATE TABLE junaikey_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  timestamp TIMESTAMPTZ DEFAULT NOW(),
  module_id TEXT NOT NULL,
  load_percentage NUMERIC(5,2),
  status TEXT CHECK (status IN ('active', 'warning', 'error', 'inactive')),
  metadata JSONB
);
```

### 3. MCP Gateway 端點
```typescript
// apps/mcp-gateway/src/routes/junaikey.ts
router.get('/metrics', async (c) => {
  const metrics = await db.query.junaikey_metrics.findMany();
  return c.json({ success: true, data: metrics });
});
```

---

## 🚀 下一步行動

### 立即可做
1. ✅ 設計系統已就緒 → 啟動開發伺服器測試
2. ✅ 儀表板 UI 已完成 → 連接真實 API
3. ⏳ 安裝 monorepo 依賴 (`pnpm install`)

### 短期目標（1-2 週）
- [ ] 連接 Supabase 即時資料庫
- [ ] 實作 WebSocket 推送（模組狀態更新）
- [ ] 新增模組詳情頁面
- [ ] E2E 測試覆蓋率 ≥ 80%

### 中期目標（1 個月）
- [ ] 整合 Ollama 本機 AI（qwen2.5:14b）
- [ ] 實現 Block-CRDT 離線同步
- [ ] 5T Protocol 治理面板
- [ ] 多租戶支援（RLS 政策）

---

## 📝 參考文件

- [OMNIBOOK.md](./vault-canon/OMNIBOOK.md) - Omniesggo 萬能聖典
- [12 大萬能 OMNI-CANON.pdf](../attachments/uploads/12 大萬能 OMNI-CANON.pdf) - 12 大萬能模組詳解
- [共鳴聖典.pdf](../attachments/uploads/共鳴聖典.pdf) - 共鳴協議規範
- [JunAiKey 萬能系統 building.pdf](../attachments/uploads/JunAiKey 萬能系統 building.pdf) - 系統架構藍圖

---

**版本**: v1.0.0  
**最後更新**: 2026-12-07  
**維護者**: DingJun + JunAiKey Agent Collective