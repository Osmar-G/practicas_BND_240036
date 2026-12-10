// ============================================================================
// 05_views.js · Cinco vistas de reporte sobre las colecciones
//
// Se recrean con createView para reflejar siempre el esquema vigente:
//   vw_domicilios_por_usuario
//   vw_resenas_por_producto
//   vw_seguimiento_actual
//   vw_bitacora_por_rol
//   vw_actividad_diaria
// ============================================================================

const targetDb = process.env.MONGO_DB_NAME || 'ecommerce_nosql';
const target = db.getSiblingDB(targetDb);

function recreateView(name, source, pipeline) {
  const existing = target.getCollectionInfos({ name, type: 'view' }).length > 0;
  if (existing) target.getCollection(name).drop();
  target.createView(name, source, pipeline);
  print(`Vista ${name} recreada sobre ${source}`);
}

recreateView('vw_domicilios_por_usuario', 'col_users_adress', [
  { $match: { status: 'active' } },
  {
    $group: {
      _id: '$user_id',
      total_domicilios: { $sum: 1 },
      predeterminados: { $sum: { $cond: ['$is_default', 1, 0] } },
      ciudades: { $addToSet: '$city' },
      ultima_actualizacion: { $max: '$updated_at' }
    }
  },
  {
    $project: {
      _id: 0,
      user_id: '$_id',
      total_domicilios: 1,
      predeterminados: 1,
      ciudades: 1,
      ultima_actualizacion: 1
    }
  },
  { $sort: { user_id: 1 } }
]);

recreateView('vw_resenas_por_producto', 'col_products_reviews', [
  { $match: { status: 'active' } },
  {
    $group: {
      _id: '$product_id',
      total_resenas: { $sum: 1 },
      calificacion_promedio: { $avg: '$rating' },
      resenas_verificadas: { $sum: { $cond: ['$verified_purchase', 1, 0] } },
      ultima_resena: { $max: '$created_at' }
    }
  },
  {
    $project: {
      _id: 0,
      product_id: '$_id',
      total_resenas: 1,
      calificacion_promedio: { $round: ['$calificacion_promedio', 2] },
      resenas_verificadas: 1,
      ultima_resena: 1
    }
  },
  { $sort: { calificacion_promedio: -1, total_resenas: -1 } }
]);

recreateView('vw_seguimiento_actual', 'col_shipment_tracking', [
  { $match: { status: 'active' } },
  {
    $project: {
      _id: 0,
      order_id: 1,
      shipment_id: 1,
      carrier: 1,
      tracking_number: 1,
      current_status: 1,
      total_eventos: { $size: { $ifNull: ['$events', []] } },
      ultimo_evento: { $arrayElemAt: ['$events', -1] },
      actualizado: '$updated_at'
    }
  },
  { $sort: { order_id: 1 } }
]);

recreateView('vw_bitacora_por_rol', 'col_logs', [
  {
    $group: {
      _id: {
        actor_role: { $ifNull: ['$actor_role', 'not_registered'] },
        operation: { $ifNull: ['$operation', 'UNKNOWN'] },
        outcome: { $ifNull: ['$outcome', 'UNKNOWN'] }
      },
      total: { $sum: 1 },
      ultimo_evento: { $max: '$occurred_at' }
    }
  },
  {
    $project: {
      _id: 0,
      actor_role: '$_id.actor_role',
      operation: '$_id.operation',
      outcome: '$_id.outcome',
      total: 1,
      ultimo_evento: 1
    }
  },
  { $sort: { actor_role: 1, operation: 1, outcome: 1 } }
]);

recreateView('vw_actividad_diaria', 'col_logs', [
  { $match: { occurred_at: { $type: 'date' } } },
  {
    $group: {
      _id: {
        fecha: { $dateToString: { format: '%Y-%m-%d', date: '$occurred_at' } },
        coleccion: { $ifNull: ['$collection', 'sin_coleccion'] },
        motor: { $ifNull: ['$engine', 'api'] }
      },
      total: { $sum: 1 },
      errores: { $sum: { $cond: [{ $eq: ['$outcome', 'ERROR'] }, 1, 0] } },
      denegados: { $sum: { $cond: [{ $eq: ['$outcome', 'DENIED'] }, 1, 0] } }
    }
  },
  {
    $project: {
      _id: 0,
      fecha: '$_id.fecha',
      coleccion: '$_id.coleccion',
      motor: '$_id.motor',
      total: 1,
      errores: 1,
      denegados: 1
    }
  },
  { $sort: { fecha: -1, coleccion: 1 } }
]);

print('Cinco vistas creadas. Consulta: db.getCollectionNames().filter((n) => n.startsWith("vw_")).');
