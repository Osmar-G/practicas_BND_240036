'use strict';

const { z } = require('zod');

const addressSchema = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    address_label: z.string().trim().min(1).max(100).optional(),
    recipient_name: z.string().trim().min(1).max(150),
    phone: z.string().trim().max(25).optional(),
    recipient_phone: z.string().trim().max(25).optional(),
    street: z.string().trim().min(1).max(200),
    exterior_number: z.string().trim().max(30).optional(),
    interior_number: z.string().trim().max(30).optional(),
    neighborhood: z.string().trim().max(120).optional(),
    city: z.string().trim().min(1).max(120),
    state: z.string().trim().min(1).max(120),
    country: z.string().trim().min(2).max(2).default('MX'),
    postal_code: z.string().trim().min(3).max(12),
    references: z.string().trim().max(500).optional(),
    delivery_instructions: z.string().trim().max(500).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    is_default: z.boolean().optional()
  })
  .strict();

const reviewCreateSchema = z
  .object({
    product_id: z.number().int().positive().optional(),
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().max(150).optional(),
    comment: z.string().trim().max(2000).optional(),
    verified_purchase: z.boolean().optional()
  })
  .strict();

const reviewUpdateSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    title: z.string().trim().max(150).optional(),
    comment: z.string().trim().max(2000).optional(),
    status: z.enum(['active', 'hidden', 'removed']).optional()
  })
  .strict();

const trackingCreateSchema = z
  .object({
    shipment_id: z.number().int().positive().optional(),
    carrier: z.string().trim().max(100).optional(),
    tracking_number: z.string().trim().max(150).optional(),
    status: z.string().trim().max(40).default('PENDIENTE'),
    description: z.string().trim().max(500).optional(),
    location: z.string().trim().max(200).optional(),
    occurred_at: z.coerce.date().optional()
  })
  .strict();

const trackingUpdateSchema = z
  .object({
    status: z.string().trim().max(40).optional(),
    description: z.string().trim().max(500).optional(),
    location: z.string().trim().max(200).optional(),
    carrier: z.string().trim().max(100).optional(),
    tracking_number: z.string().trim().max(150).optional(),
    occurred_at: z.coerce.date().optional(),
    add_event: z.boolean().optional()
  })
  .strict();

const TRACKING_STATUSES = ['PENDIENTE', 'PREPARANDO', 'EN_TRANSITO', 'ENTREGADO', 'FALLIDO', 'DEVUELTO'];

function normalizeTrackingStatus(value) {
  const raw = String(value || '').trim().toUpperCase().replace(/\s+/g, '_');
  const aliases = {
    PENDING: 'PENDIENTE',
    PREPARING: 'PREPARANDO',
    IN_TRANSIT: 'EN_TRANSITO',
    DELIVERED: 'ENTREGADO',
    FAILED: 'FALLIDO',
    RETURNED: 'DEVUELTO',
    ENVIADO: 'EN_TRANSITO',
    CANCELADO: 'FALLIDO'
  };
  const normalized = aliases[raw] || raw;
  if (!TRACKING_STATUSES.includes(normalized)) {
    const error = new Error(`Estado de seguimiento invalido. Valores permitidos: ${TRACKING_STATUSES.join(', ')}`);
    error.status = 422;
    error.code = 'INVALID_TRACKING_STATUS';
    throw error;
  }
  return normalized;
}

module.exports = {
  addressSchema,
  reviewCreateSchema,
  reviewUpdateSchema,
  trackingCreateSchema,
  trackingUpdateSchema,
  TRACKING_STATUSES,
  normalizeTrackingStatus
};
