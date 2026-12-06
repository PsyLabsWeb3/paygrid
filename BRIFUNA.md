# Brifuna — operación del MVP

## Estado

Implementación en codex/brifuna-mvp. El frontend se encuentra en el repositorio nuevo Brifuna. El backend tiene rutas Hono, persistencia PostgreSQL, gateway Self, pagos x402 y worker de generación.

No se han ejecutado pagos ni generaciones reales: faltan credenciales y el despliegue. Altana queda pendiente de una prueba con wallet del cliente, concesión, pago y revocación. La alternativa implementada es USDC firmado por la wallet Privy del cliente.

El operador confirmó la aplicación de `20261205000017_brifuna` en producción: tablas, función de reservas y buckets privados disponibles, con la versión registrada. Esto acredita el esquema, no una compra completa.

## Recargas de ReelMotion con Agent Vault — flujo acordado

El usuario eligió la tarjeta de Brifuna para recargar la cuenta de ReelMotion de Brifuna. El cliente sigue pagando su lote a Brifuna en USDC mediante Paygrid/x402. La recarga del proveedor es una operación de tesorería separada; no añade otro cobro al cliente.

El operador guardó la tarjeta en Agent Vault. Se identificó la regla como `Brifuna · ReelMotion`, se configuró `Require confirmation above = 0` para pedir aprobación en cada compra y se dejó en pausa. El usuario eligió US$10 de presupuesto de prueba: los topes por operación, semana y mes se guardaron en US$10 y se comprobaron recargando el panel. Son ventanas de gasto del servicio, no un límite vitalicio. No hubo compras. En el plan Free observado se pueden configurar esos tres topes; el límite diario requiere Plus y la lista de comercios permitidos requiere Enterprise. No anunciar esa lista como un control activo del despliegue actual. La aprobación por compra y los destinos autorizados siguen siendo controles necesarios antes de habilitar el agente.

La clave de esta prueba se configuró con acceso a la tarjeta de Brifuna únicamente, sin logins, wallet ni permiso para crear cuentas. El dueño la creó y guardó como `SELF_AGENT_PAY_API_KEY` en `backend/.env.brifuna`; no compartirla por chat. Las URLs de la instancia alojada son `SELF_AGENT_PAY_API_URL=https://api.agentvault.io` y `SELF_AGENT_PAY_PROXY_URL=wss://proxy.agentvault.io/v1`.

    cd backend
    npm run brifuna:vault-check

Este diagnóstico solo hace `GET /v1/tokens` al host oficial; no abre checkout ni muestra credenciales, tokens de tarjeta, direcciones o datos personales. Compara el catálogo visible con una tarjeta de Brifuna, cero logins y cero wallets. Esa lectura no certifica los límites ni descarta permisos futuros más amplios: revisar también el alcance de la clave en el panel. En producción puede ejecutarse con `node dist/brifuna-vault-check.js`.

El 6 de diciembre se validó la clave real: una tarjeta con el nombre previsto, cero logins, cero wallets y modo de tarjeta de prueba desactivado. También se comprobó la conexión del navegador remoto con el SDK oficial:

    npm run brifuna:vault-check -- --browser

Esta opción abre únicamente la portada pública `https://reelmotion.ai/`, consulta el informe de sesión y la cierra. No obtiene un enlace de facturación, no hace clic, no rellena campos ni presenta pedidos. La prueba real devolvió `browserConnected`, `supplierPublicPageOpened` y `sessionClosed` verdaderos, con cero campos rellenados y cero cambios de credenciales. `checkoutVerified` sigue siendo falso. El código valida el host del proxy antes de enviar la clave y descarta el texto de errores del SDK para no exponer credenciales o URLs privadas. El SDK se instala desde la URL HTTPS oficial de Agent Vault; su integridad queda registrada en `backend/package-lock.json`.

La comprobación del MCP oficial de ReelMotion confirmó la herramienta `get_billing_url`, que entrega un enlace de recarga de cinco minutos. Solo se listaron herramientas: no se creó un enlace ni se inició un checkout. Los enlaces de facturación son credenciales temporales de la cuenta y deben mantenerse fuera de logs, repositorios y catálogos públicos.

Para la prueba real faltan los siguientes elementos:

1. ReelMotion registra su propio agente Self y comparte su ID, dirección pública y una prueba firmada que vincule ese agente con el proveedor. El agente de Paygrid no acredita a ReelMotion. La verificación del proveedor debe aceptar una prueba vigente y rechazar firmas inválidas o una vinculación alterada antes de autorizar el gasto.
2. El dueño de Brifuna configura directamente en Agent Vault su acceso a ReelMotion, su tarjeta, los destinos de uso, el límite por recarga y el presupuesto acumulado. La primera compra requiere su aprobación. Tarjeta, CVV y contraseña no se guardan en Brifuna ni se solicitan por chat.
3. Después de verificar al proveedor, Brifuna obtiene una cotización de recarga y un enlace nuevo, comprueba cuenta beneficiaria, créditos, moneda e importe y abre el checkout mediante Agent Vault. Un enlace temporal puede permitir el acceso al portal, pero no demuestra por sí mismo un inicio de sesión mediante Vault.
4. Agent Vault aplica las reglas y completa el checkout. CVV, 3-D Secure, OTP y cualquier aceptación de términos que requiera al dueño se completan por el dueño en la interfaz correspondiente.
5. Una recarga se considera entregada cuando coinciden el recibo de pago y la acreditación en la cuenta correcta de ReelMotion. Conservar un identificador de recarga propio, referencia del proveedor y estado pendiente/confirmado/incierto. Ante resultado incierto no repetir el pago: conciliar primero el checkout y la acreditación; un cambio de saldo aislado no prueba la recarga si también hubo generaciones concurrentes.

La reserva de créditos antes de aceptar el pago del cliente sigue vigente. Si no hay saldo suficiente, se completa la recarga y se vuelve a cotizar; no se cobra al cliente esperando que la compra del proveedor termine bien.

Este flujo está acordado, pero la automatización de recargas y la verificación del agente de ReelMotion todavía no están implementadas ni demostradas. No iniciar compras automáticas sin límites y aprobación configurados. La demo de Vault debe mostrar una operación permitida y el rechazo al alcanzar una regla. El pago con tarjeta al proveedor y la operación x402 en Celo se presentan como evidencias distintas.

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

El preflight no firma ni transmite transacciones ni genera imágenes. Revisa configuración, cadena, decimales USDC, esquema, catálogo, saldo y vigencia de Self. Firma y verifica una solicitud HTTP de diagnóstico, con una ruta y un propósito distintos de una compra, usando el mismo gateway que producción. Informa `selfAgentCount`, `selfAgentLimit` y `selfSignatureVerified`; conocer el ID o tener una prueba vigente no basta para pasar. Un fallo incluye `failedCheck` y, cuando corresponde, un código de aplicación o los nombres de campos inválidos; nunca imprime claves ni errores externos sin filtrar. El canario real sigue siendo necesario para probar credenciales de liquidación y entrega.

### Firmante Self y propietario del registro

La wallet de Paygrid `0x0AcF…30Ce` es propietaria del registro Self 172. El firmante registrado es `0xEf34…7316`: el helper histórico eligió el modo `linked`, que genera otra clave, y no implementó su exportación y guardado. Las claves habituales del backend y del agente no sustituyen esa clave de firma.

Se puede reutilizar 172 si se recupera su clave. Si se registra un firmante propio de Brifuna, mantener intactos el registro 172, la identidad ERC-8004 de Paygrid y las variables existentes `AGENT_*`, `BACKEND_WALLET_PRIVATE_KEY` y `SELF_AGENT_*` del MCP. Configurar únicamente `BRIFUNA_SELF_AGENT_ADDRESS` y `BRIFUNA_SELF_AGENT_PRIVATE_KEY` con la dirección nueva y su clave correspondiente. Guardar la sesión de registro y la clave fuera del repositorio, con permisos 0600; el operador completa personalmente la verificación en Self.

El gateway de Brifuna permite explícitamente hasta dos agentes de la misma persona. Conserva las verificaciones de firma, proveedor Self, vigencia, replay y los límites de solicitudes. Registrar un segundo agente incrementa el contador humano: servicios externos que conservan el límite predeterminado de uno pueden rechazar tanto al agente nuevo como al 172. Este ajuste de Brifuna no cambia sus políticas ni revoca identidades. Cambiar solamente la wallet o el modo de registro no evita ese contador.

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
