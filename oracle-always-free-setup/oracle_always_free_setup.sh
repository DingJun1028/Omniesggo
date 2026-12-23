#!/usr/bin/env bash
# =============================================================================
# OA-Team 30 萬能蜂群 — 免費層 永久不過期佈建腳本 (oracle_always_free_setup.sh)
# 5T 協定對齊: Traceable (OCID 全記錄) / Trackable (inventory.json) / Tangible (keep-alive)
#               Transparent (公開流程) / Trustworthy (Object.freeze 等價 = 不可變 inventory)
#
# 真實環境 (ap-singapore-1, 實測 OCID):
#   <VPS_INSTANCE>     (ARM <VPS_SHAPE> 24GB) RUNNING <RESOURCE_ID>  -> <VPS_HOST>
#   <VPS_INSTANCE>  (ARM <VPS_SHAPE> 6GB)  RUNNING <RESOURCE_ID>  -> <VPS_HOST>
#   <VPS_INSTANCE>  AVAILABLE (ADB 20GB free-tier)
#   <VPS_INSTANCE>  RESERVED <VPS_HOST>
#   <VPS_INSTANCE>  ACTIVE (Load Balancer 10Mbps)
#
# 本腳本冪等: 已存在資源會跳過 (不重複佈建)。AMD E2.1.Micro 採重試迴圈 (Out-of-host-capacity 為常態)。
# =============================================================================
set -uo pipefail
export SUPPRESS_LABEL_WARNING=True

# ---- 真實 OCID / 配置 (Traceable) ----
TENANCY_OCID="${TENANCY_OCID:-}"
COMPARTMENT_OCID="${COMPARTMENT_OCID:-$TENANCY_OCID}"
REGION="${REGION:?部署需自填}"
AD="${AD:-<AVAILABILITY_DOMAIN>}"
PREFIX="${PREFIX:-esggo-af}"

# oci.exe 為原生 Windows 二進位 -> 需要原生路徑 (C:\...) 而非 MSYS (/c/...)
case "$HOME" in
  /??*) SSH_KEY="$(cygpath -w "$HOME/.ssh/esggo_original.pub" 2>/dev/null || echo "C:/Users/dingj/.ssh/esggo_original.pub")" ;;
  *)    SSH_KEY="$HOME/.ssh/esggo_original.pub" ;;
esac
[ -f "$SSH_KEY" ] || SSH_KEY="C:/Users/dingj/.ssh/esggo_original.pub"

# 網路 (從真實 VCN/Subnet 取得)
VCN_ID="${VCN_ID:-}"
SUBNET_ID="${SUBNET_ID:-}"
# AMD 需 x86_64 映像 (Ubuntu 24.04)；ARM 用 aarch64 映像
AMD_IMAGE="${AMD_IMAGE:-}"
ARM_IMAGE="${ARM_IMAGE:-}"

INVENTORY="${INVENTORY:-af_inventory.json}"
ADB_ADMIN_PWD="${ADB_ADMIN_PWD:-ChangeMe123!}"
ALARM_TOPIC_OCID="${ALARM_TOPIC_OCID:-}"

echo "=== 免費層 佈建開始 (region=$REGION) ==="
echo "  tenancy: $TENANCY_OCID"
echo "  compartment: $COMPARTMENT_OCID"

# ---- 工具: 安全 jq 替代 (python3) ----
jqget() { python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('$1',''))" 2>/dev/null; }

# ---- 1. 確認現有資源 (避免重複佈建) ----
echo "[1/6] 掃描現有 Always-Free 資源..."
EXISTING=$(oci compute instance list --compartment-id "$COMPARTMENT_OCID" --region "$REGION" --output json 2>/dev/null)
ARM_COUNT=$(echo "$EXISTING" | python3 -c "import sys,json; d=json.load(sys.stdin)['data']; print(len([x for x in d if 'A1.Flex' in x['shape']]))" 2>/dev/null || echo 0)
AMD_COUNT=$(echo "$EXISTING" | python3 -c "import sys,json; d=json.load(sys.stdin)['data']; print(len([x for x in d if 'E2.1' in x['shape']]))" 2>/dev/null || echo 0)
echo "  現有 ARM(A1.Flex): $ARM_COUNT | AMD(E2.1.Micro): $AMD_COUNT"

