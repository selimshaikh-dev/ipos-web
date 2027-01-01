/**
 * iPOS Enterprise Authorization
 *
 * Central permission identifiers and route access metadata.
 *
 * Permission identifiers must match the backend
 * PermissionCodes catalog exactly.
 *
 * This registry does not grant access.
 * Backend authorization remains authoritative.
 */

// =========================================================
// 01. Centralized Permission Codes
// =========================================================

export const PermissionCodes = {

  // Company Management
  companies: {
    view: 'company.view',
    update: 'company.update',
    settingsManage: 'company.settings.manage'
  },

  // Branch Management
  branches: {
    view: 'branch.view',
    create: 'branch.create',
    update: 'branch.update',
    activate: 'branch.activate',
    deactivate: 'branch.deactivate'
  },

  // Warehouse Management
  warehouses: {
    view: 'warehouse.view',
    create: 'warehouse.create',
    update: 'warehouse.update',
    activate: 'warehouse.activate',
    deactivate: 'warehouse.deactivate'
  },

  // POS Counter Management
  posCounters: {
    view: 'poscounter.view',
    create: 'poscounter.create',
    update: 'poscounter.update',
    activate: 'poscounter.activate',
    deactivate: 'poscounter.deactivate'
  },

  // Unit of Measurement Management
  unitsOfMeasurement: {
    view: 'uom.view',
    create: 'uom.create',
    update: 'uom.update',
    activate: 'uom.activate',
    deactivate: 'uom.deactivate'
  },

  // Product Category Management
  productCategories: {
    view: 'product.category.view',
    create: 'product.category.create',
    update: 'product.category.update',
    activate: 'product.category.activate',
    deactivate: 'product.category.deactivate'
  },

  // Product Brand Management
  productBrands: {
    view: 'product.brand.view',
    create: 'product.brand.create',
    update: 'product.brand.update',
    activate: 'product.brand.activate',
    deactivate: 'product.brand.deactivate'
  },

  // Product Attribute and Attribute Value Management
  productAttributes: {
    view: 'product.attribute.view',
    create: 'product.attribute.create',
    update: 'product.attribute.update',
    activate: 'product.attribute.activate',
    deactivate: 'product.attribute.deactivate'
  },

  // =======================================================
  // Product Master Management - Company Scope
  // =======================================================

  products: {
    view: 'product.view',
    create: 'product.create',
    update: 'product.update',
    activate: 'product.activate',
    deactivate: 'product.deactivate'
  },

  // =======================================================
  // Product Variant / SKU Management - Company Scope
  // =======================================================

  productVariants: {
    view: 'product.variant.view',
    create: 'product.variant.create',
    update: 'product.variant.update',
    activate: 'product.variant.activate',
    deactivate: 'product.variant.deactivate',

    // Only authorized users may manually specify
    // an SKU when creating a product variant.
    manualSkuOverride: 'product.variant.sku.override'
  },

  // =======================================================
  // Product Bundle Management - Company Scope
  // =======================================================

  productBundles: {
    view: 'product.bundle.view',
    create: 'product.bundle.create',
    update: 'product.bundle.update',
    activate: 'product.bundle.activate',
    deactivate: 'product.bundle.deactivate'
  },

  // =======================================================
  // Product Pricing Management - Company Scope
  // =======================================================

  productPricing: {
    view: 'product.pricing.view',
    update: 'product.pricing.update',
    historyView: 'product.pricing.history.view',
    costView: 'product.pricing.cost.view',
    costUpdate: 'product.pricing.cost.update'
  },

  // =======================================================
  // Product Import / Export Management - Company Scope
  // =======================================================

  productImportExport: {
    view: 'product.importexport.view',
    import: 'product.importexport.import',
    confirm: 'product.importexport.confirm',
    cancel: 'product.importexport.cancel',
    export: 'product.importexport.export'
  },

  // =======================================================
  // Branch Product Availability Management - Company Scope
  // =======================================================

  branchProductAvailability: {
    view: 'product.branchavailability.view',
    update: 'product.branchavailability.update'
  },

  // =======================================================
  // Product Barcode Management - Company Scope
  // =======================================================

  productBarcodes: {
    view: 'product.barcode.view',
    create: 'product.barcode.create',
    setPrimary: 'product.barcode.primary.manage',
    activate: 'product.barcode.activate',
    deactivate: 'product.barcode.deactivate'
  },

  // Product Label Management - Company Scope
  productLabels: {
    view: 'product.label.view',
    print: 'product.label.print',
    export: 'product.label.export'
  },

  // Supplier Directory Management - Company Scope
  supplierDirectory: {
    view: 'supplier.directory.view',
    create: 'supplier.directory.create',
    update: 'supplier.directory.update',
    activate: 'supplier.directory.activate',
    deactivate: 'supplier.directory.deactivate'
  },

  // Supplier Group Management - Company Scope
  supplierGroups: {
    view: 'supplier.group.view',
    create: 'supplier.group.create',
    update: 'supplier.group.update',
    activate: 'supplier.group.activate',
    deactivate: 'supplier.group.deactivate'
  },

  // Supplier Approval Management - Company Scope
  supplierApprovals: {
    view: 'supplier.approval.view',
    submit: 'supplier.approval.submit',
    approve: 'supplier.approval.approve',
    reject: 'supplier.approval.reject',
    reopen: 'supplier.approval.reopen'
  },

  // Supplier Products & Prices Management - Company Scope
  supplierProducts: {
    view: 'supplier.product.view',
    create: 'supplier.product.create',
    update: 'supplier.product.update',
    activate: 'supplier.product.activate',
    deactivate: 'supplier.product.deactivate',
    priceView: 'supplier.product.price.view',
    priceUpdate: 'supplier.product.price.update',
    priceHistoryView: 'supplier.product.price.history.view',
    preferredUpdate: 'supplier.product.preferred.update'
  },

  // Supplier Ledger - Company Scope
  supplierLedger: {
    view: 'supplier.ledger.view',
    openingBalanceSubmit: 'supplier.ledger.opening-balance.submit',
    openingBalanceApprove: 'supplier.ledger.opening-balance.approve',
    openingBalanceReject: 'supplier.ledger.opening-balance.reject'
  },

  // Supplier Outstanding Payables - Company Scope
  supplierOutstandingPayables: {
    view: 'supplier.outstanding-payables.view'
  },

  // Supplier Statements - Company Scope
  supplierStatements: {
    view: 'supplier.statements.view',
    export: 'supplier.statements.export'
  },

  // Supplier Performance - Company Scope
  supplierPerformance: {
    view: 'supplier.performance.view'
  },

  // Purchase Requisitions - Branch Scope
  purchaseRequisitions: {
    view: 'purchase.requisition.view',
    create: 'purchase.requisition.create',
    update: 'purchase.requisition.update',
    submit: 'purchase.requisition.submit',
    approve: 'purchase.requisition.approve',
    reject: 'purchase.requisition.reject',
    reopen: 'purchase.requisition.reopen',
    cancel: 'purchase.requisition.cancel'
  },

  // Requests for Quotation - Branch Scope
  requestsForQuotation: {
    view: 'purchase.rfq.view',
    create: 'purchase.rfq.create',
    update: 'purchase.rfq.update',
    issue: 'purchase.rfq.issue',
    extendDeadline: 'purchase.rfq.extend_deadline',
    close: 'purchase.rfq.close',
    cancel: 'purchase.rfq.cancel'
  },

  // Supplier Quotations - Company / Branch Scope
  supplierQuotations: {
    view: 'purchase.quotation.view',
    create: 'purchase.quotation.create',
    update: 'purchase.quotation.update',
    receive: 'purchase.quotation.receive',
    revise: 'purchase.quotation.revise',
    cancel: 'purchase.quotation.cancel',
    withdraw: 'purchase.quotation.withdraw'
  },

  // Quotation comparison and award - Company / Branch Scope
  quotationComparisons: {
    view: 'purchase.quotation_comparison.view'
  },
  quotationAwards: {
    view: 'purchase.quotation_award.view',
    submit: 'purchase.quotation_award.submit',
    approve: 'purchase.quotation_award.approve',
    reject: 'purchase.quotation_award.reject',
    cancel: 'purchase.quotation_award.cancel'
  },

  // User Management
  users: {
    view: 'user.view',
    create: 'user.create',
    update: 'user.update',
    activate: 'user.activate',
    deactivate: 'user.deactivate'
  },

  // Role Management
  roles: {
    view: 'role.view',
    create: 'role.create',
    update: 'role.update',
    activate: 'role.activate',
    deactivate: 'role.deactivate',
    assign: 'role.assign',
    revoke: 'role.revoke',
    permissionsManage: 'role.permissions.manage'
  },

  // Organization Access Management
  organizationAccess: {
    view: 'organization.access.view',
    companyGrant: 'organization.company.access.grant',
    companyRevoke: 'organization.company.access.revoke',
    branchGrant: 'organization.branch.access.grant',
    branchRevoke: 'organization.branch.access.revoke'
  },

  // Audit Management
  audit: {
    view: 'audit.view',
    export: 'audit.export'
  },

  // Security Management
  security: {
    sessionsView: 'security.sessions.view',
    sessionsRevoke: 'security.sessions.revoke'
  }

} as const;

// =========================================================
// 02. Permission Types
// =========================================================

type PermissionGroups = typeof PermissionCodes;

/**
 * Creates a strongly typed union of all permission
 * codes declared in the centralized registry.
 *
 * Example:
 * 'company.view' | 'branch.view' | 'role.view' | ...
 */
export type PermissionCode = {
  [K in keyof PermissionGroups]:
    PermissionGroups[K][keyof PermissionGroups[K]]
}[keyof PermissionGroups];

/**
 * Company:
 * Permission is evaluated within the active company.
 *
 * Branch:
 * Permission is evaluated within the active company
 * and the selected authorized branch.
 */
export type PermissionScope = 'company' | 'branch';

/**
 * Permission requirement for an application route.
 */
export interface PermissionRequirement {
  readonly code: PermissionCode;
  readonly scope: PermissionScope;
}

// =========================================================
// 03. Centralized Route Permission Registry
// =========================================================

/**
 * Maps implemented company and branch routes to
 * their required permission codes.
 *
 * Platform administration authorization remains
 * separate from company-scoped permissions.
 *
 * Routes without a registered permission must be
 * handled explicitly by the authorization layer.
 *
 * An absent mapping must never imply permission.
 */
export const RoutePermissionRegistry: Readonly<
  Record<string, PermissionRequirement>
