import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked
} from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { A11yModule } from '@angular/cdk/a11y';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';

import {
  RequestForQuotationBranch,
  RequestForQuotation, RequestForQuotationAction, RequestForQuotationListData,
  RequestForQuotationLookupKind, RequestForQuotationLookups, RequestForQuotationQuery,
  RequestForQuotationSourceDetail, RequestForQuotationStatus, RequestForQuotationSupplier
} from '../../models/request-for-quotation.model';
import { RequestForQuotationService } from '../../service/request-for-quotation.service';
import { NotificationService } from '../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../core/authorization/effective-permission.service';
import { PermissionCode, PermissionCodes } from '../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../core/auth/services/auth.service';

interface RequestForQuotationScope {
  companyId: number;
  branchId: number;
  generation: number;
  permissionSignature: string;
}

type ViewMode = 'list' | 'detail' | 'create' | 'edit';
type DetailTab = 'products' | 'suppliers' | 'history';
type EditorTab = 'requisition' | 'suppliers';
type RequestChannel = 'branches' | 'list' | 'detail' | 'requisitions' | 'suppliers' | 'preview' | 'write';

@Component({
  selector: 'app-requests-for-quotation',
  standalone: true,
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, ReactiveFormsModule, A11yModule],
  templateUrl: './requests-for-quotation.html',
  styleUrl: './requests-for-quotation.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RequestsForQuotation {
  private readonly formBuilder = inject(FormBuilder);
  private readonly rfqService = inject(RequestForQuotationService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly codes = PermissionCodes.requestsForQuotation;

  // Workspace and permission context
  readonly companyScope = inject(ActivatedRoute).snapshot.data['workspaceScope'] === 'company';
  readonly companyId = this.workspaceContext.companyId;
  // Company directories do not depend on the globally selected branch.
  readonly branchId = computed(() => this.companyScope ? 0 : this.workspaceContext.branchId());
  readonly companyName = this.workspaceContext.companyName;
  readonly branches = signal<RequestForQuotationBranch[]>([]);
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
  readonly canCreate = computed(() => this.canView() && this.hasPermission(this.codes.create));
  readonly canUpdate = computed(() => this.canView() && this.hasPermission(this.codes.update));
  readonly canIssue = computed(() => this.canView() && this.hasPermission(this.codes.issue));
  readonly canExtend = computed(() => this.canView() && this.hasPermission(this.codes.extendDeadline));
  readonly canClose = computed(() => this.canView() && this.hasPermission(this.codes.close));
  readonly canCancel = computed(() => this.canView() && this.hasPermission(this.codes.cancel));

  private readonly permissionSignature = computed(() =>
    [this.canView(), this.canCreate(), this.canUpdate(), this.canIssue(), this.canExtend(),
      this.canClose(), this.canCancel()].join(':'));

  private readonly currentUserId = computed(() => {
    this.auth.sessionGenerationSignal();
    return this.auth.getCurrentUser()?.userId?.toLowerCase() ?? null;
  });

  readonly Status = RequestForQuotationStatus;
  readonly Action = RequestForQuotationAction;
  readonly statuses = [
    { value: this.Status.Draft, label: 'Draft' },
    { value: this.Status.Issued, label: 'Issued' },
    { value: this.Status.Closed, label: 'Closed' },
    { value: this.Status.Cancelled, label: 'Cancelled' }
  ];

  // Directory, detail and editor state
  readonly mode = signal<ViewMode>('list');
  readonly detailTab = signal<DetailTab>('products');
  readonly editorTab = signal<EditorTab>('requisition');
  readonly list = signal<RequestForQuotationListData | null>(null);
  readonly detail = signal<RequestForQuotation | null>(null);
  readonly requisitionLookups = signal<RequestForQuotationLookups | null>(null);
  readonly supplierLookups = signal<RequestForQuotationLookups | null>(null);
  readonly source = signal<RequestForQuotationSourceDetail | null>(null);
  readonly selectedSuppliers = signal<RequestForQuotationSupplier[]>([]);
  readonly businessDate = signal('');
  readonly listLoading = signal(false);
  readonly detailLoading = signal(false);
  readonly requisitionLoading = signal(false);
  readonly supplierLoading = signal(false);
  readonly previewLoading = signal(false);
  readonly saving = signal(false);
  readonly listFailed = signal(false);
  readonly detailFailed = signal(false);
  readonly requisitionFailed = signal(false);
  readonly supplierFailed = signal(false);
  readonly dirty = signal(false);
  readonly discardRequested = signal(false);
  readonly action = signal<RequestForQuotationAction | null>(null);
  readonly productSearch = signal('');
  readonly requisitionSearch = this.formBuilder.nonNullable.control('');
  readonly supplierSearch = this.formBuilder.nonNullable.control('');
  readonly actionRemarks = this.formBuilder.nonNullable.control('');
  readonly extensionDeadline = this.formBuilder.nonNullable.control('');
  readonly filters = this.formBuilder.nonNullable.group({ search: '', status: '', dateFrom: '', dateTo: '' });
  readonly draft = this.formBuilder.nonNullable.group({ quotationDeadline: '', notes: '' });

  readonly isEditor = computed(() => this.mode() === 'create' || this.mode() === 'edit');
  readonly ownDraft = computed(() => {
    const item = this.detail()?.document;
    const user = this.currentUserId();
    return !!item && !!user && item.status === this.Status.Draft && user === item.preparedByUserId.toLowerCase();
  });
  readonly mayEdit = computed(() => this.ownDraft() && this.canUpdate());
  readonly selectedSupplierIds = computed(() => new Set(this.selectedSuppliers().map(x => x.supplierId)));
  readonly ineligibleCount = computed(() => this.selectedSuppliers().filter(x => !x.isEligible).length);
  readonly filteredLines = computed(() => {
    const lines = this.isEditor() ? this.source()?.lines ?? [] : this.detail()?.lines ?? [];
    const search = this.productSearch().trim().toLowerCase();
    return search ? lines.filter(x => x.productName.toLowerCase().includes(search) || x.sku.toLowerCase().includes(search)) : lines;
  });
  readonly availableActions = computed(() => {
    const item = this.detail()?.document;
    if (!item || !this.currentUserId() || !this.canView()) return [];
    const actions: RequestForQuotationAction[] = [];
    if (item.status === this.Status.Draft) {
      if (this.canIssue()) actions.push(this.Action.Issue);
      if (this.ownDraft() && this.canCancel()) actions.push(this.Action.Cancel);
    }
    if (item.status === this.Status.Issued) {
      if (this.canExtend()) actions.push(this.Action.ExtendDeadline);
      if (this.canClose()) actions.push(this.Action.Close);
    }
    return actions;
  });
  readonly actionRequiresRemarks = computed(() => this.action() !== null &&
    (this.action() !== this.Action.Issue || this.detail()?.suppliers.length === 1));

  private scope: RequestForQuotationScope | null = null;
  private requests = new Map<RequestChannel, Subscription>();
  private requestIds = new Map<RequestChannel, number>();
  private appliedQuery: RequestForQuotationQuery = this.defaultQuery();
  private appliedRequisitionSearch = '';
  private appliedSupplierSearch = '';
  private creationKey = '';
  private openedId: number | null = null;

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
          this.notificationService.info('Workspace access changed during a save. Verify the RFQ when you return.');
        else if (this.scope && this.dirty())
          this.notificationService.warning('Workspace access changed. Unsaved RFQ changes were discarded.');
        this.resetScope();
        if (initialized && authenticated && ready && allowed &&
            typeof companyId === 'number' && companyId > 0 && typeof branchId === 'number' && (this.companyScope || branchId > 0)) {
          this.scope = { companyId, branchId, generation, permissionSignature };
          if (this.companyScope) this.loadBranches();
          this.loadList();
        }
      });
    });
    this.destroyRef.onDestroy(() => this.resetScope());
  }

  statusLabel(status: RequestForQuotationStatus | null): string {
    return this.statuses.find(x => x.value === status)?.label ?? '—';
  }

  actionLabel(action: RequestForQuotationAction): string {
    switch (action) {
      case this.Action.Issue: return 'Issue RFQ';
      case this.Action.ExtendDeadline: return 'Extend deadline';
      case this.Action.Close: return 'Close RFQ';
      case this.Action.Cancel: return 'Cancel RFQ';
    }
  }

  actionDescription(action: RequestForQuotationAction): string {
    switch (action) {
      case this.Action.Issue: return 'Publish this RFQ and lock its products and supplier selection. This does not send an email or create a purchase order.';
      case this.Action.ExtendDeadline: return 'Extend the response period. The previous and new deadlines will be recorded in the history. Notify invited suppliers separately.';
      case this.Action.Close: return 'Close this RFQ to further sourcing responses. It does not award a supplier or create a purchase order.';
      case this.Action.Cancel: return 'Cancel this draft and release its approved requisition for a replacement RFQ. Its history remains available.';
    }
  }

  // Directory and server-side filters
  applyFilters(): void {
    const values = this.filters.getRawValue();
    if (values.search.trim().length > 100 || (values.dateFrom && values.dateTo && values.dateFrom > values.dateTo)) {
      this.notificationService.warning('Check the search and date range.');
      return;
    }
    this.appliedQuery = { ...values, search: values.search.trim(),
      status: values.status ? Number(values.status) as RequestForQuotationStatus : null,
      pageNumber: 1, pageSize: this.appliedQuery.pageSize };
    this.loadList();
  }

  clearFilters(): void {
    this.directoryBranchId.set(0);
    this.choosingBranch.set(false);
    this.filters.reset({ search: '', status: '', dateFrom: '', dateTo: '' });
    this.appliedQuery = this.defaultQuery(this.appliedQuery.pageSize);
    this.loadList();
  }

  changePage(pageNumber: number): void {
    const data = this.list();
    if (!data || this.listLoading() || pageNumber < 1 || pageNumber > data.totalPages) return;
    this.appliedQuery = { ...this.appliedQuery, pageNumber };
    this.loadList();
  }

  changePageSize(value: string): void {
    if (![10, 20, 50, 100].includes(Number(value))) return;
    this.appliedQuery = { ...this.appliedQuery, pageNumber: 1, pageSize: Number(value) };
    this.loadList();
  }

  loadBranches(): void {
    const scope = this.getScope();
    if (!scope || !this.companyScope) return;
    this.branchesFailed.set(false);
    this.run('branches', this.rfqService.getBranches(scope.companyId), this.branchesLoading,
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
    this.run('list', this.rfqService.getRequests(scope.companyId, branchId, this.appliedQuery, this.companyScope),
      this.listLoading, data => {
        if (data.items.some(x => x.companyId !== scope.companyId || !Number.isSafeInteger(x.branchId) || x.branchId <= 0 ||
            (branchId > 0 && x.branchId !== branchId))) {
          this.list.set(null);
          this.listFailed.set(true);
          this.notificationService.error('The RFQ directory response could not be verified.');
          return;
        }
        if (data.totalCount > 0 && data.pageNumber > data.totalPages) {
          this.appliedQuery = { ...this.appliedQuery, pageNumber: data.totalPages };
          this.loadList();
          return;
        }
        this.list.set(data);
      }, () => { this.listFailed.set(true); this.list.set(null); });
  }

  // Document detail
  openDetail(id: number, branchId?: number): void {
    if (this.saving() || this.dirty() || this.action() !== null || !Number.isSafeInteger(id) || id <= 0) return;
    if (!this.selectDocumentBranch(id, branchId)) return;
    const scope = this.getOperationScope();
    if (!scope) return;
    this.cancelLookups();
    this.openedId = id;
    this.mode.set('detail');
    this.detail.set(null);
    this.detailFailed.set(false);
    this.detailTab.set('products');
    this.productSearch.set('');
    this.action.set(null);
    this.run('detail', this.rfqService.getById(scope.companyId, scope.branchId, id, this.companyScope), this.detailLoading, data => {
      if (!this.matches(data, scope, id)) {
        this.detailFailed.set(true);
        this.notificationService.error('The RFQ response could not be verified.');
        return;
      }
      this.detail.set(data);
    }, () => this.detailFailed.set(true));
  }

  reloadDetail(): void {
    if (this.openedId !== null) this.openDetail(this.openedId);
  }

  // Draft editor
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
    this.prepareEditor();
    this.mode.set('create');
    this.detail.set(null);
    this.openedId = null;
    this.creationKey = this.newKey();
    this.draft.reset({ quotationDeadline: '', notes: '' }, { emitEvent: false });
    this.loadRequisitions();
  }

  startEdit(): void {
    const data = this.detail();
    if (!this.getScope() || !data || !this.mayEdit() || this.saving()) return;
    this.prepareEditor();
    this.mode.set('edit');
    this.source.set({ requisition: {
      id: data.document.purchaseRequisitionId, requisitionNumber: data.document.requisitionNumber,
      purpose: data.document.purpose, warehouseId: data.document.warehouseId,
      warehouseName: data.document.warehouseName, businessDate: data.document.businessDate,
      requiredDate: data.document.requiredDate, lineCount: data.document.lineCount
    }, lines: data.lines });
    this.selectedSuppliers.set([...data.suppliers]);
    this.draft.reset({ quotationDeadline: data.document.quotationDeadline, notes: data.notes ?? '' }, { emitEvent: false });
    this.editorTab.set('suppliers');
    this.loadSuppliers();
  }

  selectEditorTab(tab: EditorTab): void {
    if (this.saving()) return;
    this.editorTab.set(tab);
    this.productSearch.set('');
    if (tab === 'suppliers' && !this.supplierLookups() && !this.supplierLoading()) this.loadSuppliers();
    if (tab === 'requisition' && this.mode() === 'create' && !this.requisitionLookups() && !this.requisitionLoading())
      this.loadRequisitions();
  }

  searchRequisitions(): void {
    this.appliedRequisitionSearch = this.requisitionSearch.value.trim();
    this.loadRequisitions();
  }

  loadRequisitions(page = 1): void {
    const scope = this.getOperationScope();
    if (!scope || this.mode() !== 'create' || !this.canCreate() || this.saving() || page < 1) return;
    this.requisitionFailed.set(false);
    this.run('requisitions', this.rfqService.getLookups(scope.companyId, scope.branchId,
      RequestForQuotationLookupKind.Requisitions, this.appliedRequisitionSearch, page, undefined, this.companyScope),
      this.requisitionLoading, data => {
        this.businessDate.set(data.businessDate);
        this.requisitionLookups.set(data);
        if (!this.draft.controls.quotationDeadline.value)
          this.draft.controls.quotationDeadline.setValue(data.businessDate, { emitEvent: false });
      }, () => { this.requisitionFailed.set(true); this.requisitionLookups.set(null); });
  }

  selectRequisition(id: number): void {
    const scope = this.getOperationScope();
    if (!scope || this.mode() !== 'create' || !this.canCreate() || this.saving()) return;
    this.run('preview', this.rfqService.getLookups(scope.companyId, scope.branchId,
      RequestForQuotationLookupKind.Requisitions, '', 1, id, this.companyScope), this.previewLoading, data => {
        if (!data.selectedRequisition || data.selectedRequisition.requisition.id !== id || !data.selectedRequisition.lines.length) {
          this.notificationService.error('The selected requisition is no longer available.');
          return;
        }
        this.source.set(data.selectedRequisition);
        this.businessDate.set(data.businessDate);
        this.productSearch.set('');
        this.dirty.set(true);
      });
  }

  clearRequisition(): void {
    if (this.mode() !== 'create' || this.saving()) return;
    this.cancel('preview');
    this.source.set(null);
    this.dirty.set(true);
  }

  searchSuppliers(): void {
    this.appliedSupplierSearch = this.supplierSearch.value.trim();
    this.loadSuppliers();
  }

  loadSuppliers(page = 1): void {
    const scope = this.getOperationScope();
    if (!scope || !this.isEditor() || this.saving() || page < 1) return;
    this.supplierFailed.set(false);
    this.run('suppliers', this.rfqService.getLookups(scope.companyId, scope.branchId,
      RequestForQuotationLookupKind.Suppliers, this.appliedSupplierSearch, page, undefined, this.companyScope),
      this.supplierLoading, data => {
        this.businessDate.set(data.businessDate);
        this.supplierLookups.set(data);
        const current = new Map(data.suppliers.map(x => [x.supplierId, x]));
        this.selectedSuppliers.update(items => items.map(x => current.get(x.supplierId) ?? x));
      }, () => { this.supplierFailed.set(true); this.supplierLookups.set(null); });
  }

  toggleSupplier(supplier: RequestForQuotationSupplier): void {
    if (!this.isEditor() || this.saving()) return;
    if (this.selectedSupplierIds().has(supplier.supplierId)) {
      this.removeSupplier(supplier.supplierId);
      return;
    }
    if (!supplier.isEligible) {
      this.notificationService.warning('This supplier is not active and approved.');
      return;
    }
    if (this.selectedSuppliers().length >= 50) {
      this.notificationService.warning('Select up to 50 suppliers.');
      return;
    }
    this.selectedSuppliers.update(items => [...items, supplier]);
    this.dirty.set(true);
  }

  removeSupplier(id: number): void {
    if (!this.isEditor() || this.saving()) return;
    this.selectedSuppliers.update(items => items.filter(x => x.supplierId !== id));
    this.dirty.set(true);
  }

  saveDraft(): void {
    const scope = this.getOperationScope();
    const mode = this.mode();
    const source = this.source();
    const existing = this.detail();
    if (!scope || !this.isEditor() || this.saving() || this.previewLoading()) return;
    if (mode === 'create' && !this.canCreate() || mode === 'edit' && !this.mayEdit()) return;
    if (!source || !source.lines.length) {
      this.notificationService.warning('Select an approved purchase requisition.');
      this.selectEditorTab('requisition');
      return;
    }
    const { quotationDeadline, notes } = this.draft.getRawValue();
    if (!quotationDeadline || (this.businessDate() && quotationDeadline < this.businessDate()) ||
        (mode === 'edit' && existing && quotationDeadline < existing.document.businessDate)) {
      this.notificationService.warning('Select a quotation deadline that has not passed.');
      return;
    }
    if (notes.trim().length > 1000) {
      this.notificationService.warning('Notes cannot exceed 1,000 characters.');
      return;
    }
    if (this.ineligibleCount() > 0) {
      this.notificationService.warning('Remove suppliers that are no longer eligible.');
      this.selectEditorTab('suppliers');
      return;
    }
    const request = { quotationDeadline, notes: notes.trim() || null, supplierIds: this.selectedSuppliers().map(x => x.supplierId) };
    if (mode === 'edit' && !existing) return;
    const observable = mode === 'create'
      ? this.rfqService.create(scope.companyId, scope.branchId, {
          ...request, creationKey: this.creationKey, purchaseRequisitionId: source.requisition.id
        }, this.companyScope)
      : this.rfqService.update(scope.companyId, scope.branchId, existing!.document.id, { ...request, rowVersion: existing!.rowVersion }, this.companyScope);
    this.run('write', observable, this.saving, result => {
      if (!this.matches(result, scope, mode === 'edit' ? existing!.document.id : undefined) ||
          result.document.purchaseRequisitionId !== source.requisition.id) {
        this.notificationService.error('The save response could not be verified. Reload the directory before retrying.');
        return;
      }
      this.cancelLookups();
      this.dirty.set(false);
      this.detail.set(result);
      this.openedId = result.document.id;
      this.detailTab.set('products');
      this.productSearch.set('');
      this.mode.set('detail');
      this.notificationService.success(mode === 'create' ? 'RFQ draft created.' : 'RFQ draft updated.');
    });
  }

  // Workflow actions
  beginAction(action: RequestForQuotationAction): void {
    if (this.mode() !== 'detail' || this.saving() || !this.availableActions().includes(action)) return;
    const current = this.detail();
    if (action === this.Action.Issue && (!current?.lines.length || !current.suppliers.length)) {
      this.notificationService.warning('Add at least one supplier before issuing the RFQ.');
      return;
    }
    if (action === this.Action.Issue && current?.suppliers.some(x => !x.isEligible)) {
      this.notificationService.warning('All invited suppliers must be active and approved. Update the draft before issuing.');
      return;
    }
    this.actionRemarks.reset('');
    this.extensionDeadline.reset('');
    this.action.set(action);
  }

  closeAction(): void {
    if (!this.saving()) this.action.set(null);
  }

  confirmAction(): void {
    const scope = this.getOperationScope();
    const current = this.detail();
    const action = this.action();
    if (!scope || !current || action === null || this.saving() || !this.availableActions().includes(action)) return;
    const remarks = this.actionRemarks.value.trim();
    const deadline = this.extensionDeadline.value;
    if (this.actionRequiresRemarks() && !remarks || remarks.length > 1000) {
      this.notificationService.warning('Enter valid remarks, up to 1,000 characters.');
      return;
    }
    if (action === this.Action.ExtendDeadline && (!deadline || deadline <= current.document.quotationDeadline)) {
      this.notificationService.warning('Select a date later than the current quotation deadline.');
      return;
    }
    this.run('write', this.rfqService.changeStatus(scope.companyId, scope.branchId, current.document.id, {
      rowVersion: current.rowVersion, action, remarks: remarks || null,
      newQuotationDeadline: action === this.Action.ExtendDeadline ? deadline : null
    }, this.companyScope), this.saving, result => {
      if (!this.matches(result, scope, current.document.id)) {
        this.notificationService.error('The action response could not be verified. Reload the RFQ.');
        return;
      }
      this.detail.set(result);
      this.action.set(null);
      this.notificationService.success(action === this.Action.ExtendDeadline
        ? 'Quotation deadline extended.' : `RFQ status: ${this.statusLabel(result.document.status)}.`);
    });
  }

  // Navigation and unsaved changes
  canDeactivate(): boolean {
    if (!this.getScope()) return true;
    if (this.saving()) {
      this.notificationService.warning('Wait for the RFQ operation to finish.');
      return false;
    }
    if (this.dirty()) {
      this.discardRequested.set(true);
      this.notificationService.warning('Save or discard the RFQ changes before leaving.');
      return false;
    }
    return true;
  }

  back(): void {
    if (this.saving()) return;
    if (this.isEditor() && this.dirty()) { this.discardRequested.set(true); return; }
    this.leaveEditor();
  }

  discard(): void {
    this.dirty.set(false);
    this.discardRequested.set(false);
    this.leaveEditor();
  }

  keepEditing(): void { this.discardRequested.set(false); }

  private leaveEditor(): void {
    const previous = this.mode();
    this.cancelLookups();
    this.cancel('detail');
    this.action.set(null);
    this.discardRequested.set(false);
    this.dirty.set(false);
    this.productSearch.set('');
    if (previous === 'edit' && this.detail()) {
      this.mode.set('detail');
      return;
    }
    this.mode.set('list');
    this.detail.set(null);
    this.openedId = null;
    this.loadList();
  }

  private prepareEditor(): void {
    this.cancelLookups();
    this.source.set(null);
    this.selectedSuppliers.set([]);
    this.requisitionLookups.set(null);
    this.supplierLookups.set(null);
    this.requisitionFailed.set(false);
    this.supplierFailed.set(false);
    this.businessDate.set('');
    this.requisitionSearch.reset('');
    this.supplierSearch.reset('');
    this.appliedRequisitionSearch = '';
    this.appliedSupplierSearch = '';
    this.productSearch.set('');
    this.editorTab.set('requisition');
    this.dirty.set(false);
    this.discardRequested.set(false);
  }

  private cancelLookups(): void {
    for (const channel of ['requisitions', 'suppliers', 'preview'] as const) this.cancel(channel);
  }

  private defaultQuery(pageSize = 20): RequestForQuotationQuery {
    return { search: '', status: null, dateFrom: '', dateTo: '', pageNumber: 1, pageSize };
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

  private getOperationScope(): RequestForQuotationScope | null {
    const scope = this.getScope();
    if (!scope) return null;
    const branchId = this.companyScope ? this.documentBranchId() : scope.branchId;
    return Number.isSafeInteger(branchId) && branchId > 0 ? { ...scope, branchId } : null;
  }

  private getScope(): RequestForQuotationScope | null {
    const scope = this.scope;
    return scope && scope.companyId === this.companyId() && scope.branchId === this.branchId() &&
      scope.generation === this.auth.sessionGenerationSignal() && scope.permissionSignature === this.permissionSignature() &&
      this.auth.hasSessionIdentity() && this.permissionStatus() === 'ready' && this.canView() ? scope : null;
  }

  private matches(data: RequestForQuotation, scope: RequestForQuotationScope, id?: number): boolean {
    return !!data?.rowVersion && data.document.companyId === scope.companyId &&
      data.document.branchId === scope.branchId && (id === undefined || data.document.id === id);
  }

  private newKey(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  private cancel(channel: RequestChannel): void {
    this.requestIds.set(channel, (this.requestIds.get(channel) ?? 0) + 1);
    this.requests.get(channel)?.unsubscribe();
    this.requests.delete(channel);
    if (channel === 'branches') this.branchesLoading.set(false);
    if (channel === 'list') this.listLoading.set(false);
    if (channel === 'detail') this.detailLoading.set(false);
    if (channel === 'requisitions') this.requisitionLoading.set(false);
    if (channel === 'suppliers') this.supplierLoading.set(false);
    if (channel === 'preview') this.previewLoading.set(false);
    if (channel === 'write') this.saving.set(false);
  }

  private run<T>(channel: RequestChannel, observable: Observable<T>, loading: { set(value: boolean): void },
    onSuccess: (data: T) => void, onError?: () => void): void {
    const scope = this.getScope();
    if (!scope) return;
    this.cancel(channel);
    const id = this.requestIds.get(channel)!;
    loading.set(true);
    const active = () => this.getScope() === scope && this.requestIds.get(channel) === id;
    const subscription = observable.pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (active()) loading.set(false); })).subscribe({
        next: data => { if (active()) onSuccess(data); },
        error: (error: HttpErrorResponse) => {
          if (!active()) return;
          onError?.();
          const message = typeof error.error?.message === 'string' ? error.error.message :
            error.status === 409 ? 'The RFQ or sourcing information has changed. Reload and review before retrying.' :
            error.status === 403 ? 'You do not have permission to perform this action.' :
            error.status === 0 ? 'Unable to connect to the server.' : 'The request could not be completed. Try again.';
          this.notificationService.error(message);
          if (channel === 'write' && (error.status === 0 || error.status >= 500))
            this.notificationService.info('The result could not be confirmed. Verify the RFQ before retrying.');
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
    for (const channel of ['branches', 'list', 'detail', 'requisitions', 'suppliers', 'preview', 'write'] as const) this.cancel(channel);
    this.mode.set('list');
    this.list.set(null);
    this.detail.set(null);
    this.prepareEditor();
    this.action.set(null);
    this.openedId = null;
    this.creationKey = '';
    this.listFailed.set(false);
    this.detailFailed.set(false);
    this.filters.reset({ search: '', status: '', dateFrom: '', dateTo: '' }, { emitEvent: false });
    this.draft.reset({ quotationDeadline: '', notes: '' }, { emitEvent: false });
    this.actionRemarks.reset('');
    this.extensionDeadline.reset('');
    this.appliedQuery = this.defaultQuery();
  }
}