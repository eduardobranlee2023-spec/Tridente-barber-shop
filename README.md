# Tridente Shop

Tienda independiente para Tridente Shop, basada en Next.js App Router, TypeScript y un proyecto Supabase propio. El archivo original `Tridente-barber.html` se conserva y está disponible en `/Tridente-barber.html`; la nueva página de inicio usa la identidad visual negra y dorada del sitio.

## Alcance y datos pendientes

El HTML original presenta servicios de barbería, consultas y turnos por WhatsApp. No contiene un catálogo de productos físicos, precios, variantes, stock, zonas de entrega ni instrucciones de pago. Por eso:

- No se cargaron productos de ejemplo ni se transformaron los servicios en artículos de inventario.
- La tienda muestra un estado vacío hasta publicar productos reales.
- No hay opciones de pago, métodos de entrega ni zonas iniciales. El checkout se habilita cuando se carguen datos reales.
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

Aplicar `supabase/migrations/202612270001_tridente_shop.sql` al proyecto de Tridente desde el SQL Editor de Supabase. El archivo crea las tablas, RLS, índices y la función transaccional de checkout; puede ejecutarse otra vez sin duplicar las tablas o políticas. No carga datos comerciales.

La migración crea:

- `products`: datos genéricos, categoría libre y estado `active`.
- `product_variants`: presentación, precio entero en ARS, stock y estado.
- `store_settings`: nombre, contacto y opciones de pago visibles para clientes.
- `shipping_zones` y `shipping_options`: zonas, modalidad, costo e instrucciones.
- `orders`: datos del cliente, dirección, instantánea de artículos/precios, entrega, totales y estado.
- `create_tridente_order(jsonb)`: única operación usada por checkout; valida disponibilidad, bloquea las variantes, descuenta stock y registra el pedido en una transacción.

No se crea bucket de comprobantes: ese flujo no está habilitado. RLS permite lectura pública únicamente de productos/variantes activos, configuración pública y zonas/opciones habilitadas. No hay políticas públicas para `orders`. Solo el rol de servidor `service_role` puede ejecutar la función de checkout o acceder a pedidos. Nunca usar ese rol en componentes cliente.

Los métodos admitidos son `pilot`, `pickup`, `branch` y `home`. `pickup` usa una opción sin zona; los demás requieren zona habilitada. El envío `home` además exige calle y número, localidad y provincia. El estado inicial es `PENDING_VERIFICATION`; los estados compatibles son `PENDING_VERIFICATION`, `PAID`, `SHIPPED` y `CANCELLED`.

### Cargar configuración y catálogo

Usar el panel central autenticado o una operación administrativa protegida del lado servidor para cargar los datos reales:

1. Insertar/actualizar la fila `store_settings` con `id = 1`. `payment_methods` es un arreglo de opciones activas con `id`, `label`, `instructions` y `active`. Las instrucciones son públicas: incluir únicamente la información que se deba mostrar al cliente, nunca credenciales privadas.
2. Crear zonas en `shipping_zones` y opciones en `shipping_options` con métodos válidos, zona, precio entero ARS, etiqueta e instrucciones. Activar solo las que el negocio pueda cumplir.
3. Crear productos con sus categorías reales y variantes. Cargar precios y stock correctos; activar productos y variantes únicamente al estar listos para la venta.
4. Verificar los resultados desde el catálogo y hacer un pedido de prueba controlado antes de abrir ventas.

Los valores predeterminados dejan productos, zonas y opciones inactivos. No hay cuentas administrativas ni credenciales débiles de ejemplo.

Antes de vender, configurar límites de solicitudes en Vercel Firewall para `/api/orders` y vigilar errores de checkout. La aplicación limita cada cuerpo a 24 KiB; los límites de solicitudes por IP dependen de la configuración del entorno de despliegue.

## Variables de entorno y Vercel

Copiar `.env.example` a `.env.local` en desarrollo. Configurar en el proyecto Vercel **independiente de Tridente**:

- `NEXT_PUBLIC_SUPABASE_URL`: URL del Supabase de Tridente.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: clave pública/anon de ese proyecto.
- `SUPABASE_SERVICE_ROLE_KEY`: clave privada, solo para rutas del servidor de Tridente. No anteponer `NEXT_PUBLIC_`.
- `NEXT_PUBLIC_SITE_URL`: URL pública del sitio Tridente.

Los valores del `.env.example` son marcadores ficticios; reemplazarlos desde el panel seguro de Supabase/Vercel, sin versionar claves. No se debe compartir ni subir el archivo `.env.local`.

Desplegar el directorio como un proyecto Vercel propio, seleccionar el preset Next.js, configurar las cuatro variables por entorno y volver a desplegar después de guardarlas. El proyecto Arabian Parfums no debe reutilizar la base ni las variables privadas de esta tienda.

## Integración futura con el panel central Arabian Parfums

No se modificó el panel central. El repositorio Arabian Parfums no está disponible en esta carpeta y no se declara que ya controle Tridente. La URL suministrada para el repositorio de Tridente existe pero está vacía; este trabajo se realizó sobre el HTML local.

La opción preparada es una conexión del servidor del panel central directamente a la base independiente de Tridente. En el proyecto Vercel de **Arabian Parfums**, configurar solamente como variables privadas:

- `TRIDENTE_SUPABASE_URL`
- `TRIDENTE_SUPABASE_SERVICE_ROLE_KEY`

No incluirlas en variables `NEXT_PUBLIC_*` ni compartirlas con el proyecto cliente público. El panel debe mantener una lista permitida de tiendas (`arabian-parfums` y `tridente-shop`), derivar la conexión de esa lista fija y comprobar la sesión/permisos del administrador en cada operación. Nunca aceptar URL, nombre de tabla o credencial desde el navegador. Su servidor puede usar el cliente Supabase privado de Tridente para operar estas tablas:

- Productos y variantes: `products`, `product_variants`.
- Configuración y entrega: `store_settings`, `shipping_zones`, `shipping_options`.
- Pedidos: `orders`; actualizar su `status` a uno de los estados admitidos.
- Para crear pedidos públicos, Tridente usa exclusivamente `/api/orders`, que invoca la función `create_tridente_order`; el panel no debe confiar en totales enviados por el cliente.

Cambios aún necesarios en el repositorio Arabian Parfums:

1. Agregar el selector de tienda y un adaptador de servidor por tienda con la lista permitida explícita.
2. Incorporar conexión privada a Supabase Tridente, preservar el aislamiento de datos y validar permisos/sesión antes de cada lectura o escritura administrativa.
3. Adaptar formularios y vistas a categorías genéricas, variantes y campos de Tridente; no reutilizar alias/CBU, configuración, datos ni supuestos de perfumes.
4. Probar CRUD de productos/variantes y configuración, consulta/actualización de pedidos, aislamiento entre tiendas y autorización de usuarios sin permisos.
5. Configurar las dos variables privadas anteriores en Vercel Arabian y desplegar primero a un entorno de prueba.

No existe una API administrativa pública de Tridente ni una ruta protegida por un secreto en URL. Si más adelante se prefiere una API servidor-a-servidor, definir autenticación firmada, expiración/antirrepetición, límites y permisos por operación antes de implementarla.

## Validaciones y pasos pendientes

Las comprobaciones automáticas (`lint`, `typecheck`, `test`, `build`) se ejecutan durante la preparación de esta entrega. La prueba unitaria del esquema de checkout rechaza precios/totales enviados por el navegador, variantes duplicadas y cantidades fuera de límite. La creación real del pedido, las consultas RLS y las pruebas de concurrencia requieren un proyecto Supabase de Tridente y datos/configuración reales. Sin esas credenciales no se afirma que el checkout haya sido probado contra Supabase.

Antes de vender, el dueño debe aportar los productos, precios, variantes, stock, zonas y costos reales, instrucciones públicas de pago, y configurar sus credenciales de Supabase/Vercel directamente en sus paneles seguros. Después deben probarse, con datos ficticios, el flujo válido, el stock agotado, una opción/zona deshabilitada, un medio de pago inválido, cantidades inválidas, intentos de manipulación del navegador, permisos públicos de pedidos y pedidos simultáneos.
