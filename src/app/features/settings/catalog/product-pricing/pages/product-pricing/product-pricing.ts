import { A11yModule } from '@angular/cdk/a11y';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Observable, Subject, Subscription, debounceTime, finalize } from 'rxjs';

import {
  ProductPrice,
  ProductPriceHistory,
  ProductPriceListQuery,
  ProductPriceHistoryListQuery,
  UpdateProductPriceRequest
} from '../../models/product-price.model';
import { ProductPriceService } from '../../service/product-price.service';
import { ProductCategoryService } from '../../../product-categories/service/product-category.service';
import { ProductBrandService } from '../../../product-brands/service/product-brand.service';

import { AuthService } from '../../../../../../core/auth/services/auth.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';

type PricingView = 'directory' | 'history';
type PricingSortBy = NonNullable<ProductPriceListQuery['sortBy']>;
type PricingLookupType = 'category' | 'brand';
type CostPriceAction = 'keep' | 'replace' | 'clear';

interface PricingRequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface PricingRequestSlot {
  version: number;
  subscription: Subscription | null;
}

interface PricingPage<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  canViewCostPrice: boolean;
  loading: boolean;
  failed: boolean;
}

interface PricingPageResult<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  canViewCostPrice: boolean;
}

interface PricingLookupOption {
  id: number;
  companyId: number;
  name: string;
  code: string;
  isActive: boolean;
}

interface PricingLookupState {
  items: PricingLookupOption[];
  search: string;
  pageNumber: number;
  totalPages: number;
  loading: boolean;
  failed: boolean;
  loaded: boolean;
}

interface PriceEditDraft {
  sellingPrice: string;
  costAction: CostPriceAction;
  costPrice: string;
  reason: string;
}

function emptyPage<T>(pageSize = 20): PricingPage<T> {
  return {
    items: [], pageNumber: 1, pageSize,
    totalCount: 0, totalPages: 0, canViewCostPrice: false,
    loading: false, failed: false
  };
}

function emptyLookup(): PricingLookupState {
  return {
    items: [], search: '', pageNumber: 1, totalPages: 0,
    loading: false, failed: false, loaded: false
  };
}

// Preserve decimal text until submission. The API uses decimal(18,4);
// JSON numbers in JavaScript cannot represent that entire range exactly.
function parsePrice(value: string): number | null {
  const text = value.trim();

  if (!/^\d+(?:\.\d{1,4})?$/.test(text)) return null;

  const [whole = '', fraction = ''] = text.split('.');
  const integerPart = whole.replace(/^0+(?=\d)/, '');
  const decimalPart = fraction.replace(/0+$/, '');
  const normalized = decimalPart ? `${integerPart}.${decimalPart}` : integerPart;
  const amount = Number(normalized);

  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount >= 100000000000 ||
    !Number.isSafeInteger(Math.round(amount * 10000)) ||
    String(amount) !== normalized
  ) return null;

  return amount;
}

// Calendar dates are in the browser's local time zone. The API expects
// an inclusive UTC start and an exclusive UTC end.
function localDateToUtc(value: string, nextDay = false): string | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid date.');

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    year < 1900 || year > 9998 ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) throw new Error('Invalid date.');

  if (nextDay) date.setDate(date.getDate() + 1);
  return date.toISOString();
}

@Component({
  selector: 'app-product-pricing',
  standalone: true,
  imports: [DecimalPipe, DatePipe, ReactiveFormsModule, A11yModule],
  templateUrl: './product-pricing.html',
  styleUrl: './product-pricing.scss'
})
export class ProductPricing {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly priceService = inject(ProductPriceService);
  private readonly categoryService = inject(ProductCategoryService);
  private readonly brandService = inject(ProductBrandService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);

  // =========================================================
  // Workspace and Permissions
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;
  readonly companyDisplayName = this.workspaceContext.companyDisplayName;
  readonly permissionStatus = this.permissionService.companyStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productPricing.view)
  );
  readonly canUpdate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productPricing.update)
  );
  readonly canViewHistory = computed(() =>
    this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productPricing.historyView)
  );
  readonly canViewCost = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productPricing.costView)
  );
  readonly canUpdateCost = computed(() =>
    this.canViewCost() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productPricing.costUpdate)
  );
  readonly canViewCategories = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productCategories.view)
  );
  readonly canViewBrands = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBrands.view)
  );

  private readonly permissionSignature = computed(() =>
    [
      this.canView(), this.canUpdate(), this.canViewHistory(),
      this.canViewCost(), this.canUpdateCost(),
      this.canViewCategories(), this.canViewBrands()
    ].join(':')
  );

  // =========================================================
  // Directory and History State
  // =========================================================

  readonly activeView = signal<PricingView>('directory');
  readonly directory = signal<PricingPage<ProductPrice>>(emptyPage());
  readonly history = signal<PricingPage<ProductPriceHistory>>(emptyPage());
  readonly activePage = computed(() =>
    this.activeView() === 'directory' ? this.directory() : this.history()
  );
  readonly pageSizeOptions = [10, 20, 50, 100] as const;
  readonly searchTerm = signal('');
  readonly historySearchTerm = signal('');
  readonly selectedIsActive = signal<boolean | null>(null);
  readonly sortBy = signal<PricingSortBy>('name');
  readonly sortDirection = signal<'asc' | 'desc'>('asc');
  readonly filtersOpen = signal(false);

  readonly selectedCategory = signal<PricingLookupOption | null>(null);
  readonly selectedBrand = signal<PricingLookupOption | null>(null);
  readonly lookupTypes: readonly PricingLookupType[] = ['category', 'brand'];
  readonly categoryLookup = signal<PricingLookupState>(emptyLookup());
  readonly brandLookup = signal<PricingLookupState>(emptyLookup());

  readonly historyProduct = signal<Pick<ProductPrice, 'productVariantId' | 'productName' | 'sku'> | null>(null);
  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly dateError = signal('');
  readonly appliedDateRange = signal('');
  private appliedFromUtc: string | undefined;
  private appliedToUtc: string | undefined;

  readonly showDirectoryCost = computed(() =>
    this.canViewCost() && this.directory().canViewCostPrice
  );
  readonly showHistoryCost = computed(() =>
    this.canViewCost() && this.history().canViewCostPrice
  );
  readonly showUpdateAction = computed(() =>
    this.canUpdate() || (this.canUpdateCost() && this.showDirectoryCost())
  );
  readonly firstRecord = computed(() => {
    const page = this.activePage();
    return page.totalCount ? (page.pageNumber - 1) * page.pageSize + 1 : 0;
  });
  readonly lastRecord = computed(() => {
    const page = this.activePage();
    return Math.min(page.pageNumber * page.pageSize, page.totalCount);
  });

  // =========================================================
  // Price Editor
  // =========================================================

  readonly editingProduct = signal<ProductPrice | null>(null);
  readonly isSaving = signal(false);
  readonly isSubmitted = signal(false);
  readonly requiresRefresh = signal(false);

  readonly priceForm = this.formBuilder.nonNullable.group({
    sellingPrice: '',
    costAction: this.formBuilder.nonNullable.control<CostPriceAction>('keep'),
    costPrice: '',
    reason: ''
  });

  readonly canEditSellingPrice = computed(() => {
    const product = this.editingProduct();
    return !!product && this.canUpdate() && parsePrice(String(product.sellingPrice)) !== null;
  });

  readonly canEditCostPrice = computed(() => {
    const product = this.editingProduct();
    return !!product && this.showDirectoryCost() && this.canUpdateCost() &&
      (product.costPrice === null || parsePrice(String(product.costPrice)) !== null);
  });

  // =========================================================
  // Request Lifecycle
  // =========================================================

  private readonly requestScope = signal<PricingRequestScope | null>(null);
  private readonly directoryRequest: PricingRequestSlot = { version: 0, subscription: null };
  private readonly historyRequest: PricingRequestSlot = { version: 0, subscription: null };
  private readonly categoryRequest: PricingRequestSlot = { version: 0, subscription: null };
  private readonly brandRequest: PricingRequestSlot = { version: 0, subscription: null };
  private readonly mutationRequest: PricingRequestSlot = { version: 0, subscription: null };
  private readonly searchInput = new Subject<{ scope: PricingRequestScope; version: number; view: PricingView }>();
  private searchVersion = 0;

  constructor() {
    this.searchInput
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version, view }) => {
        if (this.isCurrentScope(scope) && version === this.searchVersion && view === this.activeView()) {
          this.loadActivePage(1);
        }
      });

    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.isAuthenticated();
      const permissionStatus = this.permissionStatus();
      const permissionSignature = this.permissionSignature();
      const canView = this.canView();

      untracked(() => {
        this.resetWorkspace();

        if (
          !initialized || !authenticated || !canView ||
          permissionStatus !== 'ready' || !this.isValidId(companyId)
        ) return;

        this.requestScope.set({ companyId, sessionGeneration, permissionSignature });
        this.loadDirectory(1);
      });
    });

    this.destroyRef.onDestroy(() => {
      this.requestScope.set(null);
      this.cancelAllRequests();
    });
  }

  refreshPermissions(): void {
    this.permissionService.refresh();
  }

  hasCurrentAccess(): boolean {
    return this.getScope() !== null;
  }

  // =========================================================
  // Directory and History Operations
  // =========================================================

  showView(view: PricingView): void {
    if (!this.getScope() || this.isSaving() || this.editingProduct() ||
        (view === 'history' && !this.canViewHistory())) return;
    if (view === this.activeView()) return;

    ++this.searchVersion;
    this.activeView.set(view);
    if (view === 'history') {
      this.loadHistory(1);
    } else {
      this.loadDirectory(1);
    }
  }

  openProductHistory(product: ProductPrice): void {
    const scope = this.getScope();
    if (!scope || !this.canViewHistory() || product.companyId !== scope.companyId ||
        this.isSaving() || this.editingProduct()) return;

    this.historyProduct.set({
      productVariantId: product.productVariantId,
      productName: product.productName,
      sku: product.sku
    });
    this.historySearchTerm.set('');
    this.fromDate.set('');
    this.toDate.set('');
    this.dateError.set('');
    this.appliedFromUtc = undefined;
    this.appliedToUtc = undefined;
    this.appliedDateRange.set('');
    this.activeView.set('history');
    this.loadHistory(1);
  }

  clearHistoryProduct(): void {
    this.historyProduct.set(null);
    this.loadHistory(1);
  }

  onSearchInput(value: string): void {
    const scope = this.getScope();
    if (!scope) return;

    const view = this.activeView();
    if (view === 'directory') {
      this.searchTerm.set(value);
      this.cancelRequest(this.directoryRequest);
      this.directory.update(page => ({ ...emptyPage<ProductPrice>(page.pageSize), loading: true }));
    } else {
      this.historySearchTerm.set(value);
      this.cancelRequest(this.historyRequest);
      this.history.update(page => ({ ...emptyPage<ProductPriceHistory>(page.pageSize), loading: true }));
    }

    this.searchInput.next({ scope, version: ++this.searchVersion, view });
  }

  search(): void {
    this.loadActivePage(1);
  }

  refresh(): void {
    if (!this.editingProduct() && !this.isSaving()) {
      this.loadActivePage(this.activePage().pageNumber);
    }
  }

  filterByStatus(value: string): void {
    this.selectedIsActive.set(value === 'active' ? true : value === 'inactive' ? false : null);
    this.loadDirectory(1);
  }

  sortPrices(value: PricingSortBy): void {
    if (value === this.sortBy()) {
      this.sortDirection.set(this.sortDirection() === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortBy.set(value);
      this.sortDirection.set('asc');
    }
    this.loadDirectory(1);
  }

  isPriceWithinDisplayRange(value: number | null): boolean {
    return value === null || parsePrice(String(value)) !== null;
  }

  sortIcon(value: PricingSortBy): string {
    return this.sortBy() === value
      ? (this.sortDirection() === 'asc' ? 'arrow_upward' : 'arrow_downward')
      : 'unfold_more';
  }

  sortAria(value: PricingSortBy): 'ascending' | 'descending' | null {
    return this.sortBy() === value
      ? (this.sortDirection() === 'asc' ? 'ascending' : 'descending')
      : null;
  }

  changePageSize(value: string): void {
    const size = Number(value);
    if (!this.pageSizeOptions.some(option => option === size)) return;

    if (this.activeView() === 'directory') {
      this.directory.update(page => ({ ...page, pageSize: size }));
    } else {
      this.history.update(page => ({ ...page, pageSize: size }));
    }
    this.loadActivePage(1);
  }

  changePage(delta: number): void {
    const page = this.activePage();
    const next = page.pageNumber + delta;
    if (!page.loading && !page.failed && next >= 1 && next <= page.totalPages) {
      this.loadActivePage(next);
    }
  }

  clearFilters(): void {
    if (this.activeView() === 'directory') {
      this.searchTerm.set('');
      this.selectedIsActive.set(null);
      this.selectedCategory.set(null);
      this.selectedBrand.set(null);
      this.sortBy.set('name');
      this.sortDirection.set('asc');
    } else {
      this.historySearchTerm.set('');
      this.historyProduct.set(null);
      this.fromDate.set('');
      this.toDate.set('');
      this.appliedFromUtc = undefined;
      this.appliedToUtc = undefined;
      this.appliedDateRange.set('');
      this.dateError.set('');
    }
    this.loadActivePage(1);
  }

  applyDates(): void {
    this.dateError.set('');
    try {
      if (this.fromDate() && this.toDate() && this.fromDate() > this.toDate()) {
        this.dateError.set('End date must be on or after the start date.');
        return;
      }

      const fromUtc = localDateToUtc(this.fromDate());
      const toUtc = localDateToUtc(this.toDate(), true);
      this.appliedFromUtc = fromUtc;
      this.appliedToUtc = toUtc;
      this.appliedDateRange.set(this.fromDate() || this.toDate()
        ? `Applied dates: ${this.fromDate() || 'Any start'} – ${this.toDate() || 'Any end'}`
        : '');
      this.loadHistory(1);
    } catch {
      this.dateError.set('Enter a valid start and end date.');
    }
  }

  private loadActivePage(pageNumber: number): void {
    if (this.activeView() === 'directory') this.loadDirectory(pageNumber);
    else this.loadHistory(pageNumber);
  }

  private loadDirectory(pageNumber: number): void {
    const scope = this.getScope();
    if (!scope) return;

    ++this.searchVersion;
    const query: ProductPriceListQuery = {
      search: this.searchTerm().trim() || undefined,
      isActive: this.selectedIsActive() ?? undefined,
      categoryId: this.canViewCategories() ? this.selectedCategory()?.id : undefined,
      brandId: this.canViewBrands() ? this.selectedBrand()?.id : undefined,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber,
      pageSize: this.directory().pageSize
    };

    this.loadPage(
      this.directory, this.directoryRequest, scope, pageNumber,
      this.priceService.getProductPrices(scope.companyId, query),
      result => this.loadDirectory(result),
      'Unable to load current product prices.'
    );
  }

  private loadHistory(pageNumber: number): void {
    const scope = this.getScope();
    if (!scope || !this.canViewHistory()) return;

    ++this.searchVersion;
    const query: ProductPriceHistoryListQuery = {
      productVariantId: this.historyProduct()?.productVariantId,
      search: this.historySearchTerm().trim() || undefined,
      fromUtc: this.appliedFromUtc,
      toUtc: this.appliedToUtc,
      pageNumber,
      pageSize: this.history().pageSize
    };

    this.loadPage(
      this.history, this.historyRequest, scope, pageNumber,
      this.priceService.getProductPriceHistory(scope.companyId, query),
      result => this.loadHistory(result),
      'Unable to load price history.'
    );
  }

  private loadPage<T extends { companyId: number; productVariantId: number }>(
    state: WritableSignal<PricingPage<T>>,
    slot: PricingRequestSlot,
    scope: PricingRequestScope,
    pageNumber: number,
    operation: Observable<PricingPageResult<T>>,
    reload: (pageNumber: number) => void,
    fallback: string
  ): void {
    const pageSize = state().pageSize;
    state.set({ ...emptyPage<T>(pageSize), pageNumber, loading: true });

    this.runRequest(
      slot, scope, operation,
      result => {
        if (result.items.some(item =>
          item.companyId !== scope.companyId || !this.isValidId(item.productVariantId)
        ) || (result.canViewCostPrice && !this.canViewCost())) {
          state.set({ ...emptyPage<T>(pageSize), failed: true });
          this.notificationService.error('Unable to verify the pricing results.', { title: 'Product pricing' });
          return;
        }

        if (result.totalPages > 0 && pageNumber > result.totalPages) {
          reload(result.totalPages);
          return;
        }

        state.set({
          ...result,
          pageNumber: result.totalCount ? result.pageNumber : 1,
          loading: false,
          failed: false
        });
      },
      error => {
        state.set({ ...emptyPage<T>(pageSize), failed: true });
        this.notifyError(error, fallback);
      },
      () => state.update(page => ({ ...page, loading: false }))
    );
  }

  // =========================================================
  // Category and Brand Lookups
  // =========================================================

  toggleFilters(): void {
    this.filtersOpen.update(open => !open);
    if (!this.filtersOpen()) return;

    if (this.canViewCategories() && !this.categoryLookup().loaded && !this.categoryLookup().loading) {
      this.loadLookup('category', 1);
    }
    if (this.canViewBrands() && !this.brandLookup().loaded && !this.brandLookup().loading) {
      this.loadLookup('brand', 1);
    }
  }

  onLookupSearch(type: PricingLookupType, value: string): void {
    if (!this.getScope()) return;
    this.cancelRequest(type === 'category' ? this.categoryRequest : this.brandRequest);
    this.lookupState(type).set({ ...emptyLookup(), search: value });
  }

  loadLookup(type: PricingLookupType, pageNumber: number): void {
    const scope = this.getScope();
    if (!scope || (type === 'category' ? !this.canViewCategories() : !this.canViewBrands())) return;

    const state = this.lookupState(type);
    const search = state().search.trim();
    const query = {
      includeInactive: true,
      name: search || undefined,
      sortBy: 'name',
      sortDirection: 'asc' as const,
      pageNumber,
      pageSize: 50
    };
    const operation: Observable<{ items: PricingLookupOption[]; pageNumber: number; totalPages: number }> =
      type === 'category'
        ? this.categoryService.getProductCategories(scope.companyId, query)
        : this.brandService.getProductBrands(scope.companyId, query);

    state.update(current => ({ ...current, loading: true, failed: false, items: [] }));
    this.runRequest(
      type === 'category' ? this.categoryRequest : this.brandRequest, scope, operation,
      result => {
        if (result.items.some(item => item.companyId !== scope.companyId || !this.isValidId(item.id))) {
          state.update(current => ({ ...current, failed: true, loaded: false }));
          this.notificationService.error('Unable to verify the filter options.', { title: 'Product pricing' });
          return;
        }

        if (result.totalPages > 0 && pageNumber > result.totalPages) {
          this.loadLookup(type, result.totalPages);
          return;
        }

        state.update(current => ({
          ...current, items: result.items, pageNumber: result.totalPages ? result.pageNumber : 1,
          totalPages: result.totalPages, loaded: true
        }));
      },
      error => {
        state.update(current => ({ ...current, failed: true, loaded: false }));
        this.notifyError(error, `Unable to load ${type} filters.`);
      },
      () => state.update(current => ({ ...current, loading: false }))
    );
  }

  selectLookup(type: PricingLookupType, value: string): void {
    const scope = this.getScope();
    if (!scope || (type === 'category' ? !this.canViewCategories() : !this.canViewBrands())) return;

    const selected = type === 'category' ? this.selectedCategory : this.selectedBrand;
    if (!value) {
      selected.set(null);
    } else {
      const option = this.lookupState(type)().items.find(item => item.id === Number(value));
      if (!option || option.companyId !== scope.companyId) return;
      selected.set(option);
    }

    this.loadDirectory(1);
  }

  lookupContainsSelection(items: PricingLookupOption[], id: number): boolean {
    return items.some(item => item.id === id);
  }

  private lookupState(type: PricingLookupType): WritableSignal<PricingLookupState> {
    return type === 'category' ? this.categoryLookup : this.brandLookup;
  }

  // =========================================================
  // Update Price
  // =========================================================

  openPriceEditor(product: ProductPrice): void {
    const scope = this.getScope();
    if (!scope || product.companyId !== scope.companyId || !this.showUpdateAction() ||
        !product.rowVersion || this.isSaving() || this.editingProduct()) return;

    this.editingProduct.set(product);
    this.requiresRefresh.set(false);
    this.isSubmitted.set(false);
    this.priceForm.reset({
      sellingPrice: String(product.sellingPrice),
      costAction: 'keep',
      costPrice: this.showDirectoryCost() && product.costPrice !== null ? String(product.costPrice) : '',
      reason: ''
    });
  }

  closeEditor(): void {
    if (this.isSaving()) return;

    const reload = this.requiresRefresh();
    this.resetEditor();
    if (reload) this.loadDirectory(this.directory().pageNumber);
  }

  priceInputError(field: 'sellingPrice' | 'costPrice'): boolean {
    const control = this.priceForm.controls[field];
    const relevant = field === 'sellingPrice'
      ? this.canEditSellingPrice()
      : this.canEditCostPrice() && this.priceForm.controls.costAction.value === 'replace';

    return relevant && (this.isSubmitted() || control.touched) && parsePrice(control.value) === null;
  }

  reasonError(): boolean {
    const control = this.priceForm.controls.reason;
    return (this.isSubmitted() || control.touched) &&
      (!control.value.trim() || control.value.trim().length > 500);
  }

  savePrice(): void {
    const scope = this.getScope();
    const product = this.editingProduct();

    if (!scope || !product || product.companyId !== scope.companyId ||
        this.isSaving() || this.requiresRefresh() || !product.rowVersion) return;

    this.isSubmitted.set(true);
    const draft: PriceEditDraft = this.priceForm.getRawValue();

    if (this.priceInputError('sellingPrice') || this.priceInputError('costPrice') || this.reasonError()) {
      this.priceForm.markAllAsTouched();
      return;
    }

    const sellingPrice = this.canEditSellingPrice() ? parsePrice(draft.sellingPrice) : null;
    const sellingChanged = sellingPrice !== null && sellingPrice !== product.sellingPrice;
    const costPrice = this.canEditCostPrice() && draft.costAction === 'replace'
      ? parsePrice(draft.costPrice)
      : null;
    const costChanged = this.canEditCostPrice() && (
      (draft.costAction === 'replace' && costPrice !== null && costPrice !== product.costPrice) ||
      (draft.costAction === 'clear' && product.costPrice !== null)
    );

    if (!sellingChanged && !costChanged) {
      this.notificationService.info('Change a selling or cost price before saving.', { title: 'No price changes' });
      return;
    }

    const request: UpdateProductPriceRequest = {
      sellingPrice: sellingChanged ? sellingPrice : null,
      updateCostPrice: costChanged,
      costPrice: costChanged ? costPrice : null,
      reason: draft.reason.trim(),
      rowVersion: product.rowVersion
    };

    this.isSaving.set(true);
    this.runRequest(
      this.mutationRequest, scope,
      this.priceService.updateProductPrice(scope.companyId, product.productVariantId, request),
      result => {
        if (result.companyId !== scope.companyId || result.id !== product.productVariantId ||
            result.productId !== product.productId || !result.rowVersion) {
          this.requiresRefresh.set(true);
          this.notificationService.error('The server response could not be verified. Refresh prices before trying again.', {
            title: 'Product pricing'
          });
          return;
        }

        this.resetEditor();
        this.cancelRequest(this.historyRequest);
        this.history.set(emptyPage(this.history().pageSize));
        this.notificationService.success('Product price updated and recorded in price history.', { title: 'Price updated' });
        this.loadDirectory(this.directory().pageNumber);
      },
      error => {
        // Do not automatically retry a write whose outcome may be unknown.
        if (error.status === 0 || error.status === 404 || error.status === 409 ||
            error.status === 401 || error.status === 403 || error.status >= 500) {
          this.requiresRefresh.set(true);
        }
        this.notifyError(error, 'Unable to update the product price.');
      },
      () => this.isSaving.set(false)
    );
  }

  // =========================================================
  // Workspace Reset and Request Cancellation
  // =========================================================

  private resetEditor(): void {
    this.editingProduct.set(null);
    this.isSubmitted.set(false);
    this.requiresRefresh.set(false);
    this.priceForm.reset({ sellingPrice: '', costAction: 'keep', costPrice: '', reason: '' });
  }

  private resetWorkspace(): void {
    this.requestScope.set(null);
    this.cancelAllRequests();
    this.resetEditor();
    this.isSaving.set(false);
    this.activeView.set('directory');
    this.directory.set(emptyPage());
    this.history.set(emptyPage());
    this.searchTerm.set('');
    this.historySearchTerm.set('');
    this.selectedIsActive.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.filtersOpen.set(false);
    this.selectedCategory.set(null);
    this.selectedBrand.set(null);
    this.categoryLookup.set(emptyLookup());
    this.brandLookup.set(emptyLookup());
    this.historyProduct.set(null);
    this.fromDate.set('');
    this.toDate.set('');
    this.dateError.set('');
    this.appliedFromUtc = undefined;
    this.appliedToUtc = undefined;
    this.appliedDateRange.set('');
  }

  private cancelAllRequests(): void {
    ++this.searchVersion;
    this.cancelRequest(this.directoryRequest);
    this.cancelRequest(this.historyRequest);
    this.cancelRequest(this.categoryRequest);
    this.cancelRequest(this.brandRequest);
    this.cancelRequest(this.mutationRequest);
  }

  private cancelRequest(slot: PricingRequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private runRequest<T>(
    slot: PricingRequestSlot,
    scope: PricingRequestScope,
    operation: Observable<T>,
    onSuccess: (result: T) => void,
    onError: (error: HttpErrorResponse) => void,
    onFinished: () => void
  ): void {
    this.cancelRequest(slot);
    const version = slot.version;
    const subscription = new Subscription();
    slot.subscription = subscription;

    const isCurrent = () => version === slot.version && this.isCurrentScope(scope);

    subscription.add(operation
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (isCurrent()) {
            slot.subscription = null;
            onFinished();
          }
        })
      )
      .subscribe({
        next: result => { if (isCurrent()) onSuccess(result); },
        error: (error: HttpErrorResponse) => { if (isCurrent()) onError(error); }
      }));
  }

  // =========================================================
  // Utilities
  // =========================================================

  private getScope(): PricingRequestScope | null {
    const scope = this.requestScope();
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: PricingRequestScope): boolean {
    return this.requestScope() === scope &&
      this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.isAuthenticated() && this.workspaceContext.isInitialized() &&
      this.permissionStatus() === 'ready' && this.canView() &&
      this.permissionSignature() === scope.permissionSignature;
  }

  private isValidId(value: number | null): value is number {
    return value !== null && Number.isSafeInteger(value) && value > 0;
  }

  private notifyError(error: HttpErrorResponse, fallback: string): void {
    let message = fallback;
    if (error.status === 0) message = 'Unable to connect to the server. Check your connection.';
    else if (error.status === 401 || error.status === 403) message =
      'You do not have permission to perform this action. Check your company access.';
    else if (error.status === 400) message = 'The request was rejected. Review the price or filter values and try again.';
    else if (error.status === 404) message = 'The requested company or product SKU was not found.';
    else if (error.status === 409) message = 'The price or SKU has changed. Refresh the directory before saving again.';

    this.notificationService.error(message, { title: 'Product pricing' });
  }
}