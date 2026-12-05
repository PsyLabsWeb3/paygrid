# Brifuna — operación del MVP

## Estado

Implementación en codex/brifuna-mvp. El frontend se encuentra en el repositorio nuevo Brifuna. El backend tiene rutas Hono, persistencia PostgreSQL, gateway Self, pagos x402 y worker de generación.

No se han ejecutado pagos ni generaciones reales: faltan credenciales y el despliegue. Altana queda pendiente de una prueba con wallet del cliente, concesión, pago y revocación. La alternativa implementada es USDC firmado por la wallet Privy del cliente.

## Infraestructura de producción comprobada

El 5 de diciembre de 2026 se consultaron las superficies públicas, sin realizar pagos:

- `https://api.celopaygrid.xyz/health` y `https://mcp.celopaygrid.xyz/health` respondieron correctamente con cadena 42220.
- El MCP `https://mcp.celopaygrid.xyz/mcp` anunció x402 v2, esquema exact, seller/payer habilitados y vendedor restringido a sus pagadores configurados. Esto es descubrimiento de capacidades; no prueba una nueva liquidación ni autoriza la wallet del cliente de Brifuna.
- `https://api.celopaygrid.xyz/api/brifuna/capabilities` respondió 404: el módulo local todavía no estaba disponible en esa API.

La referencia pública está en https://web.celopaygrid.xyz/docs/mcp-reference.html. El despliegue documentado en `docs/deployment.md` usa `/opt/paygrid` en el VPS y conserva la configuración en `backend/.env`, además de los archivos x402 opcionales. El `.env` del checkout local original usa Sepolia: no sirve como configuración mainnet sin revisión. Para continuar el despliegue hace falta identificar el acceso SSH al VPS; el MCP no expone administración de archivos o despliegues.

## Preparación

    cd backend
    npm ci --omit=peer
    cp .env.example .env
    cp .env.brifuna.example .env.brifuna

Completar el .env habitual de Paygrid: Supabase, RPC y direcciones del despliegue. Para Brifuna, CHAIN_ID debe ser 42220. Completar .env.brifuna con BRIFUNA_PRIVY_APP_ID y BRIFUNA_PRIVY_APP_SECRET, ReelMotion, OpenAI, el firmante Self registrado, PayTo, una clave de cifrado de 32 bytes hex y el API key del facilitador. Las variables específicas de Privy para Brifuna no sustituyen las de Paygrid. El ledger x402 conserva su X402_ENCRYPTION_KEY existente; no cambiarlo si hay operaciones pendientes.

Generar BRIFUNA_ENCRYPTION_KEY localmente, sin compartirla:

    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

Agregar el origen del frontend a CORS_ORIGINS y a los orígenes permitidos de Privy. Usar la misma aplicación Privy en ambos repositorios.

    npm run brifuna:schema -- --check
    npm run brifuna:schema -- --apply
    npm run brifuna:preflight

La migración 20261205000017_brifuna.sql presupone el esquema existente de Paygrid y Supabase Storage. Crea tablas accesibles solo por service_role y los buckets privados brifuna-references y brifuna-assets.

`brifuna:schema` solo comprueba por defecto. `--apply` ejecuta únicamente esa migración y registra su versión dentro de la misma transacción; un fallo revierte sus cambios. Las ejecuciones posteriores la omiten si ya está registrada. No aplica otras migraciones pendientes de Paygrid. Necesita `DATABASE_URL` del backend existente.

El preflight no firma ni transmite transacciones ni genera imágenes. Revisa configuración, cadena, decimales USDC, esquema, catálogo, saldo y vigencia de Self. El canario real sigue siendo necesario para probar credenciales de liquidación y entrega.

Se puede validar ReelMotion por separado antes de completar las otras credenciales:

    npm run brifuna:reelmotion-check

Solo consulta perfil y catálogo. Comprueba el saldo `data.tokens.balance`, el modelo, referencias, formato cuadrado y créditos necesarios para tres imágenes. Muestra la cotización con la comisión del 0.5% sin generar contenido, gastar créditos ni imprimir la clave o los datos del perfil.

## Procesos

Con el preflight correcto y el canario preparado, establecer BRIFUNA_ENABLED=true:

    npm run dev
    npm run brifuna:worker

Mantener también el worker x402 existente. Sus consultas de recuperación excluyen las compras Brifuna, que procesa su worker dedicado con las credenciales correspondientes. Los recibos y las verificaciones onchain se reutilizan del mismo ledger.

Para Docker, el perfil brifuna añade el worker; suministrar .env.brifuna al backend y al worker. Actualizar también x402-worker con la misma imagen: un worker anterior no conoce la exclusión de pedidos Brifuna.

    docker compose -f docker-compose.prod.yml config --quiet
    docker compose -f docker-compose.prod.yml build backend
    docker compose -f docker-compose.prod.yml --profile brifuna up -d --no-deps backend x402-worker brifuna-worker

El contenedor final no incluye tsx ni las dependencias de desarrollo. Ejecutar los diagnósticos compilados:

    docker compose -f docker-compose.prod.yml exec -T backend node dist/brifuna-preflight.js
    docker compose -f docker-compose.prod.yml exec -T backend node dist/brifuna-reelmotion-check.js

Antes de recrear servicios, comprobar y aplicar la migración usando la imagen recién construida:

    docker compose -f docker-compose.prod.yml run --rm --no-deps backend node dist/brifuna-schema.js --check
    docker compose -f docker-compose.prod.yml run --rm --no-deps backend node dist/brifuna-schema.js --apply

La comprobación devuelve código 1 si todavía falta el esquema; muestra solo estados y no datos de clientes o credenciales. El contenedor incluye el ejecutor y el SQL de esta migración.

Para instalar primero el módulo desactivado, conservar `BRIFUNA_ENABLED=false` y recrear únicamente `backend` y `x402-worker`. Arrancar `brifuna-worker` después de completar las credenciales y la migración. No usar `down`, borrar volúmenes ni reemplazar los archivos `.env` de Paygrid.

## Flujo y controles

1. Privy autentica al cliente; una marca por cuenta y hasta cuatro referencias privadas.
2. El agente propone tres prompts y textos. El cliente puede modificarlos antes de aprobar.
3. La cotización reserva créditos locales bajo un bloqueo compartido en PostgreSQL; dura diez minutos. Se vuelve a comprobar precio y saldo antes de aceptar el pago.
4. La wallet firma PurchaseApproval con cliente, pedido, cotización, contenido, pagador, agente Self, token, destinatario, importe, nonce y caducidad.
5. El agente firma los bytes originales de una solicitud al gateway. SelfAgentVerifier usa mainnet, proveedor Self y protección contra replay; un registro persistente cubre reinicios y varias instancias.
6. El gateway emite una autorización de compra de hasta dos minutos. Sin ella no se emite el desafío de pago.
7. El frontend firma x402; el backend verifica y persiste la autorización cifrada antes de responder 202.
8. El worker liquida la autorización guardada y verifica el recibo y la transferencia exacta. Solo después crea las tareas.
9. Cada pieza conserva su taskId; las imágenes completadas se copian a almacenamiento privado. Los enlaces de descarga duran una hora.

La aprobación del cliente y la identidad Self tienen propósitos distintos. El cliente no queda verificado con el pasaporte del operador. La wallet pagadora y el firmante Self se vinculan mediante la aprobación firmada.

La cuenta de ReelMotion sigue siendo de Brifuna y consume sus créditos existentes. Las reservas son locales: otros usos de esa misma cuenta pueden cambiar el saldo. Un cambio de precio previo al cobro invalida la cotización. Una falta de saldo o un fallo posterior al pago nunca crea un segundo cobro.

Coste por lote: créditos × 10.000 unidades USDC, más ceil(coste / 200). Brifuna absorbe los costes del facilitador, red, propuesta y operación. No se añade otro recargo al cliente.

## Recuperación y reembolsos

Si se pierde una respuesta de pago, conservar el pedido y su clave brifuna-<orderId>. El worker reutiliza la autorización guardada; nunca firma otra. Un pago desconocido mantiene su estado hasta conciliación o prueba de expiración sin uso.

Si la creación en ReelMotion tiene una respuesta incierta o el proceso cae antes de guardar su taskId, la pieza queda unknown. No se repite la creación. Buscar la tarea en la cuenta ReelMotion y vincularla:

    npm run brifuna:admin -- reconcile-task <orderId> <itemId> <taskId>

El comando comprueba modelo, prompt y fecha de creación. Después el worker recupera la tarea. Los errores temporales de lectura no modifican su ID; una respuesta 429 permite reintentar una creación que el proveedor rechazó explícitamente.

Un fallo definitivo da lugar a un reembolso proporcional, incluida su comisión. Esperar a que se resuelvan todas las piezas del lote. Los reembolsos no se pagan automáticamente: el operador revisa brifuna_refunds, envía el importe exacto desde el PayTo original a la wallet pagadora y registra el hash:

    npm run brifuna:admin -- confirm-refund <orderId> <txHash>

El comando solo consulta la cadena y actualiza el registro: exige un recibo exitoso y Transfer de USDC con emisor, receptor e importe exactos. Un hash no puede respaldar dos reembolsos. No tiene una clave de transferencia ni transmite dinero.

## Pausa y observabilidad

BRIFUNA_ENABLED=false bloquea compras nuevas. Conservar workers, credenciales y claves de cifrado para recuperar pagos aceptados y servir pedidos existentes. Las consultas de pedidos pagados no vuelven a exigir una prueba Self vigente.

Revisar payment_pending y su antigüedad, tareas unknown, créditos disponibles y reembolsos pending. Los registros solo contienen identificadores y estados; nunca registrar firmas, headers de pago, ciphertext ni credenciales.

## Evidencia del hackatón

Evento: agents-open-for-business. Tag asignado: celo_ae5b04e775d0. No reutilizar un tag derivado del dominio. Los pagos x402 se atribuyen registrando el PayTo en Loops. El código nuevo de Brifuna debe distinguirse de la infraestructura previa.

Registrar ERC-8004 desde la wallet operativa de la candidatura. El comando siguiente genera una solicitud sin firmar, con el tag; el dueño de la wallet revisa y firma:

    npm run brifuna:identity -- https://brifuna.celopaygrid.xyz/.well-known/agent-registration.json

Verificar el hash y el registro antes de completar agent-wallet y ERC-8004 en Loops. La identidad Self del operador existente no cambia de dueño ni se convierte automáticamente en una identidad Brifuna.

Demostración mínima: cliente externo, contenido aprobado, agente Self aceptado, agente sin verificar rechazado, pago mainnet por el facilitador nativo y tres piezas descargables. Registrar nombre del cliente, origen de fondos y trabajo ahorrado. Una segunda compra debe responder a una necesidad real.

Solo presentar Altana si existe evidencia de wallet del cliente, concesión registrada, pago real y rechazo después de revocar. Distinguir los controles de execute de los controles x402 aplicados por SDK/Brifuna; no afirmar que la allowlist de contratos restringe destinatarios x402.

Completar README, capturas, vídeo, código del gateway, wallet, ERC-8004, Self agentId, PayTo y hashes. Preparar la publicación de Self con demo, repositorio, @selfxyz y @Celo. Mostrar y aprobar el borrador de Loops y el texto público antes de enviarlos. Esta implementación no crea candidatura ni publica mensajes.

## Validación

    npm run typecheck
    npm test
    npm run build

Las pruebas usan dobles de servicios y PostgreSQL embebido; no cuentan como evidencia mainnet ni como un piloto real.
