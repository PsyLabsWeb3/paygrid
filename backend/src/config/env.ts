import "dotenv/config";
import { config as loadX402Env } from "dotenv";
loadX402Env({path:process.env.X402_ENV_FILE??".env.x402"});
loadX402Env({path:process.env.BRIFUNA_ENV_FILE??".env.brifuna"});
import { z } from "zod";

const optionalString = () =>
  z
    .preprocess((value) => (value === "" ? undefined : value), z.string().min(1).optional())
    .optional();

const optionalUrl = () =>
  z
    .preprocess((value) => (value === "" ? undefined : value), z.string().url().optional())
    .optional();

const optionalDecimalString = () =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().regex(/^\d+(\.\d+)?$/).optional(),
  ).optional();

const optionalPositiveInt = (max: number) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().int().min(1).max(max).optional(),
  ).optional();

const optionalAddress = () =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .regex(/^0x[a-fA-F0-9]{40}$/)
      .optional()
      .transform((v) => (v ? (v as `0x${string}`) : undefined)),
  ).optional();

const requiredString = () => z.string().trim().min(1);

const optionalPrivateKey = () =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().optional().transform((value) => {
      if (!value) return undefined;
      const trimmed = value.trim();
      const hex = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
      if (!/^0x[a-fA-F0-9]{64}$/.test(hex)) {
        throw new Error("Private key must be 32 bytes hex");
      }
      return hex as `0x${string}`;
    }),
  ).optional();

const rawEnvSchema = z.object({
  BRIFUNA_ENABLED: z.enum(["true", "false"]).optional(),
  BRIFUNA_PRIVY_APP_ID: optionalString(),
  BRIFUNA_PRIVY_APP_SECRET: optionalString(),
  BRIFUNA_PRIVY_JWT_VERIFICATION_KEY: optionalString(),
  BRIFUNA_PUBLIC_API_URL: optionalUrl(),
  BRIFUNA_PAY_TO: optionalAddress(),
  BRIFUNA_SELF_AGENT_ADDRESS: optionalAddress(),
  BRIFUNA_SELF_AGENT_PRIVATE_KEY: optionalPrivateKey(),
  BRIFUNA_ENCRYPTION_KEY: optionalString(),
  BRIFUNA_X402_API_KEY: optionalString(),
  BRIFUNA_IMAGE_MODEL: optionalString(),
  BRIFUNA_COPY_MODEL: optionalString(),
  REELMOTION_API_KEY: optionalString(),
  SELF_AGENT_PAY_API_KEY: optionalString(),
  SELF_AGENT_PAY_API_URL: optionalUrl(),
  SELF_AGENT_PAY_PROXY_URL: optionalUrl(),
  OPENAI_API_KEY: optionalString(),
  X402_SELLER_ENABLED: z.enum(["true", "false"]).optional(),
  X402_PAYER_ENABLED: z.enum(["true", "false"]).optional(),
  X402_PAY_TO: optionalAddress(),
  X402_SELLER_ALLOWED_PAYERS: optionalString(),
  X402_PAYER_ADDRESS: optionalAddress(),
  X402_PAYER_PRIVATE_KEY: optionalPrivateKey(),
  X402_API_KEY: optionalString(),
  X402_EXECUTOR_API_KEY: optionalString(),
  X402_ENCRYPTION_KEY: optionalString(),
  X402_PUBLIC_API_URL: optionalUrl(),
  X402_ASSET_CONFIG: optionalString(),
  X402_MERCHANTS: optionalString(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: requiredString(),
  SUPABASE_ANON_KEY: optionalString(),
  CORS_ORIGINS: optionalString(),
  PUBLIC_APP_URL: z.string().url().default("https://celopaygrid.xyz"),
  PRIVY_APP_ID: optionalString(),
  PRIVY_APP_SECRET: optionalString(),
  PRIVY_JWT_VERIFICATION_KEY: optionalString(),
  FONBNK_API_KEY: optionalString(),
  FONBNK_API_BASE_URL: optionalUrl(),
  FONBNK_PAY_BASE_URL: optionalUrl(),
  FONBNK_WEBHOOK_SECRET: optionalString(),
  RAMP_API_KEY: optionalString(),
  RAMP_ENV: z.enum(["demo", "production"]).default("demo"),
  RAMP_API_BASE_URL: optionalUrl(),
  RAMP_WIDGET_URL: optionalUrl(),
  RAMP_WEBHOOK_BASE_URL: optionalUrl(),
  RAMP_WEBHOOK_PUBLIC_KEY: optionalString(),
  RIPIO_CANARY_ENABLED: z.enum(["true", "false"]).optional(),
  RIPIO_ENV: z.enum(["sandbox", "production"]).optional(),
  RIPIO_API_BASE_URL: optionalUrl(),
  RIPIO_CLIENT_ID: optionalString(),
  RIPIO_CLIENT_SECRET: optionalString(),
  RIPIO_WEBHOOK_SECRET: optionalString(),
  RIPIO_CLABE_HMAC_SECRET: optionalString(),
  RIPIO_WMXN_ADDRESS: optionalAddress(),
  RIPIO_WMXN_SYMBOL: z.string().trim().min(1).max(16).optional(),
  RIPIO_CELO_NETWORK: z.string().trim().min(1).max(64).optional(),
  RIPIO_CANARY_MAX_MXN: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  RIPIO_OPERATOR_PRIVY_IDS: optionalString(),
  ODELEITE_WMXN_MIN_ATOMIC: z.string().regex(/^[1-9]\d{0,77}$/).optional(),
  ODELEITE_WMXN_MAX_ATOMIC: z.string().regex(/^[1-9]\d{0,77}$/).optional(),
  ODELEITE_WMXN_ENABLED: z.enum(["true", "false"]).optional(),
  ODELEITE_PARTNER_ENABLED: z.enum(["true", "false"]).optional(),
  ODELEITE_PARTNER_API_KEY: optionalString(),
  ODELEITE_WEBHOOK_URL: optionalUrl(),
  ODELEITE_WEBHOOK_SECRET: optionalString(),
  ODELEITE_RELAYER_PRIVATE_KEY: optionalPrivateKey(),
  ROUTER_OWNER_PRIVATE_KEY: optionalString(),
  CELO_RPC_URL: optionalUrl(),
  CELO_SEPOLIA_RPC: optionalUrl(),
  USDC_ADDRESS: optionalAddress(),
  USDT_ADDRESS: optionalAddress(),
  USDM_ADDRESS: optionalAddress(),
  MENTO_ROUTER_ADDRESS: optionalAddress(),
  UNISWAP_ROUTER_ADDRESS: optionalAddress(),
  UNISWAP_QUOTER_ADDRESS: optionalAddress(),
  UNISWAP_POOL_FEE: z.coerce.number().int().positive().optional(),
  MAX_SWAP_SLIPPAGE_BPS: z.coerce.number().int().min(1).max(1000).optional(),
  CHAIN_ID: z.coerce.number().default(11142220),
  PAYGRID_LINK_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .transform((v) => v as `0x${string}`),
  PAYGRID_ROUTER_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .transform((v) => v as `0x${string}`),
  PAYGRID_TREASURY_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .optional()
    .transform((v) => (v ? (v as `0x${string}`) : undefined))
    .optional(),
  PAYGRID_GIFT_VAULT_ADDRESS: optionalAddress(),
  PAYGRID_GIFT_ROUTER_ADDRESS: optionalAddress(),
  GIFT_CLAIM_SIGNER_PRIVATE_KEY: optionalPrivateKey(),
  GIFT_GAS_SPONSOR_ENABLED: z.enum(["true", "false"]).optional(),
  GIFT_GAS_SPONSOR_PRIVATE_KEY: optionalPrivateKey(),
  GIFT_GAS_SPONSOR_DAILY_LIMIT_USDM: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  GIFT_GAS_SPONSOR_DAILY_CLAIM_LIMIT: z.coerce.number().int().positive().optional(),
  GIFT_GAS_SPONSOR_MAX_PER_CLAIM_USDM: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  GIFT_GAS_SPONSOR_SAFETY_BPS: z.coerce.number().int().min(0).max(10000).optional(),
  GIFT_CLAIM_GAS_FALLBACK: z.coerce.number().int().positive().optional(),
  TREASURY_QUANT_ENABLED: z.enum(["true", "false"]).optional(),
  TREASURY_QUANT_MODE: z.enum(["paper", "live"]).optional(),
  TREASURY_SIGNAL_SECRET: optionalString(),
  TREASURY_ADMIN_API_KEY: optionalString(),
  TREASURY_EXECUTOR_PRIVATE_KEY: optionalPrivateKey(),
  TREASURY_EXECUTOR_ADDRESS: optionalAddress(),
  TREASURY_FUNDS_ENABLED: z.enum(["true", "false"]).optional(),
  TREASURY_MIN_CELO_GAS_RESERVE: optionalDecimalString(),
  TREASURY_EXECUTION_LEASE_SECONDS: z.coerce.number().int().min(30).max(900).optional(),
  TREASURY_DEFAULT_POSITION_USD: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  TREASURY_MAX_PER_TRADE_USD: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  TREASURY_MAX_TOTAL_EXPOSURE_USD: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  TREASURY_MAX_OPEN_POSITIONS_PER_ASSET: z.coerce.number().int().min(1).max(100).optional(),
  TREASURY_DAILY_LOSS_LIMIT_USD: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  TREASURY_MAX_SLIPPAGE_BPS: z.coerce.number().int().min(1).max(2000).optional(),
  TREASURY_MAX_ENTRY_DEVIATION_BPS: z.coerce.number().int().min(1).max(5000).optional(),
  TREASURY_MAX_PRICE_DIVERGENCE_BPS: z.coerce.number().int().min(1).max(5000).optional(),
  TREASURY_WETH_MAX_PER_TRADE_USD: optionalDecimalString(),
  TREASURY_WETH_MAX_TOTAL_EXPOSURE_USD: optionalDecimalString(),
  TREASURY_WETH_MAX_OPEN_POSITIONS: optionalPositiveInt(100),
  TREASURY_WBTC_MAX_PER_TRADE_USD: optionalDecimalString(),
  TREASURY_WBTC_MAX_TOTAL_EXPOSURE_USD: optionalDecimalString(),
  TREASURY_WBTC_MAX_OPEN_POSITIONS: optionalPositiveInt(100),
  TREASURY_EURM_MAX_PER_TRADE_USD: optionalDecimalString(),
  TREASURY_EURM_MAX_TOTAL_EXPOSURE_USD: optionalDecimalString(),
  TREASURY_EURM_MAX_OPEN_POSITIONS: optionalPositiveInt(100),
  TREASURY_ORACLE_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(172800).optional(),
  TREASURY_XAUT0_ORACLE_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(172800).optional(),
  TREASURY_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).optional(),
  TREASURY_CELO_ADDRESS: optionalAddress(),
  TREASURY_CELO_ORACLE_ADDRESS: optionalAddress(),
  TREASURY_XAUT0_ADDRESS: optionalAddress(),
  TREASURY_XAUT0_ORACLE_ADDRESS: optionalAddress(),
  TREASURY_WETH_ENABLED: z.enum(["true", "false"]).optional(),
  TREASURY_WETH_ADDRESS: optionalAddress(),
  TREASURY_WETH_ORACLE_ADDRESS: optionalAddress(),
  TREASURY_WETH_ORACLE_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(172800).optional(),
  TREASURY_WBTC_ENABLED: z.enum(["true", "false"]).optional(),
  TREASURY_WBTC_ADDRESS: optionalAddress(),
  TREASURY_WBTC_ORACLE_ADDRESS: optionalAddress(),
  TREASURY_WBTC_ORACLE_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(172800).optional(),
  TREASURY_EURM_ENABLED: z.enum(["true", "false"]).optional(),
  TREASURY_EURM_ADDRESS: optionalAddress(),
  TREASURY_EURM_ORACLE_ADDRESS: optionalAddress(),
  TREASURY_EURM_ORACLE_MAX_AGE_SECONDS: z.coerce.number().int().min(30).max(172800).optional(),
  CELO_ATTRIBUTION_CODE: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().regex(/^[a-z0-9_]{1,32}$/).optional(),
  ),
  USDC_FEE_CURRENCY_ADDRESS: optionalAddress(),
  USDT_FEE_CURRENCY_ADDRESS: optionalAddress(),
  CELO_FEE_CURRENCY_DIRECTORY_ADDRESS: optionalAddress(),
  BACKEND_WALLET_PRIVATE_KEY: z
    .string()
    .min(1)
    .transform((v) => {
      const trimmed = v.trim();
      const hex = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
      if (!/^0x[a-fA-F0-9]{64}$/.test(hex)) {
        throw new Error("BACKEND_WALLET_PRIVATE_KEY must be 32 bytes hex");
      }
      return hex as `0x${string}`;
    }),
  PORT: z.coerce.number().default(3001),
  INDEXER_START_BLOCK: z.coerce.number().int().nonnegative().optional(),
});

const envSchema = rawEnvSchema.transform((env, ctx) => {
  const rpcUrl = env.CELO_RPC_URL ?? env.CELO_SEPOLIA_RPC;
  if (!rpcUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["CELO_RPC_URL"],
      message: "CELO_RPC_URL is required",
    });
    return z.NEVER;
  }
  if (env.GIFT_GAS_SPONSOR_ENABLED === "true" && !env.GIFT_GAS_SPONSOR_PRIVATE_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["GIFT_GAS_SPONSOR_PRIVATE_KEY"],
      message: "GIFT_GAS_SPONSOR_PRIVATE_KEY is required when gift gas sponsorship is enabled",
    });
    return z.NEVER;
  }
  if (env.TREASURY_QUANT_ENABLED === "true" && !env.TREASURY_SIGNAL_SECRET) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_SIGNAL_SECRET"],
      message: "TREASURY_SIGNAL_SECRET is required when Treasury Quant Agent is enabled",
    });
    return z.NEVER;
  }
  if (env.TREASURY_QUANT_ENABLED === "true" && !env.TREASURY_ADMIN_API_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_ADMIN_API_KEY"],
      message: "TREASURY_ADMIN_API_KEY is required when Treasury Quant Agent is enabled",
    });
    return z.NEVER;
  }
  if (env.TREASURY_QUANT_MODE === "live" && !env.TREASURY_EXECUTOR_PRIVATE_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_EXECUTOR_PRIVATE_KEY"],
      message: "TREASURY_EXECUTOR_PRIVATE_KEY is required in live mode",
    });
    return z.NEVER;
  }
  if (env.TREASURY_FUNDS_ENABLED === "true" && !env.TREASURY_ADMIN_API_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_ADMIN_API_KEY"],
      message: "TREASURY_ADMIN_API_KEY is required when Treasury funds are enabled",
    });
    return z.NEVER;
  }
  if (env.RIPIO_CANARY_ENABLED === "true") {
    const requiredRipioConfig = [
      ["RIPIO_CLIENT_ID", env.RIPIO_CLIENT_ID],
      ["RIPIO_CLIENT_SECRET", env.RIPIO_CLIENT_SECRET],
      ["RIPIO_WEBHOOK_SECRET", env.RIPIO_WEBHOOK_SECRET],
      ["RIPIO_CLABE_HMAC_SECRET", env.RIPIO_CLABE_HMAC_SECRET],
      ["RIPIO_WMXN_ADDRESS", env.RIPIO_WMXN_ADDRESS],
      ["RIPIO_OPERATOR_PRIVY_IDS", env.RIPIO_OPERATOR_PRIVY_IDS],
      ["ROUTER_OWNER_PRIVATE_KEY", env.ROUTER_OWNER_PRIVATE_KEY],
    ] as const;
    for (const [name, value] of requiredRipioConfig) {
      if (!value) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: `${name} is required when RIPIO_CANARY_ENABLED is true`,
        });
      }
    }
    if (env.CHAIN_ID !== 42220) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CHAIN_ID"],
        message: "Ripio canary is mainnet-only and requires CHAIN_ID=42220",
      });
    }
    if (requiredRipioConfig.some(([, value]) => !value) || env.CHAIN_ID !== 42220) {
      return z.NEVER;
    }
  }
  if (env.ODELEITE_PARTNER_ENABLED === "true") {
    const requiredPartnerConfig = [
      ["ODELEITE_PARTNER_API_KEY", env.ODELEITE_PARTNER_API_KEY],
      ["ODELEITE_WEBHOOK_URL", env.ODELEITE_WEBHOOK_URL],
      ["ODELEITE_WEBHOOK_SECRET", env.ODELEITE_WEBHOOK_SECRET],
      ["ODELEITE_RELAYER_PRIVATE_KEY", env.ODELEITE_RELAYER_PRIVATE_KEY],
      ["USDC_FEE_CURRENCY_ADDRESS", env.USDC_FEE_CURRENCY_ADDRESS],
      ["USDT_FEE_CURRENCY_ADDRESS", env.USDT_FEE_CURRENCY_ADDRESS],
      ["CELO_FEE_CURRENCY_DIRECTORY_ADDRESS", env.CELO_FEE_CURRENCY_DIRECTORY_ADDRESS],
    ] as const;
    for (const [name, value] of requiredPartnerConfig) {
      if (!value) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: `${name} is required when ODELEITE_PARTNER_ENABLED is true`,
        });
      }
    }
    if (env.CHAIN_ID !== 42220) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CHAIN_ID"],
        message: "Odeleite partner links are mainnet-only and require CHAIN_ID=42220",
      });
    }
    if (requiredPartnerConfig.some(([, value]) => !value) || env.CHAIN_ID !== 42220) {
      return z.NEVER;
    }
  }
  if (env.ODELEITE_WMXN_ENABLED === "true" && (env.CHAIN_ID !== 42220 || env.RIPIO_WMXN_ADDRESS?.toLowerCase() !== "0x337e7456b420bd3481e7fa61fa9850343d610d34")) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ["ODELEITE_WMXN_ENABLED"], message: "Odeleite wMXN requires Celo mainnet and the canonical wMXN token"});
  }
  if (env.TREASURY_FUNDS_ENABLED === "true" && !env.TREASURY_EXECUTOR_PRIVATE_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_EXECUTOR_PRIVATE_KEY"],
      message: "TREASURY_EXECUTOR_PRIVATE_KEY is required when Treasury funds are enabled",
    });
    return z.NEVER;
  }
  if (env.TREASURY_FUNDS_ENABLED === "true" && !env.CELO_ATTRIBUTION_CODE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["CELO_ATTRIBUTION_CODE"],
      message: "CELO_ATTRIBUTION_CODE is required when Treasury funds are enabled",
    });
    return z.NEVER;
  }
  if (
    env.TREASURY_QUANT_MODE === "live"
    && env.TREASURY_EXECUTOR_PRIVATE_KEY === env.BACKEND_WALLET_PRIVATE_KEY
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TREASURY_EXECUTOR_PRIVATE_KEY"],
      message: "Treasury executor must use a dedicated wallet, not BACKEND_WALLET_PRIVATE_KEY",
    });
    return z.NEVER;
  }

  return {
    ...env,
    CELO_RPC_URL: rpcUrl,
  };
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(): Env {
  return envSchema.parse(process.env);
}
