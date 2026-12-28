import type {
  CatalogProduct,
  CategoryRecord,
  CouponRecord,
  OrderInternalRecord,
  OrderRecord,
  ProductInternalCost,
  QuestionRecord,
  ReviewRecord,
  ShippingZone,
  StoreSettings,
  UserProfile,
} from '../types/kajufa';

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvString(headers: string[], rows: unknown[][]): string {
  const headLine = headers.map(csvCell).join(',');
  const bodyLines = rows.map((row) => row.map(csvCell).join(','));
  // UTF-8 BOM makes Excel display PKR symbols and Urdu/special characters cleanly
  return `\uFEFF${[headLine, ...bodyLines].join('\r\n')}`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Exports Kajufa catalog in a format directly re-importable by csvImporter.ts
 * while preserving wholesale costs, margins, discounts, and active status.
 */
export function exportProductsCsv(
  products: CatalogProduct[],
  internalsMap: Record<string, ProductInternalCost>,
  options?: { onlyActive?: boolean; categorySlug?: string }
): number {
  const filtered = products.filter((p) => {
    if (options?.onlyActive && !p.isActive) return false;
    if (options?.categorySlug && options.categorySlug !== 'all' && p.categorySlug !== options.categorySlug) {
      return false;
    }
    return true;
  });

  const headers = [
    'sku',
    'title',
    'category',
    'category_slug',
    'sub_category',
    'base_price_pkr',
    'margin_type',
    'margin_value',
    'discount_basis',
    'discount_percent',
    'compare_at_price_pkr',
    'final_unit_price_pkr',
    'estimated_profit_pkr',
    'stock_qty',
    'low_stock_threshold',
    'weight_grams',
    'cod_available',
    'delivery_window',
    'is_active',
    'supplier_name',
    'supplier_sku',
    'markaz_url',
    'image_url',
    'all_images',
    'short_description',
    'description',
    'last_verified_at',
  ];

  const rows = filtered.map((p) => {
    const info = internalsMap[p.id];
    const baseCost = info?.basePricePkr ?? 0;
    const estProfit = Math.round(p.finalUnitPricePkr - baseCost);
    return [
      p.sku,
      p.title,
      p.categoryName,
      p.categorySlug,
      p.subCategory,
      baseCost,
      info?.marginType ?? 'percent',
      info?.profitMarginValue ?? 0,
      info?.discountBasis ?? 'base_plus_margin',
      p.productDiscountPercent,
      p.compareAtPricePkr,
      p.finalUnitPricePkr,
      estProfit,
      p.stockQty,
      p.lowStockThreshold,
      p.weightGrams,
      p.codAvailable ? 'true' : 'false',
      p.deliveryWindowText,
      p.isActive ? 'true' : 'false',
      info?.supplierName ?? 'Markaz',
      info?.supplierSku ?? p.sku,
      info?.markazUrl ?? '',
      p.images[0] ?? '',
      p.images.join(' | '),
      p.shortDescription,
      p.description,
      p.lastVerifiedAt ?? '',
    ];
  });

  const csv = buildCsvString(headers, rows);
  downloadTextFile(`kajufa-products-${dateStamp()}.csv`, csv, 'text/csv;charset=utf-8;');
  return filtered.length;
}

export function exportOrdersCsv(
  orders: OrderRecord[],
  orderInternalsMap: Record<string, OrderInternalRecord>,
  statusFilter = 'all'
): number {
  const filtered = statusFilter === 'all' ? orders : orders.filter((o) => o.status === statusFilter);
  const headers = [
    'order_number',
    'created_at',
    'status',
    'payment_method',
    'recipient_name',
    'phone',
    'city',
    'street_address',
    'landmark',
    'item_count',
    'subtotal_pkr',
    'product_discount_pkr',
    'coupon_code',
    'coupon_discount_pkr',
    'shipping_fee_pkr',
    'total_payable_pkr',
    'supplier_cost_pkr',
    'expected_net_profit_pkr',
    'tracking_number',
    'supplier_reference',
    'admin_notes',
  ];

  const rows = filtered.map((o) => {
    const intRec = orderInternalsMap[o.id];
    return [
      o.orderNumber,
      o.createdAt ?? '',
      o.status,
      o.paymentMethod,
      o.recipientName,
      o.phone,
      o.city,
      o.streetAddress,
      o.landmark ?? '',
      o.itemCount,
      o.subtotalPkr,
      o.productDiscountTotalPkr ?? 0,
      o.couponCode ?? '',
      o.couponDiscountPkr ?? 0,
      o.shippingFeePkr ?? 0,
      o.totalPayablePkr,
      intRec?.supplierCostTotalPkr ?? '',
      intRec?.expectedNetProfitPkr ?? '',
      o.trackingNumber ?? '',
      intRec?.supplierReference ?? '',
      intRec?.adminNotes ?? '',
    ];
  });

  const csv = buildCsvString(headers, rows);
  downloadTextFile(`kajufa-orders-${statusFilter}-${dateStamp()}.csv`, csv, 'text/csv;charset=utf-8;');
  return filtered.length;
}

export function exportCouponsCsv(coupons: CouponRecord[]): number {
  const headers = [
    'code',
    'description',
    'discount_type',
    'discount_value',
    'min_subtotal_pkr',
    'max_discount_pkr',
    'eligible_category_slug',
    'eligible_product_id',
    'first_order_only',
    'usage_count_total',
    'usage_limit_total',
    'usage_limit_per_user',
    'starts_at',
    'expires_at',
    'is_active',
  ];
  const rows = coupons.map((c) => [
    c.code,
    c.description,
    c.discountType,
    c.discountValue,
    c.minSubtotalPkr,
    c.maxDiscountPkr ?? '',
    c.eligibleCategorySlug ?? '',
    c.eligibleProductId ?? '',
    c.firstOrderOnly ? 'true' : 'false',
    c.usageCountTotal ?? 0,
    c.usageLimitTotal ?? '',
    c.usageLimitPerUser ?? 1,
    c.startsAt ?? '',
    c.expiresAt ?? '',
    c.isActive ? 'true' : 'false',
  ]);
  downloadTextFile(`kajufa-coupons-${dateStamp()}.csv`, buildCsvString(headers, rows), 'text/csv;charset=utf-8;');
  return coupons.length;
}

export function exportCustomersCsv(profiles: UserProfile[], orders: OrderRecord[]): number {
  const spendByUser = new Map<string, { count: number; total: number }>();
  orders.forEach((o) => {
    if (o.status === 'cancelled' || o.status === 'returned') return;
    const prev = spendByUser.get(o.userId) ?? { count: 0, total: 0 };
    spendByUser.set(o.userId, { count: prev.count + 1, total: prev.total + o.totalPayablePkr });
  });
  const headers = [
    'user_id',
    'full_name',
    'email',
    'phone',
    'role',
    'default_city',
    'default_region',
    'default_address',
    'completed_orders_count',
    'live_orders_count',
    'lifetime_spend_pkr',
    'created_at',
  ];
  const rows = profiles.map((p) => {
    const stat = spendByUser.get(p.id) ?? { count: 0, total: 0 };
    return [
      p.id,
      p.fullName ?? '',
      p.email ?? '',
      p.phone ?? '',
      p.role,
      p.defaultCity ?? '',
      p.defaultRegion ?? '',
      p.defaultAddress ?? '',
      p.completedOrdersCount ?? 0,
      stat.count,
      Math.round(stat.total),
      p.createdAt ?? '',
    ];
  });
  downloadTextFile(`kajufa-customers-${dateStamp()}.csv`, buildCsvString(headers, rows), 'text/csv;charset=utf-8;');
  return profiles.length;
}

export function exportReviewsCsv(reviews: ReviewRecord[], questions: QuestionRecord[]): number {
  const headers = ['type', 'id', 'product_id', 'author_name', 'rating', 'verified_buyer', 'content', 'reply', 'created_at'];
  const rows: unknown[][] = [
    ...reviews.map((r) => [
      'review',
      r.id,
      r.productId,
      r.authorName,
      r.rating,
      r.isVerifiedBuyer ? 'true' : 'false',
      r.comment,
      '',
      r.createdAt ?? '',
    ]),
    ...questions.map((q) => [
      'question',
      q.id,
      q.productId,
      q.authorName,
      '',
      '',
      q.question,
      q.answer ?? '',
      q.createdAt ?? '',
    ]),
  ];
  downloadTextFile(`kajufa-reviews-qa-${dateStamp()}.csv`, buildCsvString(headers, rows), 'text/csv;charset=utf-8;');
  return rows.length;
}

export function exportFullBackupJson(payload: {
  settings: StoreSettings;
  categories: CategoryRecord[];
  products: CatalogProduct[];
  productInternals: Record<string, ProductInternalCost>;
  shippingZones: ShippingZone[];
  coupons: CouponRecord[];
  orders: OrderRecord[];
  orderInternals: Record<string, OrderInternalRecord>;
  profiles: UserProfile[];
  reviews: ReviewRecord[];
  questions: QuestionRecord[];
}): void {
  const backup = {
    exportedAt: new Date().toISOString(),
    brand: payload.settings.brandName,
    schemaVersion: 1,
    counts: {
      categories: payload.categories.length,
      products: payload.products.length,
      shippingZones: payload.shippingZones.length,
      coupons: payload.coupons.length,
      orders: payload.orders.length,
      customers: payload.profiles.length,
      reviews: payload.reviews.length,
      questions: payload.questions.length,
    },
    ...payload,
  };
  downloadTextFile(
    `kajufa-full-backup-${dateStamp()}.json`,
    JSON.stringify(backup, null, 2),
    'application/json;charset=utf-8;'
  );
}