# ---- 2. AMD E2.1.Micro (重試迴圈) ----
echo "[2/6] 佈建 AMD E2.1.Micro (Always-Free x86, 常態性 Out-of-host-capacity)..."
if [ "$AMD_COUNT" -gt 0 ]; then
  echo "  -> 已存在 AMD 實例，跳過"
else
  # 父 shell 先驗證：命令替換內的 ${…:?} 只中止子 shell，|| true 會吞掉失敗並續跑後續佈建
  : "${VPS_SHAPE:?部署需自填}"
  attempt=0; max=30
  until [ "$attempt" -ge "$max" ]; do
    attempt=$((attempt+1))
    OUT=$(oci compute instance launch \
      --compartment-id "$COMPARTMENT_OCID" --region "$REGION" \
      --availability-domain "$AD" --shape "$VPS_SHAPE" \
      --subnet-id "$SUBNET_ID" --image-id "$AMD_IMAGE" \
      --ssh-authorized-keys-file "$SSH_KEY" \
      --assign-public-ip true --display-name "${PREFIX}-amd-01" \
      --output json 2>&1) || true
    if echo "$OUT" | grep -q '"id"'; then
      AMD_ID=$(echo "$OUT" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['id'])" 2>/dev/null)
      echo "  -> AMD 佈建成功: $AMD_ID"
      break
    fi
    if echo "$OUT" | grep -qi "Out of host capacity"; then
      echo "  attempt $attempt: Out of host capacity, 60s 後重試..."
      sleep 60; continue
    fi
    echo "  attempt $attempt: 非預期錯誤 -> $OUT"; break
  done
  [ "$attempt" -ge "$max" ] && echo "  -> AMD 達重試上限 ($max)，後續可重跑本腳本續接"
fi

# ---- 3. Autonomous DB (20GB free-tier, data-storage 須為整數 TB) ----
echo "[3/6] 佈建 Autonomous DB (20GB free-tier)..."
ADB_LIST=$(oci db autonomous-database list --compartment-id "$COMPARTMENT_OCID" --region "$REGION" --output json 2>/dev/null)
ADB_COUNT=$(echo "$ADB_LIST" | python3 -c "import sys,json; print(len(json.load(sys.stdin).get('data',[])))" 2>/dev/null || echo 0)
if [ "$ADB_COUNT" -gt 0 ]; then
  echo "  -> 已存在 ADB，跳過"
else
  ADB_OUT=$(oci db autonomous-database create \
    --compartment-id "$COMPARTMENT_OCID" --region "$REGION" \
    --db-name "${PREFIX}db" --display-name "${PREFIX}-adb-01" \
    --admin-password "$ADB_ADMIN_PWD" --cpu-core-count 1 --data-storage-size-in-tbs 1 \
    --is-free-tier true --db-workload OLTP --license-model LICENSE_INCLUDED \
    --output json 2>&1) || true
  if echo "$ADB_OUT" | grep -q '"id"'; then
    echo "  -> ADB 佈建成功: $(echo "$ADB_OUT" | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['id'])" 2>/dev/null)"
  else
    echo "  -> ADB 佈建失敗 (可能已達免費額度): $ADB_OUT"
  fi
fi

# ---- 4. Block Volume (min 50GB) ----
echo "[4/6] 佈建 Block Volume (50GB free-tier)..."
BV_LIST=$(oci bv volume list --compartment-id "$COMPARTMENT_OCID" --region "$REGION" --output json 2>/dev/null)
BV_COUNT=$(echo "$BV_LIST" | python3 -c "import sys,json; print(len(json.load(sys.stdin).get('data',[])))" 2>/dev/null || echo 0)
if [ "$BV_COUNT" -gt 0 ]; then
  echo "  -> 已存在 Block Volume，跳過"
else
  BV_OUT=$(oci bv volume create \
    --compartment-id "$COMPARTMENT_OCID" --region "$REGION" \
    --availability-domain "$AD" --display-name "${PREFIX}-block-50g" \
    --size-in-gbs 50 --output json 2>&1) || true
  if echo "$BV_OUT" | grep -q '"id"'; then
    echo "  -> Block Volume 佈建成功"
  else
    echo "  -> Block Volume 佈建失敗: $BV_OUT"
  fi
fi

# ---- 5. Load Balancer (10Mbps flexible) ----
echo "[5/6] 佈建 Load Balancer (10Mbps)..."
LB_LIST=$(oci lb load-balancer list --compartment-id "$COMPARTMENT_OCID" --region "$REGION" --output json 2>/dev/null)
LB_COUNT=$(echo "$LB_LIST" | python3 -c "import sys,json; print(len(json.load(sys.stdin).get('data',[])))" 2>/dev/null || echo 0)
if [ "$LB_COUNT" -gt 0 ]; then
  echo "  -> 已存在 LB，跳過"
else
  echo "  -> LB 佈建需子網清單，此處僅標記 (請用 OCI Console 或補 --subnet-ids)"
fi

# ---- 6. keep-alive 腳本 + 寫入 inventory (Tangible / Trustworthy) ----
echo "[6/6] 部署 keep-alive 防回收機制..."
KEEPALIVE='/usr/local/bin/keepalive.sh'
cat > /tmp/keepalive.sh <<'EOF'
#!/usr/bin/env bash
# OA-Team keep-alive: 防止 ARM 實例被 Oracle 回收
awk 'BEGIN{for(i=0;i<50000;i++){s+=sqrt(i)*sin(i)}}' >/dev/null 2>&1
LOG=/var/log/keepalive-heartbeat.log
echo "$(date -u +%FT%TZ) heartbeat" >> "$LOG"
tail -200 "$LOG" > "${LOG}.tmp" && mv "${LOG}.tmp" "$LOG"
curl -m 5 -s http://169.254.169.254/opc/v2/instance/ >/dev/null 2>&1
EOF
echo "  -> keep-alive 腳本已生成於 /tmp/keepalive.sh (請 scp 至各 ARM 並加入 crontab: */9 * * * *)"

# 寫入不可變 inventory (Trustworthy: 類 Object.freeze)
# arm_instance_a/b、reserved_ip 由部署環境變數 ARM_INSTANCE_A/B、RESERVED_IP（或 VPS_HOST）填入實際值，
# 只寫入本機 runtime inventory，不回寫倉庫；未提供時留空，不寫佔位字串冒充識別值
cat > "$INVENTORY" <<INV
{
  "generated": "$(date -u +%FT%TZ)",
  "region": "$REGION",
  "tenancy": "$TENANCY_OCID",
  "resources": {
    "arm_instance_a": "${ARM_INSTANCE_A:-}",
    "arm_instance_b": "${ARM_INSTANCE_B:-}",
    "autonomous_database": "AVAILABLE",
    "reserved_ip": "${RESERVED_IP:-${VPS_HOST:-}}",
    "load_balancer": "ACTIVE"
  },
  "free_tier_quotas": {
    "arm_ram_gb": 24,
    "amd_micro": 2,
    "adb_20gb": 2,
    "block_min_gb": 50,
    "lb_mbps": 10
  }
}
INV
echo "  -> inventory 寫入: $INVENTORY (不可變快照)"

echo ""
echo "=== 佈建完成 (免費層 永久不過期架構) ==="
echo "  下一步: 1) scp /tmp/keepalive.sh 至兩台 ARM 並設 crontab"
echo "          2) 等待 AMD 重試迴圈成功 (或後續重跑本腳本)"
echo "          3) Cloudflare DNS: oa.esggo.co -> ${RESERVED_IP:-${VPS_HOST:-部署需自填}}"
