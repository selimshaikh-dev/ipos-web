import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';

import {
  PurchaseRequisitionBranch,
  PurchaseRequisition,
  PurchaseRequisitionAction,
  PurchaseRequisitionLineInput,
  PurchaseRequisitionListData,
  PurchaseRequisitionLookups,
  PurchaseRequisitionPack,
  PurchaseRequisitionPriority,
  PurchaseRequisitionProduct,
  PurchaseRequisitionQuery,
  PurchaseRequisitionStatus
} from '../../models/purchase-requisition.model';
import { PurchaseRequisitionService } from '../../service/purchase-requisition.service';
import { NotificationService } from '../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../core/authorization/effective-permission.service';
import { PermissionCode, PermissionCodes } from '../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../core/auth/services/auth.service';

interface PurchaseRequisitionRequestScope {
  companyId: number;
  branchId: number;
  generation: number;
  permissionSignature: string;
}

interface PurchaseRequisitionDraftLine {
  lineKey: string;
  productVariantId: number;
  productName: string;
  sku: string;
  baseUnitName: string;
  baseUnitId: number;
  supplierProductId: number | null;
  packs: PurchaseRequisitionPack[];
  unitReviewRequired: boolean;
  quantity: string;
  notes: string;
}

type PurchaseRequisitionView = 'list' | 'detail' | 'create' | 'edit';
type PurchaseRequisitionRequestChannel = 'branches' | 'list' | 'detail' | 'lookup' | 'write';

@Component({
  selector: 'app-purchase-requisitions',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe],
  templateUrl: './purchase-requisitions.html',
  styleUrl: './purchase-requisitions.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PurchaseRequisitions {
  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly requisitionService = inject(PurchaseRequisitionService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly codes = PermissionCodes.purchaseRequisitions;

  // =========================================================
  // Workspace and Permissions
  // =========================================================

  readonly companyScope = inject(ActivatedRoute).snapshot.data['workspaceScope'] === 'company';
  readonly companyId = this.workspaceContext.companyId;
  // Company directories do not depend on the globally selected branch.
  readonly branchId = computed(() => this.companyScope ? 0 : this.workspaceContext.branchId());
  readonly companyName = this.workspaceContext.companyName;
  readonly branches = signal<PurchaseRequisitionBranch[]>([]);
  readonly branchesLoading = signal(false);
  readonly branchesFailed = signal(false);
  readonly directoryBranchId = signal(0);
  readonly documentBranchId = signal(0);
  readonly choosingBranch = signal(false);
  readonly branchName = computed(() => this.companyScope
    ? (this.branches().find(x => x.id === this.documentBranchId())?.name ??
        this.detail()?.branchName ?? this.list()?.items.find(x => x.branchId === this.documentBranchId())?.branchName ??
        'Selected branch')
    : this.workspaceContext.branchName());
  readonly permissionStatus = this.companyScope ? this.permissionService.companyStatus : this.permissionService.branchStatus;

  private hasPermission(code: PermissionCode): boolean {
    return this.companyScope ? this.permissionService.hasCompanyPermission(code) :
      this.permissionService.hasBranchPermission(code);
  }
  readonly canView = computed(() => this.hasPermission(this.codes.view));
  readonly canCreate = computed(() => this.canView() &&
    this.hasPermission(this.codes.create));
  readonly canUpdate = computed(() => this.canView() &&
    this.hasPermission(this.codes.update));
  readonly canSubmit = computed(() => this.canView() &&
    this.hasPermission(this.codes.submit));
  readonly canApprove = computed(() => this.canView() &&
    this.hasPermission(this.codes.approve));
  readonly canReject = computed(() => this.canView() &&
    this.hasPermission(this.codes.reject));
  readonly canReopen = computed(() => this.canView() &&
    this.hasPermission(this.codes.reopen));
  readonly canCancel = computed(() => this.canView() &&
    this.hasPermission(this.codes.cancel));

  private readonly permissionSignature = computed(() =>
    [this.canView(), this.canCreate(), this.canUpdate(), this.canSubmit(),
      this.canApprove(), this.canReject(), this.canReopen(), this.canCancel()].join(':'));

  private readonly currentUserId = computed(() => {
    this.auth.sessionGenerationSignal();
    return this.auth.getCurrentUser()?.userId?.toLowerCase() ?? null;
  });
  readonly Status = PurchaseRequisitionStatus;
  readonly Priority = PurchaseRequisitionPriority;
  readonly Action = PurchaseRequisitionAction;
  readonly statuses = [
    { value: this.Status.Draft, label: 'Draft' },
    { value: this.Status.PendingApproval, label: 'Pending approval' },
    { value: this.Status.Approved, label: 'Approved' },
    { value: this.Status.Rejected, label: 'Rejected' },
    { value: this.Status.Cancelled, label: 'Cancelled' }
  ];
  readonly priorities = [
    { value: this.Priority.Normal, label: 'Normal' },
    { value: this.Priority.High, label: 'High' },
    { value: this.Priority.Urgent, label: 'Urgent' }
  ];

  // =========================================================
  // Page State and Forms
  // =========================================================

  readonly mode = signal<PurchaseRequisitionView>('list');
  readonly list = signal<PurchaseRequisitionListData | null>(null);
  readonly detail = signal<PurchaseRequisition | null>(null);
  readonly lookups = signal<PurchaseRequisitionLookups | null>(null);
  readonly listLoading = signal(false);
  readonly detailLoading = signal(false);
  readonly lookupLoading = signal(false);
  readonly saving = signal(false);
  readonly listFailed = signal(false);
  readonly detailFailed = signal(false);
  readonly lookupFailed = signal(false);
  readonly lines = signal<PurchaseRequisitionDraftLine[]>([]);
  readonly dirty = signal(false);
  readonly discardRequested = signal(false);
  readonly action = signal<PurchaseRequisitionAction | null>(null);
  readonly actionRemarks = this.formBuilder.nonNullable.control('');
  readonly productSearch = this.formBuilder.nonNullable.control('');
  readonly filters = this.formBuilder.nonNullable.group({
    search: '',
    status: '',
    priority: '',
    dateFrom: '',
    dateTo: ''
  });
  readonly draft = this.formBuilder.nonNullable.group({
    warehouseId: '',
    businessDate: '',
    requiredDate: '',
    priority: String(PurchaseRequisitionPriority.Normal),
    purpose: '',
    notes: ''
  });

  // =========================================================
  // Workflow Permissions
  // =========================================================

  readonly availableActions = computed(() => {
    const item = this.detail()?.document;
    const user = this.currentUserId();
    if (!item || !user || !this.canView()) return [];
    const own = user === item.requestedByUserId.toLowerCase();
    const actions: PurchaseRequisitionAction[] = [];
    if (own && item.status === this.Status.Draft && this.canSubmit())
      actions.push(this.Action.Submit);
    if (!own && item.status === this.Status.PendingApproval) {
      if (this.canApprove()) actions.push(this.Action.Approve);
      if (this.canReject()) actions.push(this.Action.Reject);
    }
    if (own && item.status === this.Status.Rejected && this.canReopen())
      actions.push(this.Action.Reopen);
    if (own && [this.Status.Draft, this.Status.PendingApproval, this.Status.Rejected].includes(item.status) &&
        this.canCancel()) actions.push(this.Action.Cancel);
    return actions;
  });
  readonly hasSelectedRequisition = computed(() => this.detail() !== null);

  readonly mayEdit = computed(() => {
    const item = this.detail()?.document;
    const user = this.currentUserId();
    return !!item && !!user && item.status === this.Status.Draft && this.canUpdate() &&
      user === item.requestedByUserId.toLowerCase();
  });
  readonly actionRequiresRemarks = computed(() => {
    const action = this.action();
    return action === this.Action.Reject || action === this.Action.Reopen || action === this.Action.Cancel;
  });

  // =========================================================
  // Request Lifecycle
  // =========================================================

  private scope: PurchaseRequisitionRequestScope | null = null;
  private requests = new Map<PurchaseRequisitionRequestChannel, Subscription>();
  private requestIds = new Map<PurchaseRequisitionRequestChannel, number>();
  private appliedQuery: PurchaseRequisitionQuery = this.defaultQuery();
  private lookupSearch = '';
  private creationKey = '';
  private openedId: number | null = null;
  private originalKeys = new Map<number, string>();

  constructor() {
    this.draft.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.dirty.set(true));

    effect(() => {
      const companyId = this.companyId();
      const branchId = this.branchId();
      const generation = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.hasSessionIdentity();
      const ready = this.permissionStatus() === 'ready';
      const allowed = this.canView();
      const permissionSignature = this.permissionSignature();
      untracked(() => {
        if (this.scope && this.saving())
          this.notificationService.info('Workspace access changed during a save. Verify the requisition when you return.');
        else if (this.scope && this.dirty())
          this.notificationService.warning('Workspace access changed. Unsaved requisition changes were discarded.');
        this.resetScope();
        if (initialized && authenticated && ready && allowed &&
            typeof companyId === 'number' && companyId > 0 &&
            typeof branchId === 'number' && (this.companyScope || branchId > 0)) {
          this.scope = { companyId, branchId, generation, permissionSignature };
          if (this.companyScope) this.loadBranches();
          this.loadList();
        }
      });
    });

    this.destroyRef.onDestroy(() => this.resetScope());
  }

  // =========================================================
  // Display Helpers
  // =========================================================

  statusLabel(status: PurchaseRequisitionStatus | null): string {
    return this.statuses.find(x => x.value === status)?.label ?? '—';
  }

  priorityLabel(priority: PurchaseRequisitionPriority): string {
    return this.priorities.find(x => x.value === priority)?.label ?? '—';
  }

  actionLabel(action: PurchaseRequisitionAction): string {
    switch (action) {
      case this.Action.Submit: return 'Submit for approval';
      case this.Action.Approve: return 'Approve';
      case this.Action.Reject: return 'Reject';
      case this.Action.Reopen: return 'Reopen draft';
      case this.Action.Cancel: return 'Cancel requisition';
    }
  }

  actionDescription(action: PurchaseRequisitionAction): string {
    switch (action) {
      case this.Action.Submit: return 'Send this requisition to an authorized independent reviewer. Its contents will be locked.';
      case this.Action.Approve: return 'Authorize the requested quantities for subsequent procurement. This does not create a purchase order or stock movement.';
      case this.Action.Reject: return 'Return the requisition to its requester with a documented reason.';
      case this.Action.Reopen: return 'Return the rejected requisition to draft so its requester can correct it.';
      case this.Action.Cancel: return 'Cancel this requisition permanently. Its workflow history will remain available.';
    }
  }

  // =========================================================
  // Directory and Pagination
  // =========================================================

  applyFilters(): void {
    const values = this.filters.getRawValue();
    if (values.search.trim().length > 100 ||
        (values.dateFrom && values.dateTo && values.dateFrom > values.dateTo)) {
      this.notificationService.warning('Check the search and date range.');
      return;
    }
    this.appliedQuery = {
      ...values, search: values.search.trim(),
      status: values.status ? Number(values.status) as PurchaseRequisitionStatus : null,
      priority: values.priority ? Number(values.priority) as PurchaseRequisitionPriority : null,
      pageNumber: 1, pageSize: this.appliedQuery.pageSize
    };
    this.loadList();
  }

  clearFilters(): void {
    this.directoryBranchId.set(0);
    this.choosingBranch.set(false);
    this.filters.reset({ search: '', status: '', priority: '', dateFrom: '', dateTo: '' });
    this.appliedQuery = this.defaultQuery(this.appliedQuery.pageSize);
    this.loadList();
  }

  changePage(page: number): void {
    const data = this.list();
    if (!data || this.listLoading() || page < 1 || page > data.totalPages) return;
    this.appliedQuery = { ...this.appliedQuery, pageNumber: page };
    this.loadList();
  }

  changePageSize(value: string): void {
    if (![20, 50, 100].includes(Number(value))) return;
    this.appliedQuery = { ...this.appliedQuery, pageNumber: 1, pageSize: Number(value) };
    this.loadList();
  }

  loadBranches(): void {
    const scope = this.getScope();
    if (!scope || !this.companyScope) return;
    this.branchesFailed.set(false);
    this.run('branches', this.requisitionService.getBranches(scope.companyId), this.branchesLoading,
      data => {
        if (!Array.isArray(data) || data.some(x => !Number.isSafeInteger(x.id) || x.id <= 0)) {
          this.branches.set([]);
          this.branchesFailed.set(true);
          this.notificationService.error('The branch directory response could not be verified.');
          return;
        }
        this.branches.set(data);
        if (this.directoryBranchId() && !data.some(x => x.id === this.directoryBranchId())) {
          this.directoryBranchId.set(0);
          this.appliedQuery = { ...this.appliedQuery, pageNumber: 1 };
          this.loadList();
        }
      }, () => { this.branchesFailed.set(true); this.branches.set([]); });
  }

  changeDirectoryBranch(value: string): void {
    if (!this.companyScope || this.mode() !== 'list' || this.saving()) return;
    const id = Number(value);
    if (id !== 0 && !this.branches().some(x => x.id === id)) return;
    this.directoryBranchId.set(id);
    this.cancel('detail');
    this.detail.set(null);
    this.openedId = null;
    this.choosingBranch.set(false);
    this.appliedQuery = { ...this.appliedQuery, pageNumber: 1 };
    this.loadList();
  }

  loadList(): void {
    const scope = this.getScope();
    if (!scope) return;
    const branchId = this.companyScope ? this.directoryBranchId() : scope.branchId;
    this.listFailed.set(false);
    this.run('list', this.requisitionService.getRequisitions(scope.companyId, branchId, this.appliedQuery, this.companyScope),
      this.listLoading, data => {
        if (data.items.some(x => x.companyId !== scope.companyId || !Number.isSafeInteger(x.branchId) || x.branchId <= 0 ||
            (branchId > 0 && x.branchId !== branchId))) {
          this.list.set(null);
          this.listFailed.set(true);
          this.notificationService.error('The requisition list response could not be verified.');
          return;
        }
        if (data.totalCount > 0 && data.pageNumber > data.totalPages) {
          this.appliedQuery = { ...this.appliedQuery, pageNumber: data.totalPages };
          this.loadList();
          return;
        }
        this.list.set(data);
      }, () => this.listFailed.set(true));
  }

  // =========================================================
  // Requisition Details
  // =========================================================

  openDetail(id: number, branchId?: number): void {
    if (this.saving() || this.dirty() || this.action() !== null || !Number.isSafeInteger(id) || id <= 0) return;
    if (!this.selectDocumentBranch(id, branchId)) return;
    const scope = this.getOperationScope();
    if (!scope) return;
    this.cancel('lookup');
    this.discardRequested.set(false);
    this.openedId = id;
    this.mode.set('detail');
    this.detail.set(null);
    this.action.set(null);
    this.detailFailed.set(false);
    this.run('detail', this.requisitionService.getById(scope.companyId, scope.branchId, id, this.companyScope), this.detailLoading, data => {
      if (!this.matches(data, scope, id)) {
        this.detailFailed.set(true);
        this.notificationService.error('The requisition response could not be verified.');
        return;
      }
      this.detail.set(data);
    }, () => this.detailFailed.set(true));
  }

  reloadDetail(): void {
    if (this.openedId !== null) this.openDetail(this.openedId);
  }

  // =========================================================
  // Draft Editor
  // =========================================================

  startCreate(branch?: string): void {
    if (!this.getScope() || !this.canCreate() || this.saving() || this.mode() !== 'list') return;
    if (this.companyScope) {
      const id = branch === undefined ? this.directoryBranchId() : Number(branch);
      if (id <= 0 || !this.branches().some(x => x.id === id)) {
        this.choosingBranch.set(true);
        if (branch !== undefined) this.notificationService.warning('Select an active branch to continue.');
        if (!this.branches().length && !this.branchesLoading()) this.loadBranches();
        return;
      }
      this.documentBranchId.set(id);
      this.choosingBranch.set(false);
    }
    this.cancel('detail');
    this.mode.set('create');
    this.detail.set(null);
    this.openedId = null;
    this.lines.set([]);
    this.originalKeys.clear();
    this.lookups.set(null);
    this.creationKey = this.newKey();
    this.draft.reset({ warehouseId: '', businessDate: '', requiredDate: '',
      priority: String(this.Priority.Normal), purpose: '', notes: '' }, { emitEvent: false });
    this.dirty.set(false);
    this.discardRequested.set(false);
    this.resetLookupSearch();
  }

  startEdit(): void {
    const data = this.detail();
    if (!data || !this.mayEdit() || this.saving()) return;
    this.mode.set('edit');
    this.lookups.set(null);
    this.originalKeys = new Map(data.lines.map(line => [line.productVariantId, line.lineKey]));
    this.draft.reset({
      warehouseId: String(data.document.warehouseId), businessDate: data.document.businessDate,
      requiredDate: data.document.requiredDate, priority: String(data.document.priority),
      purpose: data.document.purpose, notes: data.notes ?? ''
    }, { emitEvent: false });
    this.lines.set(data.lines.map(line => ({
      lineKey: line.lineKey, productVariantId: line.productVariantId, productName: line.productName,
      sku: line.sku, baseUnitName: line.baseUnitName, baseUnitId: line.baseUnitOfMeasureId,
      supplierProductId: line.supplierProductId,
      packs: line.supplierProductId === null ? [] : [{
        supplierProductId: line.supplierProductId, supplierName: 'Saved purchase pack',
        unitOfMeasureId: line.requestedUnitOfMeasureId, unitOfMeasureName: line.requestedUnitName,
        conversionFactor: line.conversionFactor
      }],
      unitReviewRequired: false, quantity: String(line.requestedQuantity), notes: line.notes ?? ''
    })));
    this.dirty.set(false);
    this.discardRequested.set(false);
    this.resetLookupSearch();
  }

  canDeactivate(): boolean {
    // Never block sign-out or a revoked/changed workspace from leaving this route.
    if (!this.getScope()) return true;
    if (this.saving()) {
      this.notificationService.warning('Wait for the requisition save to finish.');
      return false;
    }
    if (this.dirty()) {
      this.discardRequested.set(true);
      this.notificationService.warning('Save or discard the requisition changes before leaving.');
      return false;
    }
    return true;
  }

  back(): void {
    if (this.saving()) return;
    if ((this.mode() === 'create' || this.mode() === 'edit') && this.dirty()) {
      this.discardRequested.set(true);
      return;
    }
    this.leaveEditor();
  }

  discard(): void {
    this.dirty.set(false);
    this.discardRequested.set(false);
    this.leaveEditor();
  }

  keepEditing(): void {
    this.discardRequested.set(false);
  }

  showDetails(): void {
    if (this.mode() !== 'list' || this.openedId === null || this.saving()) return;
    this.openDetail(this.openedId);
  }

  showDirectory(): void {
    if (this.mode() === 'list' || this.saving()) return;
    if ((this.mode() === 'edit' || this.mode() === 'create') && this.dirty()) {
      this.discardRequested.set(true);
      this.notificationService.warning('Save or discard the draft before returning to the directory.');
      return;
    }
    this.cancel('lookup');
    this.cancel('detail');
    this.action.set(null);
    this.discardRequested.set(false);
    this.mode.set('list');
    this.loadList();
  }

  private leaveEditor(): void {
    const previous = this.mode();
    this.cancel('lookup');
    this.cancel('detail');
    this.action.set(null);
    this.discardRequested.set(false);
    if (previous === 'edit' && this.detail()) this.mode.set('detail');
    else {
      this.mode.set('list');
      this.loadList();
    }
  }

  private resetLookupSearch(): void {
    this.productSearch.reset('');
    this.lookupSearch = '';
    this.loadLookups(1);
  }

  // =========================================================
  // Product Lookup and Line Management
  // =========================================================

  searchProducts(): void {
    const search = this.productSearch.value.trim();
    if (search.length > 100) {
      this.notificationService.warning('Product search cannot exceed 100 characters.');
      return;
    }
    this.lookupSearch = search;
    this.loadLookups(1);
  }

  loadLookups(page = 1): void {
    const scope = this.getOperationScope();
    if (!scope || !['create', 'edit'].includes(this.mode())) return;
    this.lookupFailed.set(false);
    this.run('lookup', this.requisitionService.getLookups(scope.companyId, scope.branchId, this.lookupSearch, page, this.companyScope),
      this.lookupLoading, data => {
        this.lookups.set(data);
        if (this.mode() === 'create' && !this.draft.controls.businessDate.value) {
          const warehouse = data.warehouses.find(x => x.isDefault) ??
            (data.warehouses.length === 1 ? data.warehouses[0] : undefined);
          this.draft.patchValue({
            businessDate: data.businessDate, requiredDate: data.businessDate,
            warehouseId: warehouse ? String(warehouse.id) : ''
          }, { emitEvent: false });
        }
      }, () => this.lookupFailed.set(true));
  }

  hasProduct(productId: number): boolean {
    return this.lines().some(line => line.productVariantId === productId);
  }

  selectProduct(product: PurchaseRequisitionProduct): void {
    if (this.saving() || this.lookupLoading()) return;
    const existing = this.lines().find(x => x.productVariantId === product.productVariantId);
    if (existing) {
      // Never silently change a saved conversion. Require the requester to confirm a current unit.
      const selected = existing.packs.find(p => p.supplierProductId === existing.supplierProductId);
      const refreshed = product.packs.find(p => p.supplierProductId === existing.supplierProductId);
      const review = existing.unitReviewRequired || existing.baseUnitId !== product.baseUnitOfMeasureId ||
        (existing.supplierProductId !== null &&
        (!refreshed || !selected || refreshed.conversionFactor !== selected.conversionFactor ||
          refreshed.unitOfMeasureId !== selected.unitOfMeasureId));
      if (review) {
        this.dirty.set(true);
        this.notificationService.warning('The purchase unit changed or is unavailable. Select a current unit and confirm quantity.');
      }
      this.lines.update(rows => rows.map(x => x.lineKey === existing.lineKey ?
        { ...x, packs: product.packs, baseUnitId: product.baseUnitOfMeasureId,
          baseUnitName: product.baseUnitName, unitReviewRequired: review } : x));
      return;
    }
    if (this.lines().length >= 500) {
      this.notificationService.warning('A requisition supports up to 500 product lines.');
      return;
    }
    this.lines.update(rows => [...rows, {
      lineKey: this.originalKeys.get(product.productVariantId) ?? this.newKey(),
      productVariantId: product.productVariantId, productName: product.productName,
      sku: product.sku, baseUnitName: product.baseUnitName, baseUnitId: product.baseUnitOfMeasureId, supplierProductId: null,
      packs: product.packs, unitReviewRequired: false, quantity: '1', notes: ''
    }]);
    this.dirty.set(true);
  }

  setPack(key: string, value: string): void {
    this.lines.update(rows => rows.map(x => x.lineKey === key ?
      { ...x, supplierProductId: value ? Number(value) : null, unitReviewRequired: false } : x));
    this.dirty.set(true);
  }

  setQuantity(key: string, value: string): void {
    this.lines.update(rows => rows.map(x => x.lineKey === key ? { ...x, quantity: value } : x));
    this.dirty.set(true);
  }

  setLineNotes(key: string, notes: string): void {
    this.lines.update(rows => rows.map(x => x.lineKey === key ? { ...x, notes } : x));
    this.dirty.set(true);
  }

  removeLine(key: string): void {
    this.lines.update(rows => rows.filter(x => x.lineKey !== key));
    this.dirty.set(true);
  }

  selectedPack(line: PurchaseRequisitionDraftLine): PurchaseRequisitionPack | undefined {
    return line.packs.find(x => x.supplierProductId === line.supplierProductId);
  }

  baseQuantity(line: PurchaseRequisitionDraftLine): number | null {
    if (line.unitReviewRequired || (line.supplierProductId !== null && !this.selectedPack(line))) return null;
    const quantity = this.scaled(line.quantity);
    const factor = this.scaled(String(this.selectedPack(line)?.conversionFactor ?? 1));
    if (quantity === null || factor === null) return null;
    const product = quantity * factor;
    if (product % 10000n !== 0n || product / 10000n > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(product / 10000n) / 10000;
  }

  private scaled(value: string): bigint | null {
    const normalized = value.trim();
    if (!/^\d{1,14}(\.\d{1,4})?$/.test(normalized)) return null;
    const [whole, fraction = ''] = normalized.split('.');
    const result = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
    return result > 0n && result <= BigInt(Number.MAX_SAFE_INTEGER) ? result : null;
  }

  // =========================================================
  // Save Draft
  // =========================================================

  saveDraft(): void {
    const scope = this.getOperationScope();
    const mode = this.mode();
    const data = this.detail();
    const lookup = this.lookups();
    if (!scope || this.saving() || this.discardRequested() || !lookup || this.lookupLoading() ||
        (mode !== 'create' && mode !== 'edit') ||
        (mode === 'create' ? !this.canCreate() : !this.mayEdit())) return;

    const value = this.draft.getRawValue();
    const warehouseId = Number(value.warehouseId);
    const priority = Number(value.priority) as PurchaseRequisitionPriority;
    if (!lookup.warehouses.some(x => x.id === warehouseId) ||
        !value.businessDate || value.businessDate > lookup.businessDate ||
        !value.requiredDate || value.requiredDate < value.businessDate ||
        !this.priorities.some(x => x.value === priority) ||
        !value.purpose.trim() || value.purpose.trim().length > 500 ||
        value.notes.trim().length > 1000) {
      this.notificationService.warning('Select a valid warehouse, dates and priority, and enter the requisition purpose.');
      return;
    }

    const inputs: PurchaseRequisitionLineInput[] = [];
    for (const line of this.lines()) {
      if (this.baseQuantity(line) === null || line.notes.trim().length > 500 ||
          (line.supplierProductId !== null && !this.selectedPack(line))) {
        this.notificationService.warning(`Check the quantity, purchase unit and notes for ${line.sku}.`);
        return;
      }
      inputs.push({
        lineKey: line.lineKey, productVariantId: line.productVariantId,
        supplierProductId: line.supplierProductId, requestedQuantity: Number(line.quantity),
        notes: line.notes.trim() || null,
        expectedConversionFactor: this.selectedPack(line)?.conversionFactor ?? 1,
        expectedBaseUnitOfMeasureId: line.baseUnitId,
        expectedRequestedUnitOfMeasureId: this.selectedPack(line)?.unitOfMeasureId ?? line.baseUnitId
      });
    }
    const common = { warehouseId, requiredDate: value.requiredDate, priority,
      purpose: value.purpose.trim(), notes: value.notes.trim() || null, lines: inputs };
    if (mode === 'edit' && !data) return;
    const request = mode === 'create'
      ? this.requisitionService.create(scope.companyId, scope.branchId, { ...common,
          creationKey: this.creationKey, businessDate: value.businessDate }, this.companyScope)
      : this.requisitionService.update(scope.companyId, scope.branchId, data!.document.id, { ...common, rowVersion: data!.rowVersion }, this.companyScope);

    this.run('write', request, this.saving, result => {
      if (!this.matches(result, scope, mode === 'edit' ? data!.document.id : undefined)) {
        this.notificationService.error('The save result could not be verified. Refresh the requisition list.');
        return;
      }
      this.cancel('lookup');
      this.dirty.set(false);
      this.discardRequested.set(false);
      this.detail.set(result);
      this.openedId = result.document.id;
      this.mode.set('detail');
      this.notificationService.success(mode === 'create' ? 'Purchase requisition created.' : 'Purchase requisition updated.');
    });
  }

  // =========================================================
  // Approval Workflow
  // =========================================================

  beginAction(action: PurchaseRequisitionAction): void {
    if (this.saving() || !this.availableActions().includes(action)) return;
    this.actionRemarks.reset('');
    this.action.set(action);
  }

  closeAction(): void { if (!this.saving()) this.action.set(null); }

  confirmAction(): void {
    const scope = this.getOperationScope();
    const current = this.detail();
    const action = this.action();
    if (!scope || !current || action === null || this.saving() || !this.availableActions().includes(action)) return;
    const remarks = this.actionRemarks.value.trim();
    if ((this.actionRequiresRemarks() && !remarks) || remarks.length > 1000) {
      this.notificationService.warning('Enter valid remarks, up to 1,000 characters.');
      return;
    }
    if (action === this.Action.Submit && !current.lines.length) {
      this.notificationService.warning('Add at least one product before submitting.');
      return;
    }
    this.run('write', this.requisitionService.changeStatus(scope.companyId, scope.branchId, current.document.id, {
      rowVersion: current.rowVersion, action, remarks: action === this.Action.Submit ? null : remarks || null
    }, this.companyScope), this.saving, result => {
      if (!this.matches(result, scope, current.document.id)) {
        this.notificationService.error('The decision could not be verified. Reload the requisition.');
        return;
      }
      this.detail.set(result);
      this.action.set(null);
      this.notificationService.success(`Requisition status: ${this.statusLabel(result.document.status)}.`);
    });
  }

  // =========================================================
  // Private Utilities
  // =========================================================

  private newKey(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  private defaultQuery(pageSize = 20): PurchaseRequisitionQuery {
    return { search: '', status: null, priority: null, dateFrom: '', dateTo: '', pageNumber: 1, pageSize };
  }

  private selectDocumentBranch(id: number, branchId?: number): boolean {
    const scope = this.getScope();
    if (!scope) return false;
    if (!this.companyScope) return branchId === undefined || branchId === scope.branchId;
    if (branchId === undefined) return this.openedId === id && this.documentBranchId() > 0;
    const item = this.list()?.items.find(x => x.id === id && x.branchId === branchId && x.companyId === scope.companyId);
    if (!item || !Number.isSafeInteger(branchId) || branchId <= 0) return false;
    this.documentBranchId.set(branchId);
    this.choosingBranch.set(false);
    return true;
  }

  private getOperationScope(): PurchaseRequisitionRequestScope | null {
    const scope = this.getScope();
    if (!scope) return null;
    const branchId = this.companyScope ? this.documentBranchId() : scope.branchId;
    return Number.isSafeInteger(branchId) && branchId > 0 ? { ...scope, branchId } : null;
  }

  private getScope(): PurchaseRequisitionRequestScope | null {
    const scope = this.scope;
    return scope && scope.companyId === this.companyId() && scope.branchId === this.branchId() &&
      scope.generation === this.auth.sessionGenerationSignal() &&
      scope.permissionSignature === this.permissionSignature() && this.auth.hasSessionIdentity() &&
      this.permissionStatus() === 'ready' && this.canView() ? scope : null;
  }

  private matches(result: PurchaseRequisition, scope: PurchaseRequisitionRequestScope, id?: number): boolean {
    return !!result?.rowVersion && result.document.companyId === scope.companyId &&
      result.document.branchId === scope.branchId && (id === undefined || result.document.id === id);
  }

  private cancel(channel: PurchaseRequisitionRequestChannel): void {
    this.requestIds.set(channel, (this.requestIds.get(channel) ?? 0) + 1);
    this.requests.get(channel)?.unsubscribe();
    this.requests.delete(channel);
    if (channel === 'branches') this.branchesLoading.set(false);
    if (channel === 'list') this.listLoading.set(false);
    if (channel === 'detail') this.detailLoading.set(false);
    if (channel === 'lookup') this.lookupLoading.set(false);
    if (channel === 'write') this.saving.set(false);
  }

  private run<T>(channel: PurchaseRequisitionRequestChannel, observable: Observable<T>, loading: { set(value: boolean): void },
      onSuccess: (data: T) => void, onError?: () => void): void {
    const scope = this.getScope();
    if (!scope) return;
    this.cancel(channel);
    const id = this.requestIds.get(channel)!;
    loading.set(true);
    const active = () => this.getScope() === scope && this.requestIds.get(channel) === id;
    const subscription = observable.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (active()) loading.set(false); })
    ).subscribe({
      next: data => { if (active()) onSuccess(data); },
      error: (error: HttpErrorResponse) => {
        if (!active()) return;
        onError?.();
        const message = typeof error.error?.message === 'string' ? error.error.message :
          error.status === 409 ? 'The requisition or purchase setup has changed. Review the latest information before retrying.' :
          error.status === 403 ? 'You do not have permission to perform this action.' :
          error.status === 0 ? 'Unable to connect to the server.' : 'The request could not be completed. Try again.';
        this.notificationService.error(message);
        if (channel === 'write' && (error.status === 0 || error.status >= 500))
          this.notificationService.info('The result could not be confirmed. Keep this draft open and verify before retrying.');
      }
    });
    if (this.requestIds.get(channel) === id) this.requests.set(channel, subscription);
    else subscription.unsubscribe();
  }

  private resetScope(): void {
    this.scope = null;
    this.branches.set([]);
    this.branchesFailed.set(false);
    this.directoryBranchId.set(0);
    this.documentBranchId.set(0);
    this.choosingBranch.set(false);
    for (const channel of ['branches', 'list', 'detail', 'lookup', 'write'] as const) this.cancel(channel);
    this.mode.set('list');
    this.list.set(null);
    this.detail.set(null);
    this.lookups.set(null);
    this.lines.set([]);
    this.action.set(null);
    this.dirty.set(false);
    this.discardRequested.set(false);
    this.openedId = null;
    this.creationKey = '';
    this.originalKeys.clear();
    this.listFailed.set(false);
    this.detailFailed.set(false);
    this.lookupFailed.set(false);
    this.filters.reset({ search: '', status: '', priority: '', dateFrom: '', dateTo: '' }, { emitEvent: false });
    this.appliedQuery = this.defaultQuery();
  }
}