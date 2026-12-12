# GitHub Actions 盤點與修復提案（2026-12-12）

> Muse GitHub App 無 workflow 檔案寫入權限（push `.github/workflows/*` 回 403
> `Resource not accessible by integration`），故本 PR 以文件提案交付；
> 下列 workflow 修改需由 DingJun 在 GitHub 網頁或本機套用（逐檔 diff 摘要如下，
> 完整修復版 YAML 已在本機驗證 `yaml.safe_load` 通過）。

## 盤點範圍
- `.github/workflows/` 共 42 個 workflow 全數讀取；root `package.json` scripts
  與子包（learning-center / ftg-tours-website / oa-swarm / omninote-unified /
  omninote-web / oa-framework）scripts 對照：workflow 引用的 script 皆存在，
  無「呼叫不存在的 npm script」。
- lockfile：PR #397（91b89bb）後 PR checks 全綠（以 PR #373/#364 check runs
  實查：28/29 checks success/skipped、0 failure，含 SonarCloud Code Analysis、
  GitGuardian、quality-gate、CI Green Gate）。
- Continue agent：`continuedev` / `.continue` 引用 0（僅 continue-on-error 與
  程式識別字）。已下架 Continue 無殘留。
- Code scanning：無 CodeQL / upload-sarif workflow；SonarCloud Automatic
  Analysis（GitHub App）與 GitGuardian 皆 success，無私有 Code Scanning
  授權阻塞。
- Windows 專用路徑：`tests/` 內 `C:\` 引用 0；workflow 內無 win32/PowerShell。
  （`scripts/omni-dreams.mjs` 等非 CI 路徑有本機 Obsidian 路徑，不影響 Actions。）

## 已定位根因與修復（待套用 workflow YAML）

1. **deploy-bilingual.yml（Deploy Bilingual Translator）**
   - 根因：`webfactory/ssh-agent` 將 `VPS_SSH_KEY` 載入 agent、不寫
     `~/.ssh/deploy_key`，但三處 ssh 仍指定 `-i ~/.ssh/deploy_key`
     （與 deploy-oracle.yml #179 已修的同一根因）；檔案另有 UTF-8 BOM；
     無 ConnectTimeout、無 secret preflight，失敗訊息不可診斷；
     translator 健康檢查打公網 IP:8788，防火牆未開即假陰性。
   - 修復：移除 BOM 與 `-i ~/.ssh/deploy_key`、加
     `-o UserKnownHostsFile=/dev/null -o ConnectTimeout=30`、加 secret
     preflight（缺 `VPS_HOST`/`VPS_SSH_KEY` 直接 `::error` fail-fast，
     不跳過假裝成功）、translator 健康檢查改經 SSH 打 `127.0.0.1:8788`
     （與 STT 8791 一致；服務綁 0.0.0.0，localhost 可達）。

2. **crewai-run.yml（OA-Team 30 Swarm - CrewAI Run）**
   - 根因：`OPENAI_MODEL_NAME: groq/qwen/qwen3.8-27b` 非 Groq 現行模型 ID
     （LiteLLM/Groq 文件列 `qwen/qwen3-32b`、`llama-3.3-70b-versatile` 等，
     無 qwen3.8-27b）；且缺金鑰時 `exit 0` 跳過＝假裝成功。
   - 修復：模型改 `${{ vars.CREWAI_MODEL || 'groq/llama-3.3-70b-versatile' }}`
     （可用 repo variable `CREWAI_MODEL` 覆寫）；缺
     `GROQ_API_KEY`/`CREWAI_API_KEY` 改 `::error` + `exit 1` 如實失敗。
   - 注意：若金鑰尚未設定，套用後 main 上此 job 會如實紅燈直到補金鑰。

3. **lockfile/manifest 不同步的掩蓋點（#397 後應全面 frozen）**
   - `skill-sync.yml`：`pnpm install --frozen-lockfile --prefer-frozen-lockfile
     --no-frozen-lockfile` 三旗標互斥、且 `pnpm@latest` 與 root
     `packageManager: pnpm@12.16.1` 不一致 → 改 `pnpm@12.16.1` +
     `--frozen-lockfile`。
   - `ci.yml`：`pnpm@latest` → `pnpm@12.16.1`。
   - `learning-center-ci.yml`（2 處）、`deploy-ftg-static.yml`：
     `pnpm install` → `pnpm install --frozen-lockfile`。
   - `omninote-unified-ci.yml`、`omninote-web-ci.yml`：移除
     frozen 失敗自動降級 `--no-frozen-lockfile` 的 fallback（lockfile
     同步前暫行措施，#397 後不應再掩蓋 drift）→ 純 `--frozen-lockfile`。

4. **auto-repair.yml**：`workflow_run.workflows` 列 `"OmniCore CI"`，
   但 ci.yml 的 name 是 `5T OmniCore Hyper-Awakened CI/CD Gatekeeper`，
   該觸發永遠不成立 → 改為正確名稱。

## 待金鑰／授權／基礎設施（不得跳過檢查假裝成功，如實標記）
- Bilingual：`VPS_HOST`、`VPS_SSH_KEY`（必要）、`VPS_USER`、`AGENTIC_TWIN_OLLAMA_URL`（選用健康檢查）。
- CrewAI：`GROQ_API_KEY` 或 `CREWAI_API_KEY`；可選 variable `CREWAI_MODEL`。
- 其餘 push-main 部署 workflow 皆需各自金鑰，缺金鑰或 VPS 不可達即應如實失敗
  或維持既有文件化 preflight（deploy-ftg-static / deploy-oracle 的 SSH
  reachable preflight 為 issue #179/#239 已知基礎設施阻塞，job 綠燈但步驟
  跳過——建議 DingJun 裁決是否改為如實失敗）：
  - deploy-oracle / deploy.yml：`VPS_HOST`、`VPS_USER`、`VPS_SSH_KEY`、OCI 系列、Telegram。
  - deploy-cloudflare / deploy-worker / omni-factory：Cloudflare token 系列。
  - build.yml：DockerHub、`ELEVENLABS_*`、`RUNWAY_API_KEY`。
  - skill-sync：`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`（缺時目前 exit 0 跳過，建議比照 CrewAI 改如實標記）。
  - sonar-quality-gate：`SONAR_TOKEN`（缺時 exit 0 跳過；SonarCloud App 本身已 success）。
  - workflow_dispatch 類（oci-launch-vps、vps-*、worker-bootstrap、omnilive-dns、deploy-deerflow）：OCI/SSH/Cloudflare 金鑰，手動觸發時才需要。

## 未動範圍
- PR #373/#372/#366/#364 分支未碰（另一線處理）。
- 未合併任何 PR；本提案 PR 待 DingJun 審核。