> = {

  // Purchases / Purchase Requisitions - Branch Scope
  '/purchases/purchase-requisitions': {
    code: PermissionCodes.purchaseRequisitions.view,
    scope: 'company'
  },
  '/branch/purchases/purchase-requisitions': {
    code: PermissionCodes.purchaseRequisitions.view,
    scope: 'branch'
  },

  '/purchases/requests-for-quotation': {
    code: PermissionCodes.requestsForQuotation.view,
    scope: 'company'
  },
  '/branch/purchases/requests-for-quotation': {
    code: PermissionCodes.requestsForQuotation.view,
    scope: 'branch'
  },

  '/purchases/supplier-quotations': {
    code: PermissionCodes.supplierQuotations.view,
    scope: 'company'
  },
  '/branch/purchases/supplier-quotations': {
    code: PermissionCodes.supplierQuotations.view,
    scope: 'branch'
  },

  '/purchases/quotation-comparisons': {
    code: PermissionCodes.quotationComparisons.view,
    scope: 'company'
  },
  '/branch/purchases/quotation-comparisons': {
    code: PermissionCodes.quotationComparisons.view,
    scope: 'branch'
  },
  '/purchases/quotation-awards': {
    code: PermissionCodes.quotationAwards.view,
    scope: 'company'
  },
  '/branch/purchases/quotation-awards': {
    code: PermissionCodes.quotationAwards.view,
    scope: 'branch'
  },

  // Organization / Branch Management
  '/settings/organization/branch-management': {
    code: PermissionCodes.branches.view,
    scope: 'company'
  },

  // Organization / Warehouse Management
  '/settings/organization/warehouse-management': {
    code: PermissionCodes.warehouses.view,
    scope: 'branch'
  },

  // Organization / POS Counter Management
  '/settings/organization/pos-counter-management': {
    code: PermissionCodes.posCounters.view,
    scope: 'branch'
  },

  // Catalog / Unit of Measurement Management
  '/settings/catalog/units-of-measurement': {
    code: PermissionCodes.unitsOfMeasurement.view,
    scope: 'company'
  },

  // Catalog / Product Category Management
  '/settings/catalog/product-categories': {
    code: PermissionCodes.productCategories.view,
    scope: 'company'
  },

  // Catalog / Product Brand Management
  '/settings/catalog/product-brands': {
    code: PermissionCodes.productBrands.view,
    scope: 'company'
  },

  // Catalog / Product Attribute and Attribute Value Management
  '/settings/catalog/product-attributes': {
    code: PermissionCodes.productAttributes.view,
    scope: 'company'
  },

  // =======================================================
  // Catalog / Product Master Management - Company Scope
  // =======================================================

  '/settings/catalog/products': {
    code: PermissionCodes.products.view,
    scope: 'company'
  },

  // =======================================================
  // Catalog / Product Bundle Management - Company Scope
  // =======================================================

  '/settings/catalog/product-bundles': {
    code: PermissionCodes.productBundles.view,
    scope: 'company'
  },

  // =======================================================
  // Catalog / Product Pricing Management - Company Scope
  // =======================================================

  '/settings/catalog/product-pricing': {
    code: PermissionCodes.productPricing.view,
    scope: 'company'
  },

  // =======================================================
  // Catalog / Product Import / Export Management - Company Scope
  // =======================================================

  '/settings/catalog/product-import-export': {
    code: PermissionCodes.productImportExport.view,
    scope: 'company'
  },

  // =======================================================
  // Catalog / Branch Product Availability - Company Scope
  // =======================================================

  '/settings/catalog/branch-product-availability': {
    code: PermissionCodes.branchProductAvailability.view,
    scope: 'company'
  },

  // Catalog / Barcodes & Labels - Company Scope
  '/settings/catalog/barcodes-labels': {
    code: PermissionCodes.productLabels.view,
    scope: 'company'
  },

  // Catalog / Barcode Bulk Printing - Company Scope
  //
  // Uses the shared Product Label permission catalog.
  // Print and PDF export permissions are evaluated
  // separately for their respective operations.

  '/settings/catalog/barcode-bulk-printing': {
    code: PermissionCodes.productLabels.view,
    scope: 'company'
  },

  // Suppliers / Supplier Directory - Company Scope
  '/settings/suppliers/supplier-directory': {
    code: PermissionCodes.supplierDirectory.view,
    scope: 'company'
  },

  // Suppliers / Supplier Groups - Company Scope
  '/settings/suppliers/supplier-groups': {
    code: PermissionCodes.supplierGroups.view,
    scope: 'company'
  },

  // Suppliers / Supplier Approvals - Company Scope
  '/settings/suppliers/supplier-approvals': {
    code: PermissionCodes.supplierApprovals.view,
    scope: 'company'
  },

  // Suppliers / Supplier Products & Prices - Company Scope
  '/settings/suppliers/supplier-products': {
    code: PermissionCodes.supplierProducts.view,
    scope: 'company'
  },

  // Suppliers / Supplier Ledger - Company Scope
  '/settings/suppliers/supplier-ledger': {
    code: PermissionCodes.supplierLedger.view,
    scope: 'company'
  },

  // Suppliers / Outstanding Payables - Company Scope
  '/settings/suppliers/supplier-outstanding-payables': {
    code: PermissionCodes.supplierOutstandingPayables.view,
    scope: 'company'
  },

  // Suppliers / Supplier Statements - Company Scope
  '/settings/suppliers/supplier-statements': {
    code: PermissionCodes.supplierStatements.view,
    scope: 'company'
  },

  // Suppliers / Supplier Performance - Company Scope
  '/settings/suppliers/supplier-performance': {
    code: PermissionCodes.supplierPerformance.view,
    scope: 'company'
  },

  // Users & Access Control / User Management
  '/settings/users-access-control/user-management': {
    code: PermissionCodes.users.view,
    scope: 'company'
  },

  // Users & Access Control / Role Management
  '/settings/users-access-control/role-management': {
    code: PermissionCodes.roles.view,
    scope: 'company'
  },

  // Users & Access Control / Company / Branch Access
  '/settings/users-access-control/company-branch-access': {
    code: PermissionCodes.organizationAccess.view,
    scope: 'company'
  },

  // Users & Access Control / Role Assignments
  '/settings/users-access-control/role-assignments': {
    code: PermissionCodes.roles.view,
    scope: 'company'
  }

};

// =========================================================
// 04. Route Permission Lookup
// =========================================================

/**
 * Returns the permission requirement associated
 * with a registered application route.
 *
 * Query strings, fragments and trailing slashes
 * are removed before matching.
 *
 * Returns null when no mapping exists.
 *
 * IMPORTANT:
 * A null result does not authorize access.
 * The calling guard must apply an explicit policy.
 */
export function getRoutePermission(
  route: string
): PermissionRequirement | null {

  const normalizedRoute =
    route
      .split(/[?#]/, 1)[0]
      .replace(/\/+$/, '') || '/';

  return RoutePermissionRegistry[normalizedRoute] ?? null;
}