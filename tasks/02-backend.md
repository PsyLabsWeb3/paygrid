# Tasks: Backend

Módulo standalone en `backend/` (Express o Hono + indexer long-running en VPS/PM2).
Specs: [docs/api.md](../docs/api.md), [docs/data-model.md](../docs/data-model.md), [docs/architecture.md](../docs/architecture.md).

## Estado actual

- Fase 1 completada
- Fase 2 completada
- Fase 3 completada
- Fase 4 desplegada en mainnet con canarios USDC/USDT/wMXN desde CLI y MCP verificados; servicio restringido a la pagadora y validación operativa adicional pendiente

**Red de desarrollo:** Celo Sepolia (chainId `11142220`). Canarios x402 de producción verificados en Celo mainnet (`42220`).

**Contratos Sepolia** (fuente de verdad: [contracts/deployments.sepolia.json](../contracts/deployments.sepolia.json)):

| Contract | Address |
|----------|---------|
| PaygridLink | `0x58b7125e0bed4d082985c76b772bf84808e5a474` |
| PaygridRouter | `0xb3fe724934de14afd56157bacb8ed6907a3d091b` |
| Treasury | `0xd4683314a013792fe8840e4171dc4692e317617b` |

---

## Decisiones de diseño

- **`POST /api/links` es híbrido:** llama `PaygridLink.createLink()` on-chain y persiste metadata en Supabase. Guardar el `uint256 linkId` retornado en columna `on_chain_link_id`.
- **Relayer vs client-signed:** Fase 1 usa **relayer wallet** del backend (`BACKEND_WALLET_PRIVATE_KEY`) para `createLink` con gas en Sepolia. Evaluar client-signed desde MiniPay en fase posterior.
- **Fonbnk `payWithFiat`:** solo el **owner** de `PaygridRouter` puede ejecutar la tx. El webhook Fonbnk debe verificar el pago, confirmar tokens en el router y llamar `payWithFiat` con `ROUTER_OWNER_PRIVATE_KEY`.
- **Webhook notifier (Fase 1):** log estructurado + hook interno; canal externo (email/push/webhook URL) TBD.
- **ERC-8004 auth:** backend-first ya usa payload firmado con `viem.verifyMessage` y auto-registro de agentes.

---

## Environment variables

Crear `backend/.env` (gitignored) y `backend/.env.example` (sin secretos).

### Fase 1 — requeridas

| Variable | Descripción |
|----------|-------------|
| `SUPABASE_URL` | URL del proyecto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Writes server-side e indexer (bypass RLS) |
| `BACKEND_WALLET_PRIVATE_KEY` | Relayer: gas Sepolia para `createLink` |
| `CELO_SEPOLIA_RPC` | dRPC Celo Sepolia URL en `backend/.env` (no commitear) |
| `PAYGRID_LINK_ADDRESS` | Ver tabla arriba |
| `PAYGRID_ROUTER_ADDRESS` | Ver tabla arriba |
| `CHAIN_ID` | `11142220` (Celo Sepolia) |

### Fase 2 — Privy

| Variable | Descripción |
|----------|-------------|
| `PRIVY_APP_ID` | App ID de Privy |
| `PRIVY_APP_SECRET` | Verificación JWT server-side |

### Fase 3 — Fonbnk

| Variable | Descripción |
|----------|-------------|
| `FONBNK_API_KEY` | API Fonbnk (carriers, rates, sessions) |
| `ROUTER_OWNER_PRIVATE_KEY` | Owner de PaygridRouter Sepolia para `payWithFiat` |
| `FONBNK_WEBHOOK_SECRET` | Validar `x-api-key` en webhook (generado por nosotros o Fonbnk) |

### Fase 4 — x402 + agentes

| Variable | Descripción |
|----------|-------------|
| `X402_API_KEY` | Hosted Celo facilitator; server-only metered settlement key |

---

## Fase 1 — Core (Sepolia + Supabase)

- [x] Initialize Node.js project in `backend/` with TypeScript + Hono (or Express)
- [x] Supabase client setup + `.env.example`
- [x] Database migrations — tables: `users`, `agents`, `payment_links`, `payments`, `onramp_sessions`
- [x] Migration: add `on_chain_link_id bigint UNIQUE` to `payment_links` (maps DB uuid ↔ on-chain `linkId`)
- [x] Error handling and input validation (Zod)
- [x] Rate limiting on public endpoints
- [x] `POST /api/links` — create link on-chain (`PaygridLink.createLink`) + persist in DB with `on_chain_link_id`
- [x] `GET /api/links/[id]` — link detail with payment methods and status
- [x] `POST /api/links/[id]/pay` — crypto path: return tx params for `PaygridRouter.pay(linkId, token, amount)`
- [x] Event indexer — Viem `watchContractEvent` on `PaygridRouter.PaymentReceived` → upsert `payments`, mark link `paid`
- [x] Webhook notifier — structured log + internal hook on payment confirmed

## Fase 2 — Auth (Privy)

- [x] Privy auth middleware for user endpoints
- [x] `GET /api/links` — list links for authenticated user
- [x] `GET /api/payments` — payment history with filtering by date/token/status

## Fase 3 — Fonbnk fiat

- [x] `GET /api/onramp/fonbnk/config` — available carriers and rates by country (via Fonbnk API, no hardcode)
- [x] `POST /api/links/[id]/pay` — fonbnk path: return onramp session data
- [x] API key middleware for Fonbnk webhooks (`x-api-key`)
- [x] `POST /api/onramp/fonbnk/webhook` — verify Fonbnk payment, confirm on-chain tx, call `PaygridRouter.payWithFiat`

## Fase 4 — x402 + agentes

- [x] Durable x402 v2 seller/executor with standard headers and upfront settlement
- [x] `GET /api/x402/data` — example pay-per-task endpoint
- [x] ERC-8004 signature verification middleware for agent endpoints
- [x] `GET /api/links` — list links for authenticated agent

---

## Pendientes de docs

- [x] Actualizar [docs/data-model.md](../docs/data-model.md) con columna `on_chain_link_id`
- [x] Completar [docs/erc8004-integration.md](../docs/erc8004-integration.md) con el formato signed payload
- [x] Alinear [docs/deployment.md](../docs/deployment.md) con módulo `backend/` standalone

## x402 production gate

See docs/x402.md. Enable only after migration, read-only preflight and real network canaries. Keep signatures and payer keys in the backend, and retain worker reconciliation during rollback.


## Validación x402 mainnet — 2026-11-27

- [x] Seis pagos reales: CLI y MCP con USDC, USDT y wMXN; recibos y transferencias verificados.
- [x] Recuperación de USDC y USDT tras interrupción del cliente, con el mismo hash y sin otra transferencia.
- [x] Ledger compartido: 0.20 USDC, 0.20 USDT y 4 wMXN consumidos; cero reservas retenidas y cero operaciones recuperables al verificar.
- [x] Backend activo con `sellerRestricted: true` para la pagadora del canario.
- [x] Auditor concurrente preparado para reutilizar exclusivamente operaciones ya liquidadas.
- [x] Auditor concurrente en el VPS: nueve clientes con los mismos recibos; ledger y saldos sin cambios.
- [x] Auditor de configuración del worker preparado, con pruebas de redacción de secretos.
- [x] Auditor del worker ejecutado en el VPS: diez comprobaciones correctas, sin clave pagadora y sin reinicios registrados.
- [x] Operadores de primera autorización concurrente y recuperación del worker preparados, con 16 pruebas locales y claves fijas; ejecución indicada abajo.
- [x] Chequeo previo corregido y comprobado con el recibo real cuyo resultado venció; los pagos nuevos siguen exigiendo resultado HTTP 200.
- [x] Primera operación USDC con seis clientes API/MCP simultáneos: una transferencia de 0.10 USDC y un único recibo, verificados en cadena y ledger.
- [x] Recuperación USDT observada tras reiniciar backend/worker: mismo hash, una transferencia, autorización/cifrado sin cambios durante el seguimiento y reserva liberada.
- [x] Informe final del driver recibido: misma operación/hash, autorización y cifrado iguales al artefacto original, sin reserva retenida.
- [ ] USDC real en Sepolia, diferido por la decisión del operador de priorizar mainnet.


## Celo attribution — 2026-11-28

- [x] Prepare operator-supplied `celo_ae5b04e775d0` in backend and web/MiniPay environment examples.
- [x] Add assigned-code suffixes to Ramp/Fonbnk router writes; existing link/gift/treasury paths already use the helper.
- [x] Prepare official x402 builder-code seller/buyer extensions, preserve external app attribution and reject forged app echoes.
- [x] Keep issued authorizations unchanged and report facilitator support separately in preflight.
- [x] Read-only chain audit: none of the eight previous x402 canaries contains an ERC-8021 marker.
- [x] Operator confirmed the hackathon repository: https://github.com/PsyLabsWeb3/paygrid. Retain the supplied code; the derivation discrepancy remains documented.
- [ ] Apply assigned code to production runtime/build environments and deploy the prepared integration.
- [ ] Verify a tagged transaction from a legitimate direct-payment flow and its program credit after deployment; no new payment has been submitted for this change.
- [ ] Hosted x402 on-chain tags depend on facilitator support; preparation is not proof of on-chain attribution.
