import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, Observable, Subscription } from 'rxjs';

import {
  CreateSupplierProductRequest,
  SupplierProduct,
  SupplierProductListQuery,
  SupplierProductPrice,
  SupplierProductPriceComparisonListQuery,
  SupplierProductPriceComparisonPagedResult,
  SupplierProductPricePagedResult,
  UpdateSupplierProductPriceRequest,
  UpdateSupplierProductRequest
} from '../../models/supplier-product.model';
import { SupplierProductService } from '../../service/supplier-product.service';
import { Supplier, SupplierApprovalStatus } from '../../../supplier-directory/models/supplier.model';
import { SupplierService } from '../../../supplier-directory/service/supplier.service';
import { Product } from '../../../../catalog/products/models/product.model';
import { ProductVariant } from '../../../../catalog/products/models/product-variant.model';
import { ProductService } from '../../../../catalog/products/service/product.service';
import { ProductVariantService } from '../../../../catalog/products/service/product-variant.service';
import { UnitOfMeasure } from '../../../../catalog/units-of-measurement/models/unit-of-measurement.model';
import { UnitOfMeasureService } from '../../../../catalog/units-of-measurement/services/unit-of-measurement.service';

import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

type SupplierProductView = 'directory' | 'details' | 'create' | 'edit' | 'compare';
type PriceView = 'current' | 'scheduled' | 'history';
type SupplierProductAction = 'activate' | 'deactivate' | 'preferred' | 'clear-preferred';
type VariantOption = Pick<ProductVariant, 'id' | 'companyId' | 'productId' | 'sku' | 'isActive'>;
type SortDirection = 'asc' | 'desc';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface RequestSlot {
  version: number;
  subscription: Subscription | null;
}

interface PendingProductAction {
  scope: RequestScope;
  item: SupplierProduct;
  action: SupplierProductAction;
  expectedPreferredSupplierProductId: number | null;
  previousPreferred: SupplierProduct | null;
}

interface PriceEditor {
  scope: RequestScope;
  supplierProductId: number;
  rowVersion: string;
  businessDate: string;
  currencyCode: string;
  withdraw: boolean;
}

@Component({
  selector: 'app-supplier-products',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe],
  templateUrl: './supplier-products.html',
  styleUrl: './supplier-products.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierProducts {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly supplierProductService = inject(SupplierProductService);
  private readonly supplierService = inject(SupplierService);
  private readonly productService = inject(ProductService);
  private readonly variantService = inject(ProductVariantService);
  private readonly unitService = inject(UnitOfMeasureService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace and Permissions
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;
  readonly permissionStatus = this.permissionService.companyStatus;
  readonly ApprovalStatus = SupplierApprovalStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.view));
  readonly canCreate = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.create));
  readonly canUpdate = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.update));
  readonly canActivate = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.activate));
  readonly canDeactivate = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.deactivate));
  readonly canViewPrices = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.priceView));
  readonly canUpdatePrices = computed(() => this.canViewPrices() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.priceUpdate));
  readonly canViewHistory = computed(() => this.canViewPrices() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.priceHistoryView));
  readonly canManagePreferred = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierProducts.preferredUpdate));

  readonly canViewSuppliers = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.view));
  readonly canViewProducts = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.products.view));
  readonly canViewVariants = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productVariants.view));
  readonly canViewUnits = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.unitsOfMeasurement.view));

  readonly canSelectCatalogProduct = computed(() =>
    this.canViewProducts() && this.canViewVariants() && this.canViewUnits());
  readonly canCreateWithLookups = computed(() =>
    this.canCreate() && this.canViewSuppliers() && this.canSelectCatalogProduct());

  private readonly permissionSignature = computed(() =>
    [this.canView(), this.canCreate(), this.canUpdate(), this.canActivate(),
      this.canDeactivate(), this.canViewPrices(), this.canUpdatePrices(),
      this.canViewHistory(), this.canManagePreferred(), this.canViewSuppliers(),
      this.canViewProducts(), this.canViewVariants(), this.canViewUnits()].join(':'));

  // =========================================================
  // Page State and Directory
  // =========================================================

  readonly activeView = signal<SupplierProductView>('directory');
  readonly supplierProducts = signal<SupplierProduct[]>([]);
  readonly selectedSupplierProduct = signal<SupplierProduct | null>(null);
  readonly selectedSupplierProductId = signal<number | null>(null);

  readonly isLoadingProducts = signal(false);
  readonly isLoadingDetails = signal(false);
  readonly isSaving = signal(false);
  readonly isCheckingPreferred = signal(false);
  readonly directoryError = signal<string | null>(null);
  readonly detailsError = signal<string | null>(null);

  readonly search = signal('');
  readonly selectedIsActive = signal<boolean | null>(null);
  readonly selectedIsPreferred = signal<boolean | null>(null);
  readonly selectedEligibility = signal<boolean | null>(null);
  readonly sortBy = signal<NonNullable<SupplierProductListQuery['sortBy']>>('name');
  readonly sortDirection = signal<SortDirection>('asc');
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly hasPreviousPage = computed(() => this.pageNumber() > 1);
  readonly hasNextPage = computed(() => this.pageNumber() < this.totalPages());

  // =========================================================
  // Supplier, Product, Variant and Unit Lookups
  // =========================================================

  readonly supplierSearch = signal('');
  readonly supplierOptions = signal<Supplier[]>([]);
  readonly selectedSupplier = signal<Supplier | null>(null);
  readonly supplierPage = signal(1);
  readonly supplierTotalPages = signal(0);
  readonly isLoadingSuppliers = signal(false);

  readonly productSearch = signal('');
  readonly productOptions = signal<Product[]>([]);
  readonly selectedProduct = signal<Product | null>(null);
  readonly productPage = signal(1);
  readonly productTotalPages = signal(0);
  readonly isLoadingCatalogProducts = signal(false);

  readonly variantSearch = signal('');
  readonly variantOptions = signal<VariantOption[]>([]);
  readonly selectedVariant = signal<VariantOption | null>(null);
  readonly selectedVariantBarcode = signal<string | null>(null);
  readonly isLoadingVariantDetails = signal(false);
  readonly variantPage = signal(1);
  readonly variantTotalPages = signal(0);
  readonly isLoadingVariants = signal(false);

  readonly unitSearch = signal('');
  readonly unitOptions = signal<UnitOfMeasure[]>([]);
  readonly baseUnit = signal<UnitOfMeasure | null>(null);
  readonly selectedPurchaseUnit = signal<UnitOfMeasure | null>(null);
  readonly unitPage = signal(1);
  readonly unitTotalPages = signal(0);
  readonly isLoadingUnits = signal(false);
  readonly isLoadingBaseUnit = signal(false);

  // =========================================================
  // Supplier Product Form
  // =========================================================

  readonly productForm = this.formBuilder.group({
    supplierProductCode: this.formBuilder.nonNullable.control('', Validators.maxLength(100)),
    supplierProductName: this.formBuilder.nonNullable.control('', Validators.maxLength(200)),
    conversionFactor: this.formBuilder.control<number | null>(1, [Validators.required, Validators.min(0.0001)]),
    minimumOrderQuantity: this.formBuilder.control<number | null>(1, [Validators.required, Validators.min(0.0001)]),
    leadTimeDays: this.formBuilder.control<number | null>(null, [Validators.min(0), Validators.max(3650)]),
    notes: this.formBuilder.nonNullable.control('', Validators.maxLength(2000))
  });

  readonly isSamePurchaseUnit = computed(() => {
    const base = this.baseUnit();
    return !!base && base.id === this.selectedPurchaseUnit()?.id;
  });

  private editRowVersion: string | null = null;

  // =========================================================
  // Purchase Prices and History
  // =========================================================

  readonly activePriceView = signal<PriceView>('current');
  readonly prices = signal<SupplierProductPrice[]>([]);
  readonly priceData = signal<SupplierProductPricePagedResult | null>(null);
  readonly isLoadingPrices = signal(false);
  readonly pricesError = signal<string | null>(null);
  readonly pricePageNumber = signal(1);
  readonly pricePageSize = signal(20);
  readonly priceTotalCount = signal(0);
  readonly priceTotalPages = signal(0);
  readonly hasPreviousPricePage = computed(() => this.pricePageNumber() > 1);
  readonly hasNextPricePage = computed(() => this.pricePageNumber() < this.priceTotalPages());

  readonly historyFrom = signal('');
  readonly historyTo = signal('');
  readonly historyCurrency = signal('');
  readonly historyMinimumQuantity = signal<number | null>(null);

  readonly priceEditor = signal<PriceEditor | null>(null);
  readonly priceForm = this.formBuilder.group({
    purchasePrice: this.formBuilder.control<number | null>(null, Validators.min(0)),
    minimumQuantity: this.formBuilder.control<number | null>(1, [Validators.required, Validators.min(0.0001)]),
    effectiveFrom: this.formBuilder.nonNullable.control('', Validators.required),
    reason: this.formBuilder.nonNullable.control('', Validators.maxLength(500))
  });

  readonly canAddPrice = computed(() => this.canUpdatePrices() &&
    !!this.priceData() && this.selectedSupplierProduct()?.isEligibleForPurchasing === true);

  // =========================================================
  // Comparison
  // =========================================================

  readonly comparisonSource = signal<SupplierProduct | null>(null);
  readonly requestedBaseQuantity = signal<number | null>(1);
  readonly roundToWholePurchaseUnits = signal(true);
  readonly comparisonSortBy =
    signal<NonNullable<SupplierProductPriceComparisonListQuery['sortBy']>>('total');
  readonly comparisonSortDirection = signal<SortDirection>('asc');
  readonly comparisonPageNumber = signal(1);
  readonly comparisonPageSize = signal(20);
  readonly comparisonResult = signal<SupplierProductPriceComparisonPagedResult | null>(null);
  readonly isLoadingComparison = signal(false);
  readonly comparisonError = signal<string | null>(null);
  readonly hasPreviousComparisonPage = computed(() => this.comparisonPageNumber() > 1);
  readonly hasNextComparisonPage = computed(() =>
    this.comparisonPageNumber() < (this.comparisonResult()?.totalPages ?? 0));

  // =========================================================
  // Confirmation and Request Scope
  // =========================================================

  readonly pendingAction = signal<PendingProductAction | null>(null);
  private readonly actionDialog = viewChild<ElementRef<HTMLDialogElement>>('actionDialog');
  private readonly priceDialog = viewChild<ElementRef<HTMLDialogElement>>('priceDialog');

  private readonly requestScope = signal<RequestScope | null>(null);
  private readonly directoryRequest: RequestSlot = { version: 0, subscription: null };
  private readonly detailsRequest: RequestSlot = { version: 0, subscription: null };
  private readonly supplierRequest: RequestSlot = { version: 0, subscription: null };
  private readonly catalogRequest: RequestSlot = { version: 0, subscription: null };
  private readonly variantRequest: RequestSlot = { version: 0, subscription: null };
  private readonly variantDetailsRequest: RequestSlot = { version: 0, subscription: null };
  private readonly unitRequest: RequestSlot = { version: 0, subscription: null };
  private readonly baseUnitRequest: RequestSlot = { version: 0, subscription: null };
  private readonly pricesRequest: RequestSlot = { version: 0, subscription: null };
  private readonly comparisonRequest: RequestSlot = { version: 0, subscription: null };
  private readonly preferredRequest: RequestSlot = { version: 0, subscription: null };
  private readonly mutationRequest: RequestSlot = { version: 0, subscription: null };

  readonly isBusy = computed(() =>
    this.isSaving() || this.isCheckingPreferred() || !!this.pendingAction() || !!this.priceEditor());

  readonly saveBlockedReason = computed(() => {
    if (this.isBusy()) return 'Please wait for the current operation to finish.';
    if (!this.getScope()) {
      return this.auth.hasSessionIdentity()
        ? 'Company access has changed. Reload this page before saving.'
        : 'Your session is unavailable. Sign in again to continue.';
    }

    if (this.activeView() === 'edit') {
      if (!this.canUpdate()) return 'You do not have permission to edit supplier products.';
      if (!this.selectedSupplierProduct() || !this.editRowVersion) {
        return 'Reload the supplier product before editing.';
      }
      return null;
    }

    if (!this.canCreateWithLookups()) return 'You do not have the required company and catalog permissions.';
    if (!this.selectedSupplier()) return 'Select an approved supplier.';
    if (!this.selectedProduct()) return 'Select a product from the catalog.';
    if (this.isLoadingVariants() || this.isLoadingVariantDetails()) return 'Checking product SKUs…';
    if (!this.selectedVariant()) return 'Select an active product SKU before saving.';
    if (this.isLoadingBaseUnit()) return 'Checking the product base unit…';
    if (!this.baseUnit() || !this.selectedPurchaseUnit()) return 'Select a valid purchase unit.';
    return null;
  });

  purchasingFieldError(field: 'conversionFactor' | 'minimumOrderQuantity' | 'leadTimeDays'): string | null {
    const control = this.productForm.controls[field];
    if (!control.touched) return null;

    if (field === 'leadTimeDays') {
      const value = control.value;
      return value !== null && (!Number.isInteger(value) || value < 0 || value > 3650)
        ? 'Enter a whole number from 0 to 3650 days.' : null;
    }

    return this.isValidQuantity(control.value)
      ? null : 'Enter a positive quantity with up to four decimal places.';
  }

  // =========================================================
  // Lifecycle
  // =========================================================

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.hasSessionIdentity();
      const permissionStatus = this.permissionStatus();
      const permissionSignature = this.permissionSignature();
      const canView = this.canView();

      untracked(() => {
        this.resetWorkspace();

        if (!initialized || !authenticated || !canView ||
            permissionStatus !== 'ready' || !this.isValidId(companyId)) return;

        this.requestScope.set({ companyId, sessionGeneration, permissionSignature });
        this.loadSupplierProducts();
      });
    });

    effect(() => {
      const dialog = this.actionDialog()?.nativeElement;
      const visible = this.pendingAction() !== null;
      if (!dialog || !dialog.isConnected) return;
      if (visible && !dialog.open) dialog.showModal();
      if (!visible && dialog.open) dialog.close();
    });

    effect(() => {
      const dialog = this.priceDialog()?.nativeElement;
      const visible = this.priceEditor() !== null;
      if (!dialog || !dialog.isConnected) return;
      if (visible && !dialog.open) dialog.showModal();
      if (!visible && dialog.open) dialog.close();
    });

    this.destroyRef.onDestroy(() => {
      this.requestScope.set(null);
      this.cancelRequests();
    });
  }

  // =========================================================
  // Navigation
  // =========================================================

  showDirectory(): void {
    if (this.isBusy()) return;

    this.cancelPageRequests();
    this.resetLookups();
    this.resetPrices();
    this.resetComparison();
    this.activeView.set('directory');
    this.loadSupplierProducts();
  }

  showDetails(): void {
    const id = this.selectedSupplierProductId();
    if (this.isValidId(id)) this.openSupplierProduct(id);
  }

  openSupplierProduct(id: number): void {
    if (this.isBusy() || !this.isValidId(id) || !this.getScope()) return;

    this.cancelPageRequests();
    this.resetLookups();
    this.resetPrices();
    this.resetComparison();
    this.activeView.set('details');
    this.selectedSupplierProductId.set(id);
    this.selectedSupplierProduct.set(null);
    this.loadDetails(id);
  }

  refreshPage(): void {
    if (this.isBusy()) return;
    switch (this.activeView()) {
      case 'directory': this.loadSupplierProducts(); break;
      case 'details': this.showDetails(); break;
      case 'create': this.loadSuppliers(); this.loadCatalogProducts(); break;
      case 'edit': this.notificationService.info('Cancel editing to reload the latest details.'); break;
      case 'compare': this.searchComparison(); break;
    }
  }

  cancelForm(): void {
    if (this.isBusy()) return;
    if (this.activeView() === 'edit') this.showDetails();
    else this.showDirectory();
  }

  // =========================================================
  // Directory and Details
  // =========================================================

  loadSupplierProducts(): void {
    const scope = this.getScope();
    if (!scope) return;

    const query: SupplierProductListQuery = {
      search: this.search().trim() || undefined,
      includeInactive: true,
      isActive: this.selectedIsActive() ?? undefined,
      isPreferred: this.selectedIsPreferred() ?? undefined,
      isEligibleForPurchasing: this.selectedEligibility() ?? undefined,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.directoryError.set(null);
    this.runRequest(this.directoryRequest, scope, this.isLoadingProducts,
      this.supplierProductService.getSupplierProducts(scope.companyId, query),
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId)) {
          this.clearDirectory('Unable to verify supplier products.');
          return;
        }

        this.supplierProducts.set(result.items);
        this.totalCount.set(result.totalCount);
        this.totalPages.set(result.totalPages);

        if (result.pageNumber > Math.max(1, result.totalPages)) {
          this.pageNumber.set(Math.max(1, result.totalPages));
          this.reloadPage(this.directoryRequest, scope, () => this.loadSupplierProducts());
        }
      },
      error => this.clearDirectory(this.getErrorMessage(error, 'load supplier products')));
  }

  searchSupplierProducts(): void {
    if (this.isBusy()) return;
    if (this.search().trim().length > 200) {
      this.notificationService.warning('Search cannot exceed 200 characters.');
      return;
    }
    this.pageNumber.set(1);
    this.loadSupplierProducts();
  }

  clearFilters(): void {
    if (this.isBusy()) return;
    this.resetFilters();
    this.loadSupplierProducts();
  }

  changePageSize(size: number): void {
    if (this.isBusy() || !this.isPageSize(size)) return;
    this.pageSize.set(size);
    this.searchSupplierProducts();
  }

  changePage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.totalPages()) return;
    this.pageNumber.set(page);
    this.loadSupplierProducts();
  }

  private clearDirectory(message: string): void {
    this.supplierProducts.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
    this.directoryError.set(message);
    this.notificationService.error(message, { title: 'Unable to load supplier products' });
  }

  private loadDetails(id: number): void {
    const scope = this.getScope();
    if (!scope) return;

    this.detailsError.set(null);
    this.runRequest(this.detailsRequest, scope, this.isLoadingDetails,
      this.supplierProductService.getSupplierProductById(scope.companyId, id),
      item => {
        if (item.companyId !== scope.companyId || item.id !== id) {
          this.failDetails('Unable to verify supplier product details.');
          return;
        }
        this.selectedSupplierProduct.set(item);
        if (this.canViewPrices()) this.loadPrices();
      },
      error => this.failDetails(this.getErrorMessage(error, 'load supplier product details')));
  }

  private failDetails(message: string): void {
    this.selectedSupplierProduct.set(null);
    this.resetPrices();
    this.detailsError.set(message);
    this.notificationService.error(message, { title: 'Supplier product details' });
  }

  // =========================================================
  // Create and Edit
  // =========================================================

  startCreate(): void {
    if (this.isBusy() || !this.getScope() || !this.canCreate()) return;
    if (!this.canCreateWithLookups()) {
      this.notificationService.warning(
        'To add a supplier product, you need access to suppliers, products, product variants and units of measurement.');
      return;
    }

    this.cancelPageRequests();
    this.resetLookups();
    this.resetPrices();
    this.resetComparison();
    this.resetProductForm();
    this.activeView.set('create');
    this.loadSuppliers();
    this.loadCatalogProducts();
  }

  startEdit(): void {
    const item = this.selectedSupplierProduct();
    if (this.isBusy() || !this.getScope() || !this.canUpdate() ||
        !item || this.activeView() !== 'details' || this.isLoadingDetails()) return;

    this.cancelPageRequests();
    this.resetPrices();
    this.resetProductForm();
    this.editRowVersion = item.rowVersion;
    this.productForm.reset({
      supplierProductCode: item.supplierProductCode ?? '',
      supplierProductName: item.supplierProductName ?? '',
      conversionFactor: item.conversionFactor,
      minimumOrderQuantity: item.minimumOrderQuantity,
      leadTimeDays: item.leadTimeDays,
      notes: item.notes ?? ''
    });
    this.activeView.set('edit');
  }

  saveSupplierProduct(): void {
    const scope = this.getScope();
    const view = this.activeView();
    if (this.isBusy() || (view !== 'create' && view !== 'edit')) return;
    const blockedReason = this.saveBlockedReason();
    if (!scope || blockedReason) {
      this.notificationService.warning(blockedReason ?? 'Company access has changed. Reload this page.');
      return;
    }
    if (view === 'create' ? !this.canCreateWithLookups() : !this.canUpdate()) {
      this.notificationService.warning('You do not have permission to save this supplier product.');
      return;
    }

    this.productForm.markAllAsTouched();
    const form = this.productForm.getRawValue();
    const quantity = form.minimumOrderQuantity;
    const leadTime = form.leadTimeDays;

    if (this.productForm.invalid || !this.isValidQuantity(quantity) ||
        (leadTime !== null && (!Number.isInteger(leadTime) || leadTime < 0 || leadTime > 3650))) {
      this.notificationService.warning('Review the purchasing terms before saving.');
      return;
    }

    const terms = {
      supplierProductCode: this.optionalText(form.supplierProductCode),
      supplierProductName: this.optionalText(form.supplierProductName),
      minimumOrderQuantity: quantity,
      leadTimeDays: leadTime,
      notes: this.optionalText(form.notes)
    };

    if (view === 'create') {
      const supplier = this.selectedSupplier();
      const product = this.selectedProduct();
      const variant = this.selectedVariant();
      const base = this.baseUnit();
      const purchase = this.selectedPurchaseUnit();
      const factor = this.isSamePurchaseUnit() ? 1 : form.conversionFactor;

      if (this.isLoadingVariantDetails() || !supplier || supplier.companyId !== scope.companyId || !supplier.isActive ||
          supplier.approvalStatus !== SupplierApprovalStatus.Approved ||
          !product || !product.isActive || product.companyId !== scope.companyId ||
          !variant || !variant.isActive || variant.companyId !== scope.companyId ||
          variant.productId !== product.id || !base || !base.isActive ||
          base.companyId !== scope.companyId || base.id !== product.unitOfMeasureId ||
          !purchase || !purchase.isActive || purchase.companyId !== scope.companyId ||
          !this.isValidQuantity(factor)) {
        this.notificationService.warning('Select an approved supplier, an active product variant and valid purchase units.');
        return;
      }

      const request: CreateSupplierProductRequest = {
        ...terms,
        supplierId: supplier.id,
        productVariantId: variant.id,
        baseUnitOfMeasureId: base.id,
        purchaseUnitOfMeasureId: purchase.id,
        conversionFactor: factor
      };

      this.runRequest(this.mutationRequest, scope, this.isSaving,
        this.supplierProductService.createSupplierProduct(scope.companyId, request),
        item => this.completeMappingMutation(scope, item, null, 'Supplier product added successfully.'),
        error => this.mappingMutationFailed(error, 'add the supplier product', false));
      return;
    }

    const item = this.selectedSupplierProduct();
    if (!item || item.companyId !== scope.companyId || !this.editRowVersion) {
      this.notificationService.warning('Reload the supplier product before saving.');
      return;
    }

    if (item.rowVersion !== this.editRowVersion) {
      this.notificationService.warning('The product details have changed. Reload them before editing.');
      return;
    }

    if (terms.supplierProductCode === item.supplierProductCode &&
        terms.supplierProductName === item.supplierProductName &&
        terms.minimumOrderQuantity === item.minimumOrderQuantity &&
        terms.leadTimeDays === item.leadTimeDays && terms.notes === item.notes) {
      this.notificationService.info('Change the purchasing information before saving.');
      return;
    }

    const request: UpdateSupplierProductRequest = { ...terms, rowVersion: this.editRowVersion };

    this.runRequest(this.mutationRequest, scope, this.isSaving,
      this.supplierProductService.updateSupplierProduct(scope.companyId, item.id, request),
      updated => this.completeMappingMutation(scope, updated, item.id, 'Supplier product updated successfully.'),
      error => this.mappingMutationFailed(error, 'update the supplier product', true));
  }

  // =========================================================
  // Supplier Lookup
  // =========================================================

  searchSuppliers(): void {
    if (this.isBusy()) return;
    this.supplierPage.set(1);
    this.loadSuppliers();
  }

  changeSupplierPage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.supplierTotalPages()) return;
    this.supplierPage.set(page);
    this.loadSuppliers();
  }

  loadSuppliers(): void {
    const scope = this.getScope();
    if (!scope || !this.canViewSuppliers() || !this.isLookupView() ||
        (this.activeView() === 'create' && !this.canCreateWithLookups()) ||
        (this.activeView() === 'compare' && !this.canViewPrices())) return;

    this.supplierOptions.set([]);
    this.runRequest(this.supplierRequest, scope, this.isLoadingSuppliers,
      this.supplierService.getSuppliers(scope.companyId, {
        name: this.supplierSearch().trim() || undefined,
        isActive: true,
        sortBy: 'name',
        sortDirection: 'asc',
        pageNumber: this.supplierPage(),
        pageSize: 20
      }),
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId)) {
          this.lookupFailure('supplier'); return;
        }
        this.supplierOptions.set(result.items);
        this.supplierTotalPages.set(result.totalPages);
      }, error => this.notifyError(error, 'load suppliers'));
  }

  selectSupplier(item: Supplier): void {
    const scope = this.getScope();
    if (!scope || this.isBusy() || this.isLoadingSuppliers() ||
        !this.isLookupView() || !this.canViewSuppliers() ||
        (this.activeView() === 'create' && !this.canCreateWithLookups()) ||
        (this.activeView() === 'compare' && !this.canViewPrices()) ||
        !this.supplierOptions().some(option => option.id === item.id)) return;

    if (item.companyId !== scope.companyId || !item.isActive ||
        item.approvalStatus !== SupplierApprovalStatus.Approved) {
      this.notificationService.warning('Select an active, approved supplier.');
      return;
    }

    this.selectedSupplier.set(item);
    if (this.activeView() === 'compare') this.clearComparisonResult();
  }

  // =========================================================
  // Product and Variant Lookup
  // =========================================================

  searchCatalogProducts(): void {
    if (this.isBusy()) return;
    this.productPage.set(1);
    this.loadCatalogProducts();
  }

  changeCatalogPage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.productTotalPages()) return;
    this.productPage.set(page);
    this.loadCatalogProducts();
  }

  loadCatalogProducts(): void {
    const scope = this.getScope();
    if (!scope || !this.canSelectCatalogProduct() || !this.isLookupView()) return;

    this.productOptions.set([]);
    this.runRequest(this.catalogRequest, scope, this.isLoadingCatalogProducts,
      this.productService.getProducts(scope.companyId, {
        search: this.productSearch().trim() || undefined,
        isActive: true,
        sortBy: 'name',
        sortDirection: 'asc',
        pageNumber: this.productPage(),
        pageSize: 20
      }),
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId)) {
          this.lookupFailure('product'); return;
        }
        this.productOptions.set(result.items);
        this.productTotalPages.set(result.totalPages);
      }, error => this.notifyError(error, 'load products'));
  }

  selectProduct(item: Product): void {
    const scope = this.getScope();
    if (!scope || this.isBusy() || this.isLoadingCatalogProducts() ||
        !this.isLookupView() || !this.canSelectCatalogProduct() ||
        !this.productOptions().some(option => option.id === item.id) ||
        item.companyId !== scope.companyId || !item.isActive) return;

    this.cancelRequest(this.variantRequest);
    this.cancelRequest(this.variantDetailsRequest);
    this.isLoadingVariantDetails.set(false);
    this.cancelRequest(this.unitRequest);
    this.cancelRequest(this.baseUnitRequest);
    this.isLoadingVariants.set(false);
    this.isLoadingUnits.set(false);
    this.isLoadingBaseUnit.set(false);
    this.selectedProduct.set(item);
    this.selectedVariant.set(null);
    this.selectedVariantBarcode.set(null);
    this.variantSearch.set('');
    this.variantOptions.set([]);
    this.variantPage.set(1);
    this.variantTotalPages.set(0);
    this.baseUnit.set(null);
    this.selectedPurchaseUnit.set(null);
    this.unitSearch.set('');
    this.unitOptions.set([]);
    this.unitPage.set(1);
    this.unitTotalPages.set(0);
    this.productForm.controls.conversionFactor.setValue(1);

    if (this.activeView() === 'compare') {
      this.comparisonSource.set(null);
      this.clearComparisonResult();
    }

    this.loadVariants();
    this.loadBaseUnit(item);
    if (this.activeView() === 'create') this.loadUnits();
  }

  searchVariants(): void {
    if (this.isBusy()) return;
    this.variantPage.set(1);
    this.loadVariants();
  }

  changeVariantPage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.variantTotalPages()) return;
    this.variantPage.set(page);
    this.loadVariants();
  }

  loadVariants(): void {
    const scope = this.getScope();
    const product = this.selectedProduct();
    if (!scope || !product || !this.isLookupView() || !this.canSelectCatalogProduct()) return;

    this.variantOptions.set([]);
    this.runRequest(this.variantRequest, scope, this.isLoadingVariants,
      this.variantService.getVariants(scope.companyId, product.id, {
        sku: this.variantSearch().trim() || undefined,
        isActive: true,
        sortBy: 'sku',
        sortDirection: 'asc',
        pageNumber: this.variantPage(),
        pageSize: 20
      }),
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId ||
            item.productId !== product.id)) {
          this.lookupFailure('product variant'); return;
        }

        // Keep only identification fields needed by this module.
        const options: VariantOption[] = result.items.filter(item => item.isActive)
          .map(item => ({
            id: item.id, companyId: item.companyId, productId: item.productId,
            sku: item.sku, isActive: item.isActive
          }));
        this.variantOptions.set(options);
        this.variantTotalPages.set(result.totalPages);

        // Do not require the operator to select the only available variant.
        if (!this.selectedVariant() && !this.variantSearch().trim() &&
            result.totalCount === 1 && options.length === 1) {
          this.applySelectedVariant(scope, options[0]);
        }
      }, error => this.notifyError(error, 'load product variants'));
  }

  selectVariant(item: VariantOption): void {
    const scope = this.getScope();
    if (!scope || this.isBusy() || this.isLoadingVariants() || !this.isLookupView() ||
        !this.canSelectCatalogProduct() || item.companyId !== scope.companyId ||
        item.productId !== this.selectedProduct()?.id || !item.isActive ||
        !this.variantOptions().some(option => option.id === item.id)) return;

    this.applySelectedVariant(scope, item);
  }

  private applySelectedVariant(scope: RequestScope, item: VariantOption): void {
    this.selectedVariant.set(item);
    this.selectedVariantBarcode.set(null);
    if (this.activeView() === 'compare') this.clearComparisonResult();

    // Resolve a primary barcode for confirmation without storing
    // selling or cost price information in supplier product state.
    this.runRequest(this.variantDetailsRequest, scope, this.isLoadingVariantDetails,
      this.variantService.getVariant(scope.companyId, item.productId, item.id),
      result => {
        if (result.companyId !== scope.companyId || result.productId !== item.productId ||
            result.id !== item.id || !result.isActive ||
            this.selectedVariant()?.id !== item.id) {
          this.selectedVariant.set(null);
          this.lookupFailure('product variant');
          return;
        }

        const activeBarcodes = result.barcodes.filter(barcode => barcode.isActive);
        this.selectedVariantBarcode.set(
          activeBarcodes.find(barcode => barcode.isPrimary)?.barcode ??
          activeBarcodes[0]?.barcode ?? null);
      }, error => this.notifyError(error, 'load the selected product barcode'));
  }

  // =========================================================
  // Base Unit and Purchase Unit Lookup
  // =========================================================

  private loadBaseUnit(product: Product): void {
    const scope = this.getScope();
    if (!scope || !this.canViewUnits() || !this.isLookupView()) return;

    this.runRequest(this.baseUnitRequest, scope, this.isLoadingBaseUnit,
      this.unitService.getUnitOfMeasureById(scope.companyId, product.unitOfMeasureId),
      item => {
        if (item.companyId !== scope.companyId || item.id !== product.unitOfMeasureId ||
            !item.isActive) {
          this.lookupFailure('base unit'); return;
        }

        this.baseUnit.set(item);
        if (this.activeView() === 'create' && !this.selectedPurchaseUnit()) {
          this.selectedPurchaseUnit.set(item);
          this.productForm.controls.conversionFactor.setValue(1);
        }
      }, error => this.notifyError(error, 'load the base unit'));
  }

  searchUnits(): void {
    if (this.isBusy()) return;
    this.unitPage.set(1);
    this.loadUnits();
  }

  changeUnitPage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.unitTotalPages()) return;
    this.unitPage.set(page);
    this.loadUnits();
  }

  loadUnits(): void {
    const scope = this.getScope();
    if (!scope || this.activeView() !== 'create' || !this.canCreateWithLookups()) return;

    this.unitOptions.set([]);
    this.runRequest(this.unitRequest, scope, this.isLoadingUnits,
      this.unitService.getUnitsOfMeasurement(scope.companyId, {
        name: this.unitSearch().trim() || undefined,
        isActive: true,
        sortBy: 'name',
        sortDirection: 'asc',
        pageNumber: this.unitPage(),
        pageSize: 20
      }),
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId)) {
          this.lookupFailure('purchase unit'); return;
        }
        this.unitOptions.set(result.items.filter(item => item.isActive));
        this.unitTotalPages.set(result.totalPages);
      }, error => this.notifyError(error, 'load purchase units'));
  }

  selectPurchaseUnit(item: UnitOfMeasure): void {
    const scope = this.getScope();
    const base = this.baseUnit();
    if (!scope || this.isBusy() || this.isLoadingUnits() || !base ||
        this.activeView() !== 'create' || !this.canCreateWithLookups() ||
        item.companyId !== scope.companyId || !item.isActive ||
        (item.id !== base.id && !this.unitOptions().some(option => option.id === item.id))) return;

    if (this.selectedPurchaseUnit()?.id === item.id) return;
    this.selectedPurchaseUnit.set(item);
    this.productForm.controls.conversionFactor.setValue(item.id === base.id ? 1 : null);
  }

  useBaseUnit(): void {
    const base = this.baseUnit();
    if (base) this.selectPurchaseUnit(base);
  }

  private isLookupView(): boolean {
    return this.activeView() === 'create' || this.activeView() === 'compare';
  }

  private lookupFailure(name: string): void {
    this.notificationService.error('Unable to verify ' + name + ' information. Refresh and try again.');
  }

  // =========================================================
  // Status and Preferred Supplier Confirmation
  // =========================================================

  canPerformAction(action: SupplierProductAction): boolean {
    const item = this.selectedSupplierProduct();
    if (!item || this.activeView() !== 'details') return false;

    switch (action) {
      case 'activate': return this.canActivate() && !item.isActive;
      case 'deactivate': return this.canDeactivate() && item.isActive;
      case 'preferred':
        return this.canManagePreferred() && item.isEligibleForPurchasing && !item.isPreferred;
      case 'clear-preferred': return this.canManagePreferred() && item.isPreferred;
    }
  }

  requestAction(action: SupplierProductAction): void {
    const scope = this.getScope();
    const item = this.selectedSupplierProduct();
    if (!scope || !item || this.isBusy() || this.isLoadingDetails() ||
        item.companyId !== scope.companyId || !this.canPerformAction(action)) return;

    if (action !== 'preferred') {
      this.pendingAction.set({
        scope, item, action, expectedPreferredSupplierProductId: null, previousPreferred: null
      });
      return;
    }

    // Resolve the existing preferred mapping immediately before
    // confirmation. The backend checks this exact ID in its transaction.
    this.runRequest(this.preferredRequest, scope, this.isCheckingPreferred,
      this.supplierProductService.getSupplierProducts(scope.companyId, {
        productVariantId: item.productVariantId,
        isPreferred: true,
        isActive: true,
        pageNumber: 1,
        pageSize: 2
      }),
      result => {
        if (this.selectedSupplierProduct()?.id !== item.id ||
            this.selectedSupplierProduct()?.rowVersion !== item.rowVersion ||
            result.totalCount > 1 || result.items.length !== result.totalCount ||
            result.items.some(option => option.companyId !== scope.companyId ||
              option.productVariantId !== item.productVariantId ||
              !option.isActive || !option.isPreferred)) {
          this.lookupFailure('preferred supplier'); return;
        }

        const previousPreferred = result.items[0] ?? null;

        if (previousPreferred?.id === item.id) {
          this.notificationService.info('This supplier product is already preferred. Refresh the details.');
          return;
        }

        this.pendingAction.set({
          scope,
          item,
          action,
          expectedPreferredSupplierProductId: previousPreferred?.id ?? null,
          previousPreferred
        });
      }, error => this.notifyError(error, 'check the preferred supplier'));
  }

  cancelAction(): void {
    if (!this.isSaving()) this.pendingAction.set(null);
  }

  onActionDialogCancel(event: Event): void {
    event.preventDefault();
    this.cancelAction();
  }

  confirmAction(): void {
    const pending = this.pendingAction();
    const scope = this.getScope();
    const item = this.selectedSupplierProduct();

    if (!pending || !scope || pending.scope !== scope || !item || this.isSaving() ||
        item.id !== pending.item.id || item.rowVersion !== pending.item.rowVersion ||
        !this.canPerformAction(pending.action)) return;

    const id = item.id;
    const rowVersion = pending.item.rowVersion;
    let operation: Observable<SupplierProduct>;

    switch (pending.action) {
      case 'activate':
        operation = this.supplierProductService.activateSupplierProduct(scope.companyId, id, { rowVersion });
        break;
      case 'deactivate':
        operation = this.supplierProductService.deactivateSupplierProduct(scope.companyId, id, { rowVersion });
        break;
      case 'preferred':
        operation = this.supplierProductService.setPreferredSupplierProduct(scope.companyId, id, {
          rowVersion, expectedPreferredSupplierProductId: pending.expectedPreferredSupplierProductId
        });
        break;
      case 'clear-preferred':
        operation = this.supplierProductService.clearPreferredSupplierProduct(scope.companyId, id, {
          rowVersion, expectedPreferredSupplierProductId: null
        });
        break;
    }

    this.runRequest(this.mutationRequest, scope, this.isSaving, operation,
      updated => this.completeMappingMutation(scope, updated, id, 'Supplier product updated successfully.'),
      error => {
        this.pendingAction.set(null);
        this.mappingMutationFailed(error, 'change the supplier product', true);
      });
  }

  actionLabel(action: SupplierProductAction): string {
    switch (action) {
      case 'activate': return 'Activate supplier product';
      case 'deactivate': return 'Deactivate supplier product';
      case 'preferred': return 'Set as preferred supplier';
      case 'clear-preferred': return 'Remove supplier preference';
    }
  }

  private completeMappingMutation(
    scope: RequestScope,
    item: SupplierProduct,
    expectedId: number | null,
    message: string
  ): void {
    this.pendingAction.set(null);
    this.editRowVersion = null;

    if (item.companyId !== scope.companyId || !this.isValidId(item.id) ||
        (expectedId !== null && expectedId !== item.id)) {
      this.notificationService.error('The server response could not be verified. Refresh the directory.');
      this.cancelPageRequests();
      this.activeView.set('directory');
      this.selectedSupplierProduct.set(null);
      this.selectedSupplierProductId.set(null);
      this.resetPrices();
      this.resetLookups();
      this.loadSupplierProducts();
      return;
    }

    this.cancelPageRequests();
    this.resetLookups();
    this.resetPrices();
    this.resetProductForm();
    this.activeView.set('details');
    this.selectedSupplierProductId.set(item.id);
    this.selectedSupplierProduct.set(null);
    this.notificationService.success(message, { title: 'Supplier products' });
    this.loadDetails(item.id);
  }

  private mappingMutationFailed(error: HttpErrorResponse, action: string, existing: boolean): void {
    this.notifyError(error, action);

    // On an uncertain mutation outcome, reload before another write.
    if (existing && [0, 404, 409].includes(error.status)) {
      this.editRowVersion = null;
      this.pendingAction.set(null);
      this.resetPrices();
      this.selectedSupplierProduct.set(null);
      this.activeView.set('details');
      const id = this.selectedSupplierProductId();
      if (this.isValidId(id)) this.loadDetails(id);
    } else if (!existing && error.status === 0) {
      this.cancelPageRequests();
      this.resetLookups();
      this.activeView.set('directory');
      this.loadSupplierProducts();
      this.notificationService.info('Check the directory before trying to add this product again.');
    }
  }

  // =========================================================
  // Price Directory and History
  // =========================================================

  showPriceView(view: PriceView): void {
    if (this.isBusy() || !this.canViewPrices() || this.activeView() !== 'details' ||
        (view === 'history' && !this.canViewHistory())) return;
    if (this.activePriceView() === view) return;

    this.activePriceView.set(view);
    this.pricePageNumber.set(1);
    this.loadPrices();
  }

  searchPriceHistory(): void {
    if (this.isBusy() || this.activePriceView() !== 'history') return;

    const from = this.historyFrom();
    const to = this.historyTo();
    const quantity = this.historyMinimumQuantity();
    const currency = this.historyCurrency().trim().toUpperCase();

    if ((from && !this.isDateString(from)) || (to && !this.isDateString(to)) ||
        (from && to && from > to) ||
        (quantity !== null && !this.isValidQuantity(quantity)) ||
        (currency && !/^[A-Z]{3}$/.test(currency))) {
      this.notificationService.warning('Review the price history filters.');
      return;
    }

    this.pricePageNumber.set(1);
    this.loadPrices();
  }

  clearPriceHistoryFilters(): void {
    if (this.isBusy() || this.activePriceView() !== 'history') return;
    this.historyFrom.set('');
    this.historyTo.set('');
    this.historyCurrency.set('');
    this.historyMinimumQuantity.set(null);
    this.searchPriceHistory();
  }

  changePricePage(page: number): void {
    if (this.isBusy() || !this.isValidId(page) || page > this.priceTotalPages()) return;
    this.pricePageNumber.set(page);
    this.loadPrices();
  }

  changePricePageSize(size: number): void {
    if (this.isBusy() || !this.isPageSize(size)) return;
    this.pricePageSize.set(size);
    this.pricePageNumber.set(1);
    this.loadPrices();
  }

  loadPrices(): void {
    const scope = this.getScope();
    const item = this.selectedSupplierProduct();
    const view = this.activePriceView();
    if (!scope || !item || item.companyId !== scope.companyId ||
        this.activeView() !== 'details' || !this.canViewPrices() ||
        (view === 'history' && !this.canViewHistory())) return;

    this.pricesError.set(null);
    this.prices.set([]);
    this.priceData.set(null);

    if (view === 'history') {
      this.runRequest(this.pricesRequest, scope, this.isLoadingPrices,
        this.supplierProductService.getSupplierProductPriceHistory(scope.companyId, item.id, {
          effectiveFrom: this.historyFrom() || undefined,
          effectiveTo: this.historyTo() || undefined,
          minimumQuantity: this.historyMinimumQuantity() ?? undefined,
          currencyCode: this.historyCurrency().trim().toUpperCase() || undefined,
          pageNumber: this.pricePageNumber(),
          pageSize: this.pricePageSize()
        }),
        result => {
          if (!this.verifyPrices(scope, item.id, result.supplierProductId, result.items)) {
            this.failPrices('Unable to verify purchase price history.'); return;
          }
          this.applyPricePage(scope, result);
        }, error => this.failPrices(this.getErrorMessage(error, 'load purchase price history')));
      return;
    }

    this.runRequest(this.pricesRequest, scope, this.isLoadingPrices,
      this.supplierProductService.getSupplierProductPrices(scope.companyId, item.id, {
        scheduled: view === 'scheduled',
        pageNumber: this.pricePageNumber(),
        pageSize: this.pricePageSize()
      }),
      result => {
        if (!this.verifyPrices(scope, item.id, result.supplierProductId, result.items) ||
            result.scheduled !== (view === 'scheduled') ||
            !result.supplierProductRowVersion || !this.isDateString(result.businessDate)) {
          this.failPrices('Unable to verify purchase prices.'); return;
        }
        this.priceData.set(result);
        this.applyPricePage(scope, result);
      }, error => this.failPrices(this.getErrorMessage(error, 'load purchase prices')));
  }

  private verifyPrices(scope: RequestScope, id: number, resultId: number, items: SupplierProductPrice[]): boolean {
    return this.selectedSupplierProduct()?.id === id && resultId === id &&
      items.every(price => price.companyId === scope.companyId && price.supplierProductId === id);
  }

  private applyPricePage(scope: RequestScope, result: {
    items: SupplierProductPrice[];
    pageNumber: number;
    totalCount: number;
    totalPages: number;
  }): void {
    this.prices.set(result.items);
    this.priceTotalCount.set(result.totalCount);
    this.priceTotalPages.set(result.totalPages);

    if (result.pageNumber > Math.max(1, result.totalPages)) {
      this.pricePageNumber.set(Math.max(1, result.totalPages));
      this.reloadPage(this.pricesRequest, scope, () => this.loadPrices());
    }
  }

  private failPrices(message: string): void {
    this.prices.set([]);
    this.priceData.set(null);
    this.priceTotalCount.set(0);
    this.priceTotalPages.set(0);
    this.pricesError.set(message);
    this.notificationService.error(message, { title: 'Purchase prices' });
  }

  // =========================================================
  // Price Editing and Withdrawal
  // =========================================================

  openPriceEditor(price: SupplierProductPrice | null = null, withdraw = false): void {
    const scope = this.getScope();
    const item = this.selectedSupplierProduct();
    const data = this.priceData();

    if (!scope || !item || !data || this.isBusy() || this.isLoadingPrices() ||
        this.isLoadingDetails() || !this.canUpdatePrices() ||
        this.activeView() !== 'details' || this.activePriceView() === 'history' ||
        item.companyId !== scope.companyId || data.supplierProductId !== item.id ||
        (!withdraw && !item.isEligibleForPurchasing)) return;

    if (data.supplierProductRowVersion !== item.rowVersion) {
      this.notificationService.warning('The supplier product has changed. Refresh the details before editing prices.');
      return;
    }

    if (price && (!this.prices().some(option => option.id === price.id) ||
        price.companyId !== scope.companyId || price.supplierProductId !== item.id ||
        price.currencyCode !== data.currencyCode)) return;

    if (withdraw && (!price || price.isWithdrawn)) return;

    const effectiveFrom = price && price.effectiveFrom > data.businessDate
      ? price.effectiveFrom : data.businessDate;

    this.priceForm.reset({
      purchasePrice: withdraw ? null : price?.purchasePrice ?? null,
      minimumQuantity: price?.minimumQuantity ?? item.minimumOrderQuantity,
      effectiveFrom,
      reason: ''
    });

    this.priceEditor.set({
      scope, supplierProductId: item.id, rowVersion: data.supplierProductRowVersion,
      businessDate: data.businessDate, currencyCode: data.currencyCode, withdraw
    });
  }

  cancelPriceEditor(): void {
    if (this.isSaving()) return;
    this.priceEditor.set(null);
    this.priceForm.reset();
  }

  onPriceDialogCancel(event: Event): void {
    event.preventDefault();
    this.cancelPriceEditor();
  }

  savePrice(): void {
    const scope = this.getScope();
    const editor = this.priceEditor();
    const item = this.selectedSupplierProduct();
    const data = this.priceData();

    if (this.isSaving()) return;
    if (!scope || !editor || !item || !data ||
        editor.scope !== scope || !this.canUpdatePrices() ||
        item.id !== editor.supplierProductId || data.supplierProductId !== item.id ||
        item.rowVersion !== editor.rowVersion || data.supplierProductRowVersion !== editor.rowVersion ||
        (!editor.withdraw && !item.isEligibleForPurchasing)) {
      this.notificationService.warning(
        !this.auth.hasSessionIdentity()
          ? 'Your session is unavailable. Sign in again to continue.'
          : 'Purchase price access or product details have changed. Close the editor and reload.'
      );
      return;
    }

    this.priceForm.markAllAsTouched();
    const form = this.priceForm.getRawValue();
    const quantity = form.minimumQuantity;
    const price = form.purchasePrice;
    const reason = this.optionalText(form.reason);

    if (this.priceForm.invalid || !this.isValidQuantity(quantity) ||
        (!editor.withdraw && !this.isValidPrice(price)) ||
        (editor.withdraw && !reason) || !this.isDateString(form.effectiveFrom) ||
        form.effectiveFrom < editor.businessDate) {
      this.notificationService.warning(
        editor.withdraw ? 'Enter a valid effective date, quantity and reason for withdrawal.'
          : 'Enter a valid purchase price, quantity and effective date.');
      return;
    }

    const request: UpdateSupplierProductPriceRequest = {
      purchasePrice: editor.withdraw ? null : price,
      minimumQuantity: quantity,
      currencyCode: editor.currencyCode,
      effectiveFrom: form.effectiveFrom,
      rowVersion: editor.rowVersion,
      withdraw: editor.withdraw,
      reason
    };

    this.runRequest(this.mutationRequest, scope, this.isSaving,
      this.supplierProductService.updateSupplierProductPrice(scope.companyId, item.id, request),
      result => {
        this.priceEditor.set(null);
        this.priceForm.reset();

        if (!this.verifyPrices(scope, item.id, result.price.supplierProductId, [result.price]) ||
            !result.supplierProductRowVersion) {
          this.notificationService.error('The server response could not be verified. Refresh purchase prices.');
        } else if (result.hasChanges) {
          this.notificationService.success(
            editor.withdraw ? 'Price withdrawal recorded.' : 'Purchase price saved and recorded in history.',
            { title: 'Purchase price updated' });
        } else {
          this.notificationService.info('The selected price is already up to date.', { title: 'No price changes' });
        }

        this.refreshAfterPriceMutation(item.id);
      },
      error => {
        this.notifyError(error, 'save the purchase price');
        if ([0, 404, 409].includes(error.status)) {
          this.priceEditor.set(null);
          this.refreshAfterPriceMutation(item.id);
        }
      });
  }

  private refreshAfterPriceMutation(id: number): void {
    this.resetPrices();
    this.selectedSupplierProduct.set(null);
    this.loadDetails(id);
  }

  // =========================================================
  // Supplier Price Comparison
  // =========================================================

  startComparison(item: SupplierProduct | null = null): void {
    const scope = this.getScope();
    if (!scope || this.isBusy() || !this.canViewPrices() ||
        (item !== null && item.companyId !== scope.companyId)) return;

    if (!item && !this.canSelectCatalogProduct()) {
      this.notificationService.info('Open a supplier product to compare prices, or request catalog lookup access.');
      return;
    }

    this.cancelPageRequests();
    this.resetLookups();
    this.resetPrices();
    this.resetComparison();
    this.activeView.set('compare');
    this.comparisonSource.set(item);

    if (!item) this.loadCatalogProducts();
    if (this.canViewSuppliers()) this.loadSuppliers();
  }

  clearComparisonSupplier(): void {
    if (this.isBusy()) return;
    this.selectedSupplier.set(null);
    this.clearComparisonResult();
  }

  searchComparison(): void {
    if (this.isBusy()) return;
    this.comparisonPageNumber.set(1);
    this.loadComparison();
  }

  changeComparisonPage(page: number): void {
    const totalPages = this.comparisonResult()?.totalPages ?? 0;
    if (this.isBusy() || !this.isValidId(page) || page > totalPages) return;
    this.comparisonPageNumber.set(page);
    this.loadComparison();
  }

  changeComparisonPageSize(size: number): void {
    if (this.isBusy() || !this.isPageSize(size)) return;
    this.comparisonPageSize.set(size);
    this.searchComparison();
  }

  loadComparison(): void {
    const scope = this.getScope();
    const source = this.comparisonSource();
    const variant = this.selectedVariant();
    const product = this.selectedProduct();
    const base = this.baseUnit();
    const quantity = this.requestedBaseQuantity();
    const supplier = this.selectedSupplier();

    if (!scope || this.activeView() !== 'compare' || !this.canViewPrices()) return;

    const variantId = source?.productVariantId ?? variant?.id;
    if (this.isLoadingVariantDetails() || !this.isValidId(variantId ?? null) || !this.isValidQuantity(quantity) ||
        (source && source.companyId !== scope.companyId) ||
        (!source && (!variant || !product || !base || !this.canSelectCatalogProduct() ||
          variant.companyId !== scope.companyId || product.companyId !== scope.companyId ||
          base.companyId !== scope.companyId || variant.productId !== product.id ||
          !variant.isActive || !product.isActive || !base.isActive || base.id !== product.unitOfMeasureId)) ||
        (supplier && (supplier.companyId !== scope.companyId || !this.canViewSuppliers()))) {
      this.clearComparisonResult();
      this.notificationService.warning('Select a product variant and enter a valid required quantity.');
      return;
    }

    const query: SupplierProductPriceComparisonListQuery = {
      productVariantId: variantId!,
      requestedBaseQuantity: quantity,
      roundToWholePurchaseUnits: this.roundToWholePurchaseUnits(),
      supplierId: supplier?.id,
      sortBy: this.comparisonSortBy(),
      sortDirection: this.comparisonSortDirection(),
      pageNumber: this.comparisonPageNumber(),
      pageSize: this.comparisonPageSize()
    };

    this.comparisonError.set(null);
    this.comparisonResult.set(null);

    this.runRequest(this.comparisonRequest, scope, this.isLoadingComparison,
      this.supplierProductService.compareSupplierProductPrices(scope.companyId, query),
      result => {
        if (result.productVariantId !== query.productVariantId ||
            result.requestedBaseQuantity !== query.requestedBaseQuantity ||
            result.roundToWholePurchaseUnits !== query.roundToWholePurchaseUnits ||
            !this.isDateString(result.businessDate) ||
            result.items.some(option => option.companyId !== scope.companyId ||
              option.productVariantId !== query.productVariantId ||
              (query.supplierId !== undefined && option.supplierId !== query.supplierId) ||
              option.currencyCode !== result.currencyCode)) {
          this.failComparison('Unable to verify the comparison results.'); return;
        }

        this.comparisonResult.set(result);

        if (result.pageNumber > Math.max(1, result.totalPages)) {
          this.comparisonPageNumber.set(Math.max(1, result.totalPages));
          this.reloadPage(this.comparisonRequest, scope, () => this.loadComparison());
        }
      }, error => this.failComparison(this.getErrorMessage(error, 'compare supplier prices')));
  }

  clearComparisonResult(): void {
    this.cancelRequest(this.comparisonRequest);
    this.isLoadingComparison.set(false);
    this.comparisonResult.set(null);
    this.comparisonError.set(null);
    this.comparisonPageNumber.set(1);
  }

  private failComparison(message: string): void {
    this.comparisonResult.set(null);
    this.comparisonError.set(message);
    this.notificationService.error(message, { title: 'Price comparison' });
  }

  // =========================================================
  // Display Helpers
  // =========================================================

  approvalStatusLabel(status: SupplierApprovalStatus): string {
    switch (status) {
      case SupplierApprovalStatus.NotSubmitted: return 'Not submitted';
      case SupplierApprovalStatus.Pending: return 'Pending approval';
      case SupplierApprovalStatus.Approved: return 'Approved';
      case SupplierApprovalStatus.Rejected: return 'Rejected';
      default: return 'Unknown';
    }
  }

  approvalStatusClass(status: SupplierApprovalStatus): string {
    switch (status) {
      case SupplierApprovalStatus.Pending: return 'pending';
      case SupplierApprovalStatus.Approved: return 'approved';
      case SupplierApprovalStatus.Rejected: return 'rejected';
      default: return 'neutral';
    }
  }

  eligibilityLabel(item: SupplierProduct): string {
    if (item.isEligibleForPurchasing) return 'Available for purchasing';
    if (!item.isActive) return 'Supplier product inactive';
    if (!item.isSupplierActive) return 'Supplier inactive';
    if (!item.isSupplierApproved) return 'Supplier approval required';
    if (!item.isProductActive || !item.isVariantActive) return 'Product inactive';
    if (!item.isBaseUnitActive || !item.isPurchaseUnitActive) return 'Unit inactive';
    if (!item.isBaseUnitCurrent) return 'Base unit changed';
    return 'Unavailable for purchasing';
  }

  private optionalText(value: string): string | null {
    return value.trim() || null;
  }

  private isValidId(value: number | null): value is number {
    return value !== null && Number.isSafeInteger(value) && value > 0;
  }

  private isPageSize(value: number): boolean {
    return Number.isInteger(value) && value >= 1 && value <= 100;
  }

  private isValidQuantity(value: number | null): value is number {
    return value !== null && Number.isFinite(value) && value > 0 &&
      value < 100000000000000 && Number(value.toFixed(4)) === value;
  }

  private isValidPrice(value: number | null): value is number {
    return value !== null && Number.isFinite(value) && value >= 0 &&
      value < 100000000000000 && Number(value.toFixed(4)) === value;
  }

  private isDateString(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value <= '0001-01-01') return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  // =========================================================
  // Workspace Scope and Request Cancellation
  // =========================================================

  private getScope(): RequestScope | null {
    const scope = this.requestScope();
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
    return this.requestScope() === scope &&
      this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.hasSessionIdentity() &&
      this.workspaceContext.isInitialized() &&
      this.permissionStatus() === 'ready' &&
      this.canView() &&
      this.permissionSignature() === scope.permissionSignature;
  }

  private runRequest<T>(
    slot: RequestSlot,
    scope: RequestScope,
    loading: { set(value: boolean): void },
    operation: Observable<T>,
    next: (result: T) => void,
    error: (error: HttpErrorResponse) => void
  ): void {
    this.cancelRequest(slot);
    const version = slot.version;
    loading.set(true);

    const isCurrent = () =>
      slot.version === version && this.isCurrentScope(scope);

    slot.subscription = operation.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (isCurrent()) loading.set(false);
      })
    ).subscribe({
      next: result => { if (isCurrent()) next(result); },
      error: failure => { if (isCurrent()) error(failure); }
    });
  }

  private reloadPage(slot: RequestSlot, scope: RequestScope, reload: () => void): void {
    const version = slot.version;
    queueMicrotask(() => {
      if (this.isCurrentScope(scope) && slot.version === version) reload();
    });
  }

  private cancelRequest(slot: RequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private cancelPageRequests(): void {
    this.cancelRequest(this.directoryRequest);
    this.cancelRequest(this.detailsRequest);
    this.cancelRequest(this.supplierRequest);
    this.cancelRequest(this.catalogRequest);
    this.cancelRequest(this.variantRequest);
    this.cancelRequest(this.variantDetailsRequest);
    this.isLoadingVariantDetails.set(false);
    this.cancelRequest(this.unitRequest);
    this.cancelRequest(this.baseUnitRequest);
    this.cancelRequest(this.pricesRequest);
    this.cancelRequest(this.comparisonRequest);
    this.cancelRequest(this.preferredRequest);

    this.isLoadingProducts.set(false);
    this.isLoadingDetails.set(false);
    this.isLoadingSuppliers.set(false);
    this.isLoadingCatalogProducts.set(false);
    this.isLoadingVariants.set(false);
    this.isLoadingUnits.set(false);
    this.isLoadingBaseUnit.set(false);
    this.isLoadingPrices.set(false);
    this.isLoadingComparison.set(false);
    this.isCheckingPreferred.set(false);
  }

  private cancelRequests(): void {
    this.cancelPageRequests();
    this.cancelRequest(this.mutationRequest);
  }

  private resetFilters(): void {
    this.search.set('');
    this.selectedIsActive.set(null);
    this.selectedIsPreferred.set(null);
    this.selectedEligibility.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
  }

  private resetLookups(): void {
    this.supplierSearch.set('');
    this.supplierOptions.set([]);
    this.selectedSupplier.set(null);
    this.supplierPage.set(1);
    this.supplierTotalPages.set(0);

    this.productSearch.set('');
    this.productOptions.set([]);
    this.selectedProduct.set(null);
    this.productPage.set(1);
    this.productTotalPages.set(0);

    this.variantSearch.set('');
    this.variantOptions.set([]);
    this.selectedVariant.set(null);
    this.selectedVariantBarcode.set(null);
    this.variantPage.set(1);
    this.variantTotalPages.set(0);

    this.unitSearch.set('');
    this.unitOptions.set([]);
    this.baseUnit.set(null);
    this.selectedPurchaseUnit.set(null);
    this.unitPage.set(1);
    this.unitTotalPages.set(0);
  }

  private resetProductForm(): void {
    this.editRowVersion = null;
    this.productForm.reset({
      supplierProductCode: '', supplierProductName: '', conversionFactor: 1,
      minimumOrderQuantity: 1, leadTimeDays: null, notes: ''
    });
  }

  private resetPrices(): void {
    this.cancelRequest(this.pricesRequest);
    this.isLoadingPrices.set(false);
    this.activePriceView.set('current');
    this.prices.set([]);
    this.priceData.set(null);
    this.pricesError.set(null);
    this.pricePageNumber.set(1);
    this.priceTotalCount.set(0);
    this.priceTotalPages.set(0);
    this.historyFrom.set('');
    this.historyTo.set('');
    this.historyCurrency.set('');
    this.historyMinimumQuantity.set(null);
    this.priceEditor.set(null);
    this.priceForm.reset();
  }

  private resetComparison(): void {
    this.clearComparisonResult();
    this.comparisonSource.set(null);
    this.requestedBaseQuantity.set(1);
    this.roundToWholePurchaseUnits.set(true);
    this.comparisonSortBy.set('total');
    this.comparisonSortDirection.set('asc');
  }

  private resetWorkspace(): void {
    this.requestScope.set(null);
    this.cancelRequests();
    this.pendingAction.set(null);
    this.isSaving.set(false);
    this.activeView.set('directory');
    this.supplierProducts.set([]);
    this.selectedSupplierProduct.set(null);
    this.selectedSupplierProductId.set(null);
    this.directoryError.set(null);
    this.detailsError.set(null);
    this.totalCount.set(0);
    this.totalPages.set(0);
    this.pageSize.set(20);
    this.pricePageSize.set(20);
    this.comparisonPageSize.set(20);
    this.resetFilters();
    this.resetLookups();
    this.resetProductForm();
    this.resetPrices();
    this.resetComparison();
  }

  // =========================================================
  // Error Handling
  // =========================================================

  private notifyError(error: HttpErrorResponse, action: string): void {
    this.notificationService.error(this.getErrorMessage(error, action), { title: 'Supplier products' });
  }

  private getErrorMessage(error: HttpErrorResponse, action: string): string {
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.error?.code === 'session_refresh_unavailable') {
      return 'Unable to refresh your session. Check your connection and try again.';
    }
    if (error.error?.code === 'session_refreshed_retry') {
      return 'Your session has been refreshed. Review the information and save again.';
    }
    if (error.status === 401) return 'Your session could not be authorized. Sign in again if the problem continues.';
    if (error.status === 403) return 'You do not have permission to perform this action.';
    if (error.status === 404) return 'The requested information is unavailable. Refresh and try again.';

    const code = error.error?.code;
    switch (code) {
      case 'duplicate_mapping': return 'This supplier and purchase pack are already registered for the product.';
      case 'duplicate_supplier_product_code': return 'This supplier product code is already in use.';
      case 'supplier_unavailable': return 'Choose an active, approved supplier.';
      case 'product_unavailable': return 'Choose an available product variant.';
      case 'unit_unavailable': return 'Choose an active unit of measurement.';
      case 'base_unit_changed': return 'The product base unit has changed. Select the product again.';
      case 'supplier_product_unavailable': return 'This supplier product is not available for purchasing.';
      case 'preferred_supplier_changed': return 'The preferred supplier has changed. Refresh and try again.';
      case 'concurrency_conflict': return 'The information has changed. Refresh and try again.';
      case 'company_settings_invalid': return 'The company currency or time zone needs configuration. Contact your administrator.';
      case 'currency_changed': return 'The company currency has changed. Refresh purchase prices.';
      case 'effective_date_in_past': return 'Choose today or a future effective date.';
      case 'price_tier_not_found': return 'No applicable price exists for the selected quantity and date.';
      case 'comparison_limit_exceeded': return this.canViewSuppliers()
        ? 'Select a supplier to narrow the price comparison.'
        : 'Request supplier directory access to narrow the price comparison.';
    }

    if (error.status === 400) return 'Review the information you entered and try again.';
    if (error.status === 409) return 'The information has changed or is unavailable. Refresh and try again.';
    return 'Unable to ' + action + '. Please try again.';
  }
}