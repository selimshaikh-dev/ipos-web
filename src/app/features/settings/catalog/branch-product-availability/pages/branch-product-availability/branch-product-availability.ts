import { A11yModule } from '@angular/cdk/a11y';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component, DestroyRef, WritableSignal, computed, effect, inject, signal, untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, Subscription, debounceTime, finalize } from 'rxjs';

import {
  BranchProductAvailability as AvailabilityRow,
  BranchProductAvailabilityListQuery,
  BranchProductAvailabilityPagedResult,
  UpdateBranchProductAvailabilityRequest
} from '../../models/branch-product-availability.model';
import { BranchProductAvailabilityService } from '../../service/branch-product-availability.service';
import { Branch } from '../../../../organization/branch-management/models/branch.model';
import { BranchService } from '../../../../organization/branch-management/services/branch.service';
import { ProductCategoryService } from '../../../product-categories/service/product-category.service';
import { ProductBrandService } from '../../../product-brands/service/product-brand.service';
import { UnitOfMeasureService } from '../../../units-of-measurement/services/unit-of-measurement.service';

import { AuthService } from '../../../../../../core/auth/services/auth.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';

type SortBy = NonNullable<BranchProductAvailabilityListQuery['sortBy']>;
type LookupType = 'category' | 'brand' | 'unit';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface RequestSlot {
  version: number;
  subscription: Subscription | null;
}

interface DirectoryState extends BranchProductAvailabilityPagedResult {
  loading: boolean;
  failed: boolean;
}

interface LookupOption {
  id: number;
  companyId: number;
  name: string;
  code: string;
  isActive: boolean;
}

interface LookupState {
  items: LookupOption[];
  search: string;
  pageNumber: number;
  totalPages: number;
  loading: boolean;
  failed: boolean;
  loaded: boolean;
}

interface UpdateConfirmation {
  branchId: number;
  branchName: string;
  isAvailable: boolean;
  items: AvailabilityRow[];
}

function requestSlot(): RequestSlot {
  return { version: 0, subscription: null };
}

function emptyDirectory(pageSize = 20): DirectoryState {
  return {
    items: [], pageNumber: 1, pageSize, totalCount: 0, totalPages: 0,
    branchId: 0, branchName: '', canUpdate: false, loading: false, failed: false
  };
}

function emptyLookup(): LookupState {
  return {
    items: [], search: '', pageNumber: 1, totalPages: 0,
    loading: false, failed: false, loaded: false
  };
}

@Component({
  selector: 'app-branch-product-availability',
  standalone: true,
  imports: [DecimalPipe, A11yModule],
  templateUrl: './branch-product-availability.html',
  styleUrl: './branch-product-availability.scss'
})
export class BranchProductAvailability {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly availabilityService = inject(BranchProductAvailabilityService);
  private readonly branchService = inject(BranchService);
  private readonly categoryService = inject(ProductCategoryService);
  private readonly brandService = inject(ProductBrandService);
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
  readonly companyDisplayName = this.workspaceContext.companyDisplayName;
  readonly permissionStatus = this.permissionService.companyStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.branchProductAvailability.view));

  readonly hasUpdatePermission = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.branchProductAvailability.update));

  readonly canViewBranches = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.branches.view));

  readonly canViewCategories = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productCategories.view));

  readonly canViewBrands = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBrands.view));

  readonly canViewUnits = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.unitsOfMeasurement.view));

  private readonly permissionSignature = computed(() => [
    this.canView(), this.hasUpdatePermission(), this.canViewBranches(),
    this.canViewCategories(), this.canViewBrands(), this.canViewUnits()
  ].join(':'));

  // =========================================================
  // Branch and Directory State
  // =========================================================

  readonly branches = signal<Branch[]>([]);
  readonly branchesLoading = signal(false);
  readonly branchesFailed = signal(false);
  readonly selectedBranchId = signal<number | null>(null);
  readonly selectedBranch = computed(() =>
    this.branches().find(branch => branch.id === this.selectedBranchId()) ?? null);

  readonly directory = signal<DirectoryState>(emptyDirectory());
  readonly pageSizeOptions = [10, 20, 50, 100] as const;
  readonly searchTerm = signal('');
  readonly selectedIsActive = signal<boolean | null>(true);
  readonly selectedIsBranchAvailable = signal<boolean | null>(null);
  readonly sortBy = signal<SortBy>('name');
  readonly sortDirection = signal<'asc' | 'desc'>('asc');
  readonly filtersOpen = signal(false);

  readonly selectedCategory = signal<LookupOption | null>(null);
  readonly selectedBrand = signal<LookupOption | null>(null);
  readonly selectedUnit = signal<LookupOption | null>(null);
  readonly categoryLookup = signal<LookupState>(emptyLookup());
  readonly brandLookup = signal<LookupState>(emptyLookup());
  readonly unitLookup = signal<LookupState>(emptyLookup());
  readonly lookupTypes: readonly LookupType[] = ['category', 'brand', 'unit'];

  readonly firstRow = computed(() => this.directory().totalCount === 0 ? 0 :
    (this.directory().pageNumber - 1) * this.directory().pageSize + 1);
  readonly lastRow = computed(() => Math.min(
    this.directory().totalCount,
    this.directory().pageNumber * this.directory().pageSize
  ));

  // =========================================================
  // Selection and Confirmation
  //
  // Selection is limited to the currently displayed page.
  // Changes of branch, filter, sort or page clear selection.
  // =========================================================

  readonly selectedIds = signal<ReadonlySet<number>>(new Set<number>());
  readonly selectedRows = computed(() =>
    this.directory().items.filter(row => this.selectedIds().has(row.productVariantId)));
  readonly selectedCount = computed(() => this.selectedRows().length);
  readonly allPageSelected = computed(() =>
    this.directory().items.length > 0 &&
    this.selectedCount() === this.directory().items.length);
  readonly somePageSelected = computed(() =>
    this.selectedCount() > 0 && !this.allPageSelected());
  readonly canEnableSelection = computed(() =>
    this.selectedCount() > 0 && this.selectedRows().every(row => row.isActive));

  readonly confirmation = signal<UpdateConfirmation | null>(null);
  readonly isSaving = signal(false);
  readonly canUpdate = computed(() =>
    this.canView() && this.hasUpdatePermission() && this.directory().canUpdate);
  readonly interactionLocked = computed(() => this.isSaving() || this.confirmation() !== null);

  // =========================================================
  // Request Lifecycle
  // =========================================================

  private readonly requestScope = signal<RequestScope | null>(null);
  private readonly branchRequest = requestSlot();
  private readonly directoryRequest = requestSlot();
  private readonly mutationRequest = requestSlot();
  private readonly lookupRequests: Record<LookupType, RequestSlot> = {
    category: requestSlot(), brand: requestSlot(), unit: requestSlot()
  };
  private readonly searchInput = new Subject<{ scope: RequestScope; version: number }>();
  private searchVersion = 0;

  constructor() {
    this.searchInput.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrentScope(scope) && version === this.searchVersion) this.loadDirectory(1);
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
        if (!initialized || !authenticated || !canView ||
            permissionStatus !== 'ready' || !this.isValidId(companyId)) return;

        this.requestScope.set({ companyId, sessionGeneration, permissionSignature });
        if (this.canViewBranches()) this.loadBranches();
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
  // Branch Selection
  // =========================================================

  loadBranches(): void {
    const scope = this.getScope();
    if (!scope || !this.canViewBranches() || this.interactionLocked()) return;
    const previous = this.selectedBranchId();
    ++this.searchVersion;
    this.cancelRequest(this.directoryRequest);
    this.branches.set([]);
    this.selectedBranchId.set(null);
    this.selectedIds.set(new Set<number>());
    this.directory.set(emptyDirectory(this.directory().pageSize));
    this.branchesLoading.set(true);
    this.branchesFailed.set(false);

    this.runRequest(this.branchRequest, scope, this.branchService.getBranches(scope.companyId),
      rows => {
        if (!Array.isArray(rows) || rows.some(row => row.companyId !== scope.companyId ||
            !this.isValidId(row.id))) {
          this.branchesFailed.set(true);
          return;
        }
        const active = rows.filter(row => row.isActive)
          .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
        this.branches.set(active);
        const restored = active.find(branch => branch.id === previous);
        // Select automatically only when there is exactly one active branch.
        const branch = restored ?? (active.length === 1 ? active[0] : null);
        this.selectedBranchId.set(branch?.id ?? null);
        if (branch) this.loadDirectory(1);
      },
      error => {
        this.branchesFailed.set(true);
        this.notifyError(error, 'Unable to load branches.');
      },
      () => this.branchesLoading.set(false));
  }

  changeBranch(value: string): void {
    if (!this.getScope() || this.interactionLocked() || this.branchesLoading()) return;
    const id = value ? Number(value) : null;
    if (id !== null && !this.branches().some(branch => branch.id === id)) return;
    if (id === this.selectedBranchId()) return;
    ++this.searchVersion;
    this.cancelRequest(this.directoryRequest);
    this.selectedBranchId.set(id);
    this.selectedIds.set(new Set<number>());
    this.directory.set(emptyDirectory(this.directory().pageSize));
    if (id !== null) this.loadDirectory(1);
  }

  // =========================================================
  // Directory, Search and Pagination
  // =========================================================

  onSearchInput(value: string): void {
    const scope = this.getScope();
    if (!scope || this.interactionLocked() || !this.selectedBranch()) return;
    this.searchTerm.set(value);
    this.cancelRequest(this.directoryRequest);
    this.selectedIds.set(new Set<number>());
    this.directory.set({ ...emptyDirectory(this.directory().pageSize), loading: true });
    this.searchInput.next({ scope, version: ++this.searchVersion });
  }

  search(): void {
    if (!this.interactionLocked()) this.loadDirectory(1);
  }

  refresh(): void {
    if (this.interactionLocked()) return;
    if (this.branchesFailed() || !this.selectedBranch()) this.loadBranches();
    else this.loadDirectory(this.directory().pageNumber);
  }

  filterByAvailability(value: string): void {
    if (this.interactionLocked()) return;
    this.selectedIsBranchAvailable.set(value === 'available' ? true : value === 'unavailable' ? false : null);
    this.loadDirectory(1);
  }

  filterByStatus(value: string): void {
    if (this.interactionLocked()) return;
    this.selectedIsActive.set(value === 'active' ? true : value === 'inactive' ? false : null);
    this.loadDirectory(1);
  }

  clearFilters(): void {
    if (this.interactionLocked()) return;
    this.searchTerm.set('');
    this.selectedIsActive.set(true);
    this.selectedIsBranchAvailable.set(null);
    this.selectedCategory.set(null);
    this.selectedBrand.set(null);
    this.selectedUnit.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.loadDirectory(1);
  }

  sortProducts(value: SortBy): void {
    if (this.interactionLocked()) return;
    if (this.sortBy() === value) this.sortDirection.set(this.sortDirection() === 'asc' ? 'desc' : 'asc');
    else {
      this.sortBy.set(value);
      this.sortDirection.set('asc');
    }
    this.loadDirectory(1);
  }

  sortIcon(value: SortBy): string {
    return this.sortBy() === value ? (this.sortDirection() === 'asc' ? 'arrow_upward' : 'arrow_downward') : 'unfold_more';
  }

  sortAria(value: SortBy): 'ascending' | 'descending' | null {
    return this.sortBy() === value ? (this.sortDirection() === 'asc' ? 'ascending' : 'descending') : null;
  }

  changePageSize(value: string): void {
    const size = Number(value);
    if (this.interactionLocked() || !this.pageSizeOptions.some(option => option === size)) return;
    this.directory.update(page => ({ ...page, pageSize: size }));
    this.loadDirectory(1);
  }

  goToPage(pageNumber: number): void {
    const page = this.directory();
    if (this.interactionLocked() || page.loading || pageNumber < 1 || pageNumber > page.totalPages) return;
    this.loadDirectory(pageNumber);
  }

  loadDirectory(pageNumber: number): void {
    const scope = this.getScope();
    const branch = this.selectedBranch();
    if (!scope || !branch || this.interactionLocked()) return;

    ++this.searchVersion;
    const pageSize = this.directory().pageSize;
    const query: BranchProductAvailabilityListQuery = {
      search: this.searchTerm().trim() || undefined,
      isBranchAvailable: this.selectedIsBranchAvailable() ?? undefined,
      isActive: this.selectedIsActive(),
      categoryId: this.selectedCategory()?.id,
      brandId: this.selectedBrand()?.id,
      unitOfMeasureId: this.selectedUnit()?.id,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber, pageSize
    };

    this.selectedIds.set(new Set<number>());
    this.directory.set({ ...emptyDirectory(pageSize), pageNumber, loading: true });
    this.runRequest(
      this.directoryRequest, scope,
      this.availabilityService.getBranchProductAvailabilities(scope.companyId, branch.id, query),
      result => {
        if (result.branchId !== branch.id || this.selectedBranchId() !== branch.id ||
            !Array.isArray(result.items) ||
            result.items.some(row => row.companyId !== scope.companyId ||
              row.branchId !== branch.id || !this.isValidId(row.productVariantId))) {
          this.directory.update(page => ({ ...page, failed: true }));
          this.notificationService.error('Unable to verify the product results.', { title: 'Branch product availability' });
          return;
        }
        if (result.totalPages > 0 && pageNumber > result.totalPages) {
          this.loadDirectory(result.totalPages);
          return;
        }
        this.directory.set({ ...result, loading: false, failed: false });
      },
      error => {
        this.directory.update(page => ({ ...page, failed: true }));
        this.notifyError(error, 'Unable to load branch products.');
      },
      () => this.directory.update(page => ({ ...page, loading: false }))
    );
  }

  // =========================================================
  // Existing Category, Brand and Unit Lookup Services
  // =========================================================

  canViewLookup(type: LookupType): boolean {
    return type === 'category' ? this.canViewCategories() :
      type === 'brand' ? this.canViewBrands() : this.canViewUnits();
  }

  lookupState(type: LookupType): WritableSignal<LookupState> {
    return type === 'category' ? this.categoryLookup :
      type === 'brand' ? this.brandLookup : this.unitLookup;
  }

  selectedLookup(type: LookupType): WritableSignal<LookupOption | null> {
    return type === 'category' ? this.selectedCategory :
      type === 'brand' ? this.selectedBrand : this.selectedUnit;
  }

  lookupLabel(type: LookupType): string {
    return type === 'category' ? 'Category' : type === 'brand' ? 'Brand' : 'Unit of measurement';
  }

  toggleFilters(): void {
    if (this.interactionLocked()) return;
    this.filtersOpen.update(open => !open);
    if (!this.filtersOpen()) return;
    for (const type of this.lookupTypes) {
      const state = this.lookupState(type)();
      if (this.canViewLookup(type) && !state.loaded && !state.loading) this.loadLookup(type, 1);
    }
  }

  onLookupSearch(type: LookupType, value: string): void {
    if (!this.getScope() || this.interactionLocked() || !this.canViewLookup(type)) return;
    this.cancelRequest(this.lookupRequests[type]);
    this.lookupState(type).set({ ...emptyLookup(), search: value });
  }

  loadLookup(type: LookupType, pageNumber: number): void {
    const scope = this.getScope();
    if (!scope || !this.canViewLookup(type) || this.interactionLocked() || pageNumber < 1) return;
    const state = this.lookupState(type);
    const query = {
      includeInactive: true, name: state().search.trim() || undefined,
      sortBy: 'name', sortDirection: 'asc' as const, pageNumber, pageSize: 50
    };

    const operation: Observable<{ items: LookupOption[]; pageNumber: number; totalPages: number }> =
      type === 'category' ? this.categoryService.getProductCategories(scope.companyId, query) :
      type === 'brand' ? this.brandService.getProductBrands(scope.companyId, query) :
      this.unitService.getUnitsOfMeasurement(scope.companyId, query);

    state.update(current => ({ ...current, loading: true, failed: false, items: [] }));
    this.runRequest(this.lookupRequests[type], scope, operation,
      result => {
        if (!Array.isArray(result.items) || result.items.some(item =>
            item.companyId !== scope.companyId || !this.isValidId(item.id))) {
          state.update(current => ({ ...current, failed: true }));
          return;
        }
        state.update(current => ({
          ...current, items: result.items, pageNumber: result.pageNumber,
          totalPages: result.totalPages, loaded: true, failed: false
        }));
      },
      error => {
        state.update(current => ({ ...current, failed: true }));
        this.notifyError(error, 'Unable to load filter options.');
      },
      () => state.update(current => ({ ...current, loading: false }))
    );
  }

  chooseLookup(type: LookupType, value: string): void {
    if (this.interactionLocked() || !this.canViewLookup(type)) return;
    const current = this.selectedLookup(type);
    const id = Number(value);
    const option = value ? this.lookupState(type)().items.find(item => item.id === id) :
      null;
    if (value && !option) return;
    current.set(option ?? null);
    this.loadDirectory(1);
  }

  clearLookup(type: LookupType): void {
    if (this.interactionLocked()) return;
    this.selectedLookup(type).set(null);
    this.loadDirectory(1);
  }

  // =========================================================
  // Product Selection and Update Confirmation
  // =========================================================

  toggleSelection(row: AvailabilityRow, checked: boolean): void {
    if (!this.canUpdate() || this.interactionLocked() || this.directory().loading ||
        !this.directory().items.includes(row)) return;
    this.selectedIds.update(previous => {
      const next = new Set(previous);
      if (checked) next.add(row.productVariantId);
      else next.delete(row.productVariantId);
      return next;
    });
  }

  togglePageSelection(checked: boolean): void {
    if (!this.canUpdate() || this.interactionLocked() || this.directory().loading) return;
    this.selectedIds.set(new Set(checked ?
      this.directory().items.map(row => row.productVariantId) : []));
  }

  clearSelection(): void {
    if (!this.interactionLocked()) this.selectedIds.set(new Set<number>());
  }

  openConfirmation(isAvailable: boolean, row?: AvailabilityRow): void {
    const scope = this.getScope();
    const branch = this.selectedBranch();
    if (!scope || !branch || !this.canUpdate() || this.interactionLocked() || this.directory().loading) return;
    const items = row ? [row] : this.selectedRows();
    if (items.length === 0 || items.length > 500 ||
        items.some(item => !this.directory().items.includes(item) ||
          item.companyId !== scope.companyId || item.branchId !== branch.id)) return;

    if (isAvailable && items.some(item => !item.isActive)) {
      this.notificationService.info('Remove inactive products from the selection before enabling.', { title: 'Product availability' });
      return;
    }

    this.confirmation.set({ branchId: branch.id, branchName: branch.name, isAvailable, items: [...items] });
  }

  closeConfirmation(): void {
    if (!this.isSaving()) this.confirmation.set(null);
  }

  confirmUpdate(): void {
    const scope = this.getScope();
    const confirmation = this.confirmation();
    if (!scope || !confirmation || this.isSaving() || !this.canUpdate() ||
        confirmation.branchId !== this.selectedBranchId()) return;

    const request: UpdateBranchProductAvailabilityRequest = {
      isAvailable: confirmation.isAvailable,
      items: confirmation.items.map(item => ({
        productVariantId: item.productVariantId, rowVersion: item.rowVersion
      }))
    };
    const currentPage = this.directory().pageNumber;
    this.isSaving.set(true);

    this.runRequest(
      this.mutationRequest, scope,
      this.availabilityService.updateBranchProductAvailability(scope.companyId, confirmation.branchId, request),
      result => {
        this.confirmation.set(null);
        this.isSaving.set(false);

        if (result.branchId !== confirmation.branchId ||
            result.isAvailable !== confirmation.isAvailable ||
            result.requestedCount !== request.items.length ||
            !Number.isSafeInteger(result.updatedCount) || result.updatedCount < 0 ||
            !Number.isSafeInteger(result.unchangedCount) || result.unchangedCount < 0 ||
            result.updatedCount + result.unchangedCount !== result.requestedCount) {
          this.notificationService.error('The update response could not be verified. Refresh the directory before trying again.', { title: 'Branch product availability' });
        } else {
          const action = result.isAvailable ? 'enabled' : 'disabled';
          this.notificationService.success(
            result.updatedCount === 0 ? 'The selected products already have the requested availability.' :
            `${result.updatedCount} product variant(s) ${action}. ${result.unchangedCount} unchanged.`,
            { title: 'Product availability updated' });
        }
        this.loadDirectory(currentPage);
      },
      error => {
        this.confirmation.set(null);
        this.isSaving.set(false);
        this.notifyError(error, 'Unable to update product availability.');
        // Never retry a failed mutation automatically; refresh first.
        this.loadDirectory(currentPage);
      },
      () => this.isSaving.set(false)
    );
  }

  // =========================================================
  // Request Scope and Utilities
  // =========================================================

  private resetWorkspace(): void {
    this.requestScope.set(null);
    this.cancelAllRequests();
    ++this.searchVersion;
    this.branches.set([]);
    this.branchesLoading.set(false);
    this.branchesFailed.set(false);
    this.selectedBranchId.set(null);
    this.directory.set(emptyDirectory());
    this.searchTerm.set('');
    this.selectedIsActive.set(true);
    this.selectedIsBranchAvailable.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.filtersOpen.set(false);
    for (const type of this.lookupTypes) {
      this.selectedLookup(type).set(null);
      this.lookupState(type).set(emptyLookup());
    }
    this.selectedIds.set(new Set<number>());
    this.confirmation.set(null);
    this.isSaving.set(false);
  }

  private cancelAllRequests(): void {
    this.cancelRequest(this.branchRequest);
    this.cancelRequest(this.directoryRequest);
    this.cancelRequest(this.mutationRequest);
    for (const type of this.lookupTypes) this.cancelRequest(this.lookupRequests[type]);
  }

  private cancelRequest(slot: RequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private runRequest<T>(
    slot: RequestSlot,
    scope: RequestScope,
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

    subscription.add(operation.pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (isCurrent()) {
          slot.subscription = null;
          onFinished();
        }
      })).subscribe({
        next: result => { if (isCurrent()) onSuccess(result); },
        error: (error: HttpErrorResponse) => { if (isCurrent()) onError(error); }
      }));
  }

  private getScope(): RequestScope | null {
    const scope = this.requestScope();
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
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
    else if (error.status === 401 || error.status === 403) message = 'You do not have permission to perform this action. Check your company access.';
    else if (error.status === 409) message = 'Product availability has changed. Review the refreshed list before trying again.';
    else if (error.status === 404) message = 'The selected branch or product is no longer available. Refresh the list.';
    else if (error.status === 400) {
      const serverMessage: unknown = error.error?.message;
      message = typeof serverMessage === 'string' && serverMessage.length <= 300 ?
        serverMessage : 'Review the selected products and filters, then try again.';
    }
    this.notificationService.error(message, { title: 'Branch product availability' });
  }
}