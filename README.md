# Tridente Shop

Tienda independiente para Tridente Shop, basada en Next.js App Router, TypeScript y un proyecto Supabase propio. El archivo original `Tridente-barber.html` se conserva y está disponible en `/Tridente-barber.html`; la nueva página de inicio usa la identidad visual negra y dorada del sitio.

## Alcance y datos pendientes

El HTML original presenta servicios de barbería, consultas y turnos por WhatsApp. No contiene un catálogo de productos físicos, precios, variantes, stock, zonas de entrega ni instrucciones de pago. Por eso:

- No se cargaron productos de ejemplo ni se transformaron los servicios en artículos de inventario.
- La tienda muestra un estado vacío hasta publicar productos reales.
- Los productos y pedidos están en la base de Tridente; las zonas, tarifas de piloto, retiro en Monte Grande y datos de transferencia se sincronizan desde la configuración de Arabian Parfums.
- No se implementó una pasarela ni carga de comprobantes: el HTML no describe un flujo de comprobantes. Los pedidos creados quedan `PENDING_VERIFICATION`; el cliente no recibe una confirmación si falla la operación.
- Los precios se expresan en pesos argentinos sin decimales. La tienda calcula un estimado visible; el servidor vuelve a verificar precios, stock, configuración y total al crear el pedido.

## Desarrollo local

Requisitos: Node.js 22.6 o posterior y npm.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Sin variables válidas de Supabase, la página permite ver la estructura y el estado pendiente de configuración, pero `/api/catalog` informa que la conexión falta y no se pueden confirmar pedidos.

Comprobaciones disponibles:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

## Proyecto Supabase de Tridente

Crear un proyecto Supabase separado, dedicado a Tridente. No apuntar esta aplicación al proyecto de Arabian Parfums.

### Migración

Aplicar `supabase/migrations/202612270001_tridente_shop.sql`, `supabase/migrations/202612280001_shipping_zone_coordinates.sql` y `supabase/migrations/202612280002_order_management.sql` al proyecto de Tridente desde el SQL Editor de Supabase. La primera migración crea las tablas, RLS, índices y la función transaccional de checkout; las siguientes agregan los datos geográficos, el número de pedido y el seguimiento. Pueden ejecutarse otra vez sin duplicar objetos. No cargan productos ni datos comerciales.

La migración crea:

- `products`: datos genéricos, categoría libre y estado `active`.
- `product_variants`: presentación, precio entero en ARS, stock y estado.
- `store_settings`: nombre, contacto y opciones de pago visibles para clientes.
- `shipping_zones` y `shipping_options`: zonas, modalidad, costo e instrucciones.
- `orders`: datos del cliente, dirección, instantánea de artículos/precios, entrega, totales y estado.
- `create_tridente_order(jsonb)`: única operación usada por checkout; valida disponibilidad, bloquea las variantes, descuenta stock y registra el pedido en una transacción.

No se crea bucket de comprobantes: ese flujo no está habilitado. RLS permite lectura pública únicamente de productos/variantes activos, configuración pública y zonas/opciones habilitadas. No hay políticas públicas para `orders`. Solo una clave secreta de servidor (`sb_secret_...`) puede ejecutar la función de checkout o acceder a pedidos. Nunca usarla en componentes cliente.

El checkout usa las opciones compartidas: envío por piloto con la tarifa de cada zona y retiro sin cargo en el local de Monte Grande. El flujo muestra el mapa de zonas y los datos estructurados de transferencia (alias, titular y CBU/CVU) sincronizados desde Arabian. Para completar el pedido se solicitan datos de contacto y dirección. El estado inicial es `PENDING_VERIFICATION`; los estados compatibles son `PENDING_VERIFICATION`, `PAID`, `SHIPPED` y `CANCELLED`.

### Cargar configuración y catálogo

Usar el panel central autenticado para administrar los datos:

1. Configurar zonas, tarifas de piloto y datos de transferencia en Arabian Parfums. Al guardar o abrir la sección Tridente del panel, esos valores se sincronizan a la base de Tridente.
2. Crear productos con sus categorías reales y variantes en Tridente. Se publican automáticamente, igual que en Arabian; cargá el precio y el stock correctos antes de guardarlos. Se puede desactivar el producto completo desde el panel.
3. Verificar el catálogo y hacer un pedido de prueba controlado antes de abrir ventas.

En el panel se pueden subir varias imágenes por producto desde el equipo o pegarlas con `Ctrl + V`; se guardan en un bucket público de imágenes del proyecto Supabase de Tridente, creado al primer uso. También se puede ingresar una URL manualmente.

La migración no carga productos ni opciones comerciales. El panel publica los productos al crearlos; la sincronización activa solo las zonas con tarifas configuradas y el retiro en el local. No hay cuentas administrativas ni credenciales débiles de ejemplo.

Antes de vender, configurar límites de solicitudes en Vercel Firewall para `/api/orders` y vigilar errores de checkout. La aplicación limita cada cuerpo a 24 KiB; los límites de solicitudes por IP dependen de la configuración del entorno de despliegue.

## Variables de entorno y Vercel

Copiar `.env.example` a `.env.local` en desarrollo. Usar las claves API nuevas de Supabase:

- `NEXT_PUBLIC_SUPABASE_URL`: URL del Supabase de Tridente.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: clave pública `sb_publishable_...`.
- `SUPABASE_SECRET_KEY`: clave privada `sb_secret_...`, solo para rutas del servidor. Nunca anteponer `NEXT_PUBLIC_`.
- `NEXT_PUBLIC_SITE_URL`: URL pública del sitio Tridente.
- `ARABIAN_ORDER_WEBHOOK_URL`: URL de Arabian que recibe la notificación interna de nuevos pedidos.
- `ARABIAN_ORDER_WEBHOOK_SECRET`: secreto compartido con `TRIDENTE_ORDER_WEBHOOK_SECRET` de Arabian; solo del lado servidor.

El proyecto Supabase de Tridente tiene deshabilitadas las claves legacy `anon`/`service_role`; las claves JWT antiguas que empiezan con `eyJ` no funcionarán. Crear/usar las claves `sb_publishable_...` y `sb_secret_...` en Supabase y configurarlas en `.env.local` o Vercel. Los valores del `.env.example` son marcadores ficticios; nunca versionar claves ni compartir `.env.local`.

Desplegar el directorio como un proyecto Vercel propio, seleccionar el preset Next.js, configurar las seis variables por entorno y volver a desplegar después de guardarlas. El mismo secreto aleatorio debe estar en `ARABIAN_ORDER_WEBHOOK_SECRET` de Tridente y `TRIDENTE_ORDER_WEBHOOK_SECRET` de Arabian; nunca usar una clave de Supabase como secreto del webhook. En el proyecto Vercel de Tridente, usar las claves de la base de Tridente. El proyecto Arabian Parfums no debe reutilizar esas variables como sus propias claves de tienda.

## Integración con el panel central Arabian Parfums

El panel central de Arabian Parfums tiene un selector de tienda y una sección Tridente para administrar productos/variantes, pedidos, pagos, zonas y costos de entrega. La base sigue siendo independiente: el servidor del panel consulta la base de Tridente directamente; el navegador no recibe la clave secreta.

En el proyecto Vercel de **Arabian Parfums**, configurar como variables privadas:

- `TRIDENTE_SUPABASE_URL`
- `TRIDENTE_SUPABASE_SECRET_KEY`: clave `sb_secret_...` de Tridente, no la clave de Arabian.

No incluir la clave secreta en variables `NEXT_PUBLIC_*` ni en el proyecto público de Tridente. Las operaciones administrativas comprueban la sesión de admin existente y usan rutas fijas de servidor para Tridente; nunca aceptar una URL, tabla o credencial desde el navegador. El servidor opera estas tablas:

- Productos y variantes: `products`, `product_variants`.
- Configuración y entrega: `store_settings`, `shipping_zones`, `shipping_options`.
- Pedidos: `orders`; actualizar su `status` a uno de los estados admitidos.
- Para crear pedidos públicos, Tridente usa exclusivamente `/api/orders`, que invoca la función `create_tridente_order`; el panel no debe confiar en totales enviados por el cliente.

La interfaz central gestiona categorías genéricas y presenta cada variante con precio y stock. Los productos nuevos se crean con una o más variantes inactivas; publicar requiere activar al menos una variante y el producto. No existe una API administrativa pública de Tridente ni una clave secreta expuesta al navegador.

## Validaciones y pasos pendientes

Las comprobaciones automáticas (`lint`, `typecheck`, `test`, `build`) se ejecutan durante la preparación de esta entrega. La prueba unitaria del esquema de checkout rechaza precios/totales enviados por el navegador, variantes duplicadas y cantidades fuera de límite. La creación real del pedido, las consultas RLS y las pruebas de concurrencia requieren un proyecto Supabase de Tridente y datos/configuración reales. Sin esas credenciales no se afirma que el checkout haya sido probado contra Supabase.

Antes de vender, el dueño debe aportar los productos, precios, variantes, stock, zonas y costos reales, instrucciones públicas de pago, y configurar sus credenciales de Supabase/Vercel directamente en sus paneles seguros. Después deben probarse, con datos ficticios, el flujo válido, el stock agotado, una opción/zona deshabilitada, un medio de pago inválido, cantidades inválidas, intentos de manipulación del navegador, permisos públicos de pedidos y pedidos simultáneos.
