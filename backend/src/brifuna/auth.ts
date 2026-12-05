import type { Env } from "../config/env.js";
import { verifyPrivyAccessToken } from "../lib/privy.js";

/** Brifuna may use a separate app without replacing Paygrid's authentication. */
export function brifunaAuthEnv(env: Env): Env {
  const appId = env.BRIFUNA_PRIVY_APP_ID ?? env.PRIVY_APP_ID;
  const sameApp = !!appId && appId === env.PRIVY_APP_ID;
  return {
    ...env,
    PRIVY_APP_ID: appId,
    PRIVY_APP_SECRET: env.BRIFUNA_PRIVY_APP_SECRET ?? (sameApp ? env.PRIVY_APP_SECRET : undefined),
    PRIVY_JWT_VERIFICATION_KEY: env.BRIFUNA_PRIVY_JWT_VERIFICATION_KEY ??
      (sameApp ? env.PRIVY_JWT_VERIFICATION_KEY : undefined),
  };
}

export function verifyBrifunaAccessToken(env: Env, token: string) {
  return verifyPrivyAccessToken(brifunaAuthEnv(env), token);
}
