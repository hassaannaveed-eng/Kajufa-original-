# Kajufa Security Specification (Phase 0 — Payload-First TDD)

## 1. Core Data Invariants
1. **No Self-Admin Escalation**: A customer creating or updating `/profiles/{userId}` can never set `role: "admin"` or modify `completedOrdersCount`.
2. **No Supplier Cost Exposure**: Public storefront reads `/catalog_products/{productId}` only; supplier wholesale prices (`basePricePkr`), margins, and Markaz SKUs live exclusively in `/product_internals/{productId}` (admin-only).
3. **No Coupon Enumeration**: Non-admins cannot `list` `/coupons`. Only exact single-document `get` on an active uppercase coupon ID is permitted for verified authenticated users.
4. **Pending Verification Orders Only**: Customers can create `/orders/{orderId}` only with `status == "pending_verification"`, `userId == request.auth.uid`, valid Pakistani mobile format (`03XXXXXXXXX` or `+923XXXXXXXXX`), and non-negative PKR totals.
5. **No Order Tampering / Profit Leak**: Customers cannot update/delete orders or read `/order_internals/{orderId}` or `/orders/{orderId}/fulfillment_logs/{logId}`.
6. **Verified-Buyer Review Integrity**: Customers cannot spoof `isVerifiedBuyer: true` on `/reviews/{reviewId}`; only admins can mark a review as verified after order delivery.
7. **Admin Bootstrapping**: Admin privileges require `request.auth.token.email == 'onlyforwork6040@gmail.com' && request.auth.token.email_verified == true` OR membership in `/admins/{uid}`.

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Customer `update` `/profiles/{uid}` setting `{ "role": "admin" }`.
2. Customer `update` `/profiles/{uid}` setting `{ "completedOrdersCount": 5 }`.
3. Unverified email `create` `/orders/{orderId}`.
4. Customer `create` `/orders/{orderId}` with `{ "status": "delivered" }`.
5. Customer `create` `/orders/{orderId}` with `{ "userId": "other_uid" }`.
6. Customer `create` `/orders/{orderId}` with forged shadow field `{ "expectedNetProfitPkr": 0 }`.
7. Customer `list` `/coupons` to scrape all promo codes.
8. Customer `get` `/product_internals/{productId}` to read wholesale Markaz prices.
9. Customer `get` `/order_internals/{orderId}` to read profit margins.
10. Customer `create` `/reviews/{reviewId}` with `{ "isVerifiedBuyer": true }`.
11. Customer `get` `/profiles/{otherUid}` to read another customer's phone or address.
12. Customer `list` `/orders` without scoping to `userId == request.auth.uid`.
