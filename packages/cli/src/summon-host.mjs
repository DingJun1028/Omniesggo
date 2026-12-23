// summon 主機解析：顯式 --host 優先，其次 VPS_HOST 環境變數，皆無則空字串（只探本機）。
export function resolveSummonHost(explicitHost, env = process.env) {
  return explicitHost || env.VPS_HOST || '';
}

// 組裝委派給 run-summon 的環境，OA_HOST 為解析後的主機。
export function summonEnv(baseEnv, opts) {
  return {
    ...baseEnv,
    OA_SOUL: opts.soul,
    OA_KEY: opts.key,
    OA_HOST: resolveSummonHost(opts.host, baseEnv),
    OA_PORT: String(opts.port),
  };
}
