import { Routes } from '@angular/router';

import { AppShell } from './layout/app-shell/app-shell';
import { Dashboard } from './features/dashboard/pages/dashboard/dashboard';

import { authGuard } from './core/auth/guards/auth.guard';
import { guestGuard } from './core/auth/guards/guest.guard';
import { platformGuard } from './core/auth/guards/platform.guard';
import { permissionGuard } from './core/authorization/permission.guard';

export type WorkspaceRouteScope = 'platform' | 'company' | 'branch';

export const routes: Routes = [
  {
    path: 'scanner',
    loadComponent: () =>
      import('./features/scanner/mobile-scanner')
        .then(m => m.MobileScanner),
    title: 'Mobile Scanner | iPOS'
  },
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'login'
  },
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login/login')
        .then(m => m.Login),
    canActivate: [guestGuard],
    title: 'Sign In | iPOS'
  },
  {
    path: 'forgot-password',
    loadComponent: () =>
      import('./features/auth/forgot-password/forgot-password')
        .then(m => m.ForgotPassword),
    title: 'Forgot Password | iPOS'
  },
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./features/auth/reset-password/reset-password')
        .then(m => m.ResetPassword),
    title: 'Reset Password | iPOS'
  },
  {
    path: 'invitations/accept',
    loadComponent: () =>
      import('./features/auth/accept-invitation/accept-invitation')
        .then(m => m.AcceptInvitation),
    title: 'Accept Invitation | iPOS'
  },
  {
    path: 'workspace',
    component: AppShell,
    canActivate: [authGuard],
    data: {
      workspaceScope: 'company' satisfies WorkspaceRouteScope
    },
    title: 'Workspace Selection | iPOS'
  },
  {
    path: '',
    component: AppShell,
    canActivate: [authGuard],
    children: [
      {
        path: 'platform',
        loadComponent: () =>
          import('./features/platform/platform-dashboard')
            .then(m => m.PlatformDashboard),
        canActivate: [platformGuard],
        data: {
          workspaceScope: 'platform' satisfies WorkspaceRouteScope
        },
        title: 'Platform Administration | iPOS'
      },
      {
        path: 'dashboard',
        component: Dashboard,
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Dashboard | iPOS'
      },
      {
        path: 'purchases/purchase-requisitions',
        loadComponent: () =>
          import('./features/purchases/purchase-requisitions/pages/purchase-requisitions/purchase-requisitions')
            .then(m => m.PurchaseRequisitions),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Purchase Requisitions | iPOS'
      },
      {
        path: 'branch/purchases/purchase-requisitions',
        loadComponent: () =>
          import('./features/purchases/purchase-requisitions/pages/purchase-requisitions/purchase-requisitions')
            .then(m => m.PurchaseRequisitions),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'Purchase Requisitions | iPOS'
      },
      {
        path: 'purchases/requests-for-quotation',
        loadComponent: () =>
          import('./features/purchases/requests-for-quotation/pages/requests-for-quotation/requests-for-quotation')
            .then(m => m.RequestsForQuotation),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Requests for Quotation | iPOS'
      },
      {
        path: 'branch/purchases/requests-for-quotation',
        loadComponent: () =>
          import('./features/purchases/requests-for-quotation/pages/requests-for-quotation/requests-for-quotation')
            .then(m => m.RequestsForQuotation),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'Requests for Quotation | iPOS'
      },
      {
        path: 'purchases/supplier-quotations',
        loadComponent: () =>
          import('./features/purchases/supplier-quotations/pages/supplier-quotations/supplier-quotations')
            .then(m => m.SupplierQuotations),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Quotations | iPOS'
      },
      {
        path: 'branch/purchases/supplier-quotations',
        loadComponent: () =>
          import('./features/purchases/supplier-quotations/pages/supplier-quotations/supplier-quotations')
            .then(m => m.SupplierQuotations),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Quotations | iPOS'
      },
      {
        path: 'purchases/quotation-comparisons',
        loadComponent: () =>
          import('./features/purchases/quotation-comparisons/pages/quotation-comparisons/quotation-comparisons')
            .then(m => m.QuotationComparisons),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope,
          awardDirectory: false
        },
        title: 'Quotation Comparison | iPOS'
      },
      {
        path: 'branch/purchases/quotation-comparisons',
        loadComponent: () =>
          import('./features/purchases/quotation-comparisons/pages/quotation-comparisons/quotation-comparisons')
            .then(m => m.QuotationComparisons),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope,
          awardDirectory: false
        },
        title: 'Quotation Comparison | iPOS'
      },
      {
        path: 'purchases/quotation-awards',
        loadComponent: () =>
          import('./features/purchases/quotation-comparisons/pages/quotation-comparisons/quotation-comparisons')
            .then(m => m.QuotationComparisons),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope,
          awardDirectory: true
        },
        title: 'Quotation Awards | iPOS'
      },
      {
        path: 'branch/purchases/quotation-awards',
        loadComponent: () =>
          import('./features/purchases/quotation-comparisons/pages/quotation-comparisons/quotation-comparisons')
            .then(m => m.QuotationComparisons),
        canActivate: [permissionGuard],
        canDeactivate: [(component: { canDeactivate(): boolean }) => component.canDeactivate()],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope,
          awardDirectory: true
        },
        title: 'Quotation Awards | iPOS'
      },
      {
        path: 'branch/dashboard',
        loadComponent: () =>
          import('./features/branch/pages/branch-dashboard/branch-dashboard')
            .then(m => m.BranchDashboard),
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'Branch Dashboard | iPOS'
      },
      {
        path: 'settings/organization/company-management',
        loadComponent: () =>
          import(
            './features/settings/organization/company-management/pages/company-management/company-management'
          ).then(m => m.CompanyManagement),
        canActivate: [platformGuard],
        data: {
          workspaceScope: 'platform' satisfies WorkspaceRouteScope
        },
        title: 'Company Management | iPOS'
      },
      {
        path: 'settings/organization/branch-management',
        loadComponent: () =>
          import(
            './features/settings/organization/branch-management/pages/branch-management/branch-management'
          ).then(m => m.BranchManagement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Branch Management | iPOS'
      },
      {
        path: 'settings/organization/pos-counter-management',
        loadComponent: () =>
          import(
            './features/settings/organization/pos-counter-management/pages/pos-counter-management/pos-counter-management'
          ).then(m => m.PosCounterManagement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'POS Counter Management | iPOS'
      },
      {
        path: 'settings/organization/warehouse-management',
        loadComponent: () =>
          import(
            './features/settings/organization/warehouse-management/pages/warehouse-management/warehouse-management'
          ).then(m => m.WarehouseManagement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'branch' satisfies WorkspaceRouteScope
        },
        title: 'Warehouse Management | iPOS'
      },
      {
        path: 'settings/catalog/units-of-measurement',
        loadComponent: () =>
          import(
            './features/settings/catalog/units-of-measurement/pages/units-of-measurement/units-of-measurement'
          ).then(m => m.UnitsOfMeasurement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Units of Measurement | iPOS'
      },
      {
        path: 'settings/catalog/product-categories',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-categories/pages/product-categories/product-categories'
          ).then(m => m.ProductCategories),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Categories | iPOS'
      },
      {
        path: 'settings/catalog/product-brands',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-brands/pages/product-brands/product-brands'
          ).then(m => m.ProductBrands),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Brands | iPOS'
      },
      {
        path: 'settings/catalog/product-attributes',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-attributes/pages/product-attributes/product-attributes'
          ).then(m => m.ProductAttributes),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Attributes | iPOS'
      },

      // =====================================================
      // Product Catalog / Product Master - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/products',
        loadComponent: () =>
          import(
            './features/settings/catalog/products/pages/products/products'
          ).then(m => m.Products),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Catalog | iPOS'
      },

      // =====================================================
      // Product Bundles - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/product-bundles',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-bundles/pages/product-bundles/product-bundles'
          ).then(m => m.ProductBundles),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Bundles | iPOS'
      },

      // =====================================================
      // Product Pricing - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/product-pricing',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-pricing/pages/product-pricing/product-pricing'
          ).then(m => m.ProductPricing),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Pricing | iPOS'
      },

      // =====================================================
      // Product Import / Export - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/product-import-export',
        loadComponent: () =>
          import(
            './features/settings/catalog/product-import-export/pages/product-import-export/product-import-export'
          ).then(m => m.ProductImportExport),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Product Import / Export | iPOS'
      },

      // =====================================================
      // Branch Product Availability - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/branch-product-availability',
        loadComponent: () =>
          import(
            './features/settings/catalog/branch-product-availability/pages/branch-product-availability/branch-product-availability'
          ).then(m => m.BranchProductAvailability),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Branch Product Availability | iPOS'
      },

      {
        path: 'settings/catalog/barcodes-labels',
        loadComponent: () =>
          import(
            './features/settings/catalog/barcodes-labels/pages/barcodes-labels/barcodes-labels'
          ).then(m => m.BarcodesLabels),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Barcodes & Labels | iPOS'
      },

      // =====================================================
      // Barcode Bulk Printing - Company Scope
      // =====================================================
      {
        path: 'settings/catalog/barcode-bulk-printing',
        loadComponent: () =>
          import(
            './features/settings/catalog/barcode-bulk-printing/pages/barcode-bulk-printing/barcode-bulk-printing'
          ).then(m => m.BarcodeBulkPrinting),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Barcode Bulk Printing | iPOS'
      },

      // =====================================================
      // Supplier Directory - Company Scope
      // =====================================================
      {
        path: 'settings/suppliers/supplier-directory',
        loadComponent: () =>
          import(
            './features/settings/suppliers/supplier-directory/pages/supplier-directory/supplier-directory'
          ).then(m => m.SupplierDirectory),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Directory | iPOS'
      },

      // =====================================================
      // Supplier Groups - Company Scope
      // =====================================================
      {
        path: 'settings/suppliers/supplier-groups',
        loadComponent: () =>
          import(
            './features/settings/suppliers/supplier-groups/pages/supplier-groups/supplier-groups'
          ).then(m => m.SupplierGroups),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Groups | iPOS'
      },
      // =====================================================
      // Supplier Approvals - Company Scope
      // =====================================================
      {
        path: 'settings/suppliers/supplier-approvals',
        loadComponent: () =>
          import(
            './features/settings/suppliers/supplier-approvals/pages/supplier-approvals/supplier-approvals'
          ).then(m => m.SupplierApprovals),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Approvals | iPOS'
      },

      // =====================================================
      // Supplier Products & Prices - Company Scope
      // =====================================================
      {
        path: 'settings/suppliers/supplier-products',
        loadComponent: () =>
          import(
            './features/settings/suppliers/supplier-products/pages/supplier-products/supplier-products'
          ).then(m => m.SupplierProducts),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Products & Prices | iPOS'
      },

      // Supplier Ledger - Company Scope
      {
        path: 'settings/suppliers/supplier-ledger',
        loadComponent: () =>
          import('./features/settings/suppliers/supplier-ledger/pages/supplier-ledger/supplier-ledger')
            .then(m => m.SupplierLedger),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Ledger | iPOS'
      },

      // Supplier Outstanding Payables - Company Scope
      {
        path: 'settings/suppliers/supplier-outstanding-payables',
        loadComponent: () =>
          import('./features/settings/suppliers/supplier-outstanding-payables/pages/supplier-outstanding-payables/supplier-outstanding-payables')
            .then(m => m.SupplierOutstandingPayables),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Outstanding Payables | iPOS'
      },

      // Supplier Statements - Company Scope
      {
        path: 'settings/suppliers/supplier-statements',
        loadComponent: () =>
          import('./features/settings/suppliers/supplier-statements/pages/supplier-statements/supplier-statements')
            .then(m => m.SupplierStatements),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Statements | iPOS'
      },

      // Supplier Performance - Company Scope
      {
        path: 'settings/suppliers/supplier-performance',
        loadComponent: () =>
          import('./features/settings/suppliers/supplier-performance/pages/supplier-performance/supplier-performance')
            .then(m => m.SupplierPerformance),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Supplier Performance | iPOS'
      },

      {
        path: 'settings/users-access-control/user-management',
        loadComponent: () =>
          import(
            './features/settings/users-access-control/user-management/pages/user-management/user-management'
          ).then(m => m.UserManagement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Users Management | iPOS'
      },
      {
        path: 'settings/users-access-control/role-management',
        loadComponent: () =>
          import(
            './features/settings/users-access-control/role-management/pages/role-management/role-management'
          ).then(m => m.RoleManagement),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Roles & Permissions | iPOS'
      },
      {
        path: 'settings/users-access-control/company-branch-access',
        loadComponent: () =>
          import(
            './features/settings/users-access-control/company-branch-access/pages/company-branch-access/company-branch-access'
          ).then(m => m.CompanyBranchAccess),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Company / Branch Access | iPOS'
      },
      {
        path: 'settings/users-access-control/role-assignments',
        loadComponent: () =>
          import(
            './features/settings/users-access-control/role-assignments/pages/role-assignments/role-assignments'
          ).then(m => m.RoleAssignments),
        canActivate: [permissionGuard],
        data: {
          workspaceScope: 'company' satisfies WorkspaceRouteScope
        },
        title: 'Role Assignments | iPOS'
      }
    ]
  },
  {
    path: '**',
    redirectTo: 'login'
  }
];