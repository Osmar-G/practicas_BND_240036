# Matriz de roles y permisos

La API usa siete roles funcionales tomados de la guía de la Unidad 3. Seis se almacenan en `db_users.role`; `not_registered` identifica al visitante anónimo y nunca se guarda en la base.

| Rol | Propósito |
|---|---|
| `superadmin` | Administración integral, asignación de roles (incluido `superadmin`) y auditoría completa. |
| `admin` | Operación general: usuarios, catálogo, pedidos, pagos, posventa y bitácoras. |
| `seller` | Productos propios, sus ventas, envíos y seguimiento de pedidos donde es vendedor. |
| `buyer` | Compra, perfil, domicilios, pedidos, pagos, reseñas y posventa propia. |
| `support` | Consulta y soporte; puede resolver cancelaciones, moderar reseñas y administrar catálogos auxiliares. |
| `common` | Cuenta recién registrada; opera el flujo de comprador sin privilegios administrativos. |
| `not_registered` | Visitante anónimo: solo lectura pública y registro/login. |

## Matriz por capacidad

| Capacidad | superadmin | admin | seller | buyer | support | common | not_registered |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Catálogo, categorías, reseñas y estados (lectura) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Registro e inicio de sesión | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Perfil propio | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Domicilios propios | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Carrito y checkout | ✅ | ✅ | ✅* | ✅ | ✅ | ✅ | — |
| Pedidos propios como comprador | ✅ | ✅ | ✅* | ✅ | ✅ | ✅ | — |
| Ventas y pedidos como vendedor | ✅ | ✅ | ✅ | — | ✅ | — | — |
| Crear/editar productos | ✅ | ✅ | ✅ (propios) | — | ✅ | — | — |
| Asignar vendedores a productos | ✅ | ✅ | ✅ (propios) | — | ✅ | — | — |
| Crear/editar categorías | ✅ | ✅ | — | — | ✅ | — | — |
| Listar y consultar usuarios | ✅ | ✅ | — | — | ✅ | — | — |
| Crear/editar/eliminar usuarios | ✅ | ✅ | — | — | — | — | — |
| Asignar rol `superadmin` | ✅ | — | — | — | — | — | — |
| Crear pagos de sus pedidos | ✅ | ✅ | ✅* | ✅ | ✅ | ✅ | — |
| Ver pagos de pedidos propios | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Registrar reembolsos | ✅ | ✅ | — | — | ✅ | — | — |
| Crear envíos de sus ventas | ✅ | ✅ | ✅ | — | ✅ | — | — |
| Actualizar seguimiento | ✅ | ✅ | ✅ (sus ventas) | — | ✅ | — | — |
| Consultar seguimiento | ✅ | ✅ | ✅ | ✅ (propios) | ✅ | ✅ | — |
| Solicitar devolución/cancelación | ✅ | ✅ | ✅* | ✅ | ✅ | ✅ | — |
| Resolver devolución/cancelación | ✅ | ✅ | ✅ (sus ventas) | — | ✅ | — | — |
| Reseñar productos | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Moderar reseñas | ✅ | ✅ | — | — | ✅ | — | — |
| Lista de deseos y métodos de pago propios | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Bitácoras y trazas (`/logs`) | ✅ | ✅ | — | — | ✅ | — | — |
| Administrar tipos de método de pago | ✅ | ✅ | — | — | ✅ | — | — |

`*` En el flujo de pedidos, un `seller` solo puede operar con `seller_id` igual a su propio ID. Los roles staff (`superadmin`, `admin`, `support`) pueden indicar otro comprador o vendedor.

## Reglas de propiedad

- **Usuarios y perfiles:** un usuario solo accede a su propio perfil, domicilios y métodos de pago; el staff puede consultar los de cualquier usuario.
- **Pedidos:** el comprador propietario (`buyer_ID`), el vendedor (`seller_ID`) y el staff pueden consultarlos. El comprador solo puede cancelar pedidos en estado `Pending` o `Accepted`.
- **Pagos:** el comprador puede registrar y confirmar/reportar pagos de sus pedidos; el vendedor los consulta; el staff administra.
- **Envíos, devoluciones y cancelaciones:** el vendedor del pedido o el staff resuelven; el comprador solicita devoluciones/cancelaciones.
- **Reseñas:** cada usuario administra las suyas; el staff puede ocultar o eliminar cualquier reseña.
- **Seguimiento:** el comprador solo consulta; el vendedor del pedido y el staff crean o actualizan eventos.
- **Bitácoras:** solo `superadmin`, `admin` y `support`.

## Implementación

- El token JWT incluye `ID`, `email`, `nick` y `role`, pero en cada petición el middleware recarga el usuario y su rol desde `db_users`; si la cuenta se desactiva o cambia de rol, el token anterior deja de tener los privilegios previos.
- El registro público fuerza `common`; cualquier rol enviado en el cuerpo se ignora.
- Solo un `superadmin` puede asignar el rol `superadmin`.
- Un administrador no puede modificar ni dar de baja a un `superadmin`.
- Nadie puede desactivar ni eliminar su propia cuenta desde la API.
- La autorización se valida en los servicios, no solo en las rutas, para que un endpoint reutilizado no exponga datos por error.
