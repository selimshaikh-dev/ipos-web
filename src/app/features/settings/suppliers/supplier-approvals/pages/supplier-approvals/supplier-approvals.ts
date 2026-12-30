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
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, Observable, Subscription } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';

import { SupplierApprovalStatus } from '../../../supplier-directory/models/supplier.model';
import {
  ChangeSupplierApprovalStatusRequest,
  SupplierApproval,
  SupplierApprovalHistory,
  SupplierApprovalListQuery
} from '../../models/supplier-approval.model';
import { SupplierApprovalService } from '../../service/supplier-approval.service';
import { SupplierGroup } from '../../../supplier-groups/models/supplier-group.model';
import { SupplierGroupService } from '../../../supplier-groups/service/supplier-group.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

type SupplierApprovalView = 'directory' | 'details';
type SupplierApprovalAction = 'submit' | 'approve' | 'reject' | 'reopen';
type SupplierApprovalSortDirection = 'asc' | 'desc';

interface ApprovalRequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface ApprovalRequestSlot {
  version: number;
  subscription: Subscription | null;
}

interface PendingApprovalAction {
  scope: ApprovalRequestScope;
  supplierId: number;
  supplierName: string;
  rowVersion: string;
  action: SupplierApprovalAction;
}

@Component({
  selector: 'app-supplier-approvals',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe],
  templateUrl: './supplier-approvals.html',
  styleUrl: './supplier-approvals.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierApprovals {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly approvalService = inject(SupplierApprovalService);
  private readonly groupService = inject(SupplierGroupService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly routeQuery = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap
  });

  // =========================================================
  // Workspace and Permissions
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;
  readonly permissionStatus = this.permissionService.companyStatus;
  readonly ApprovalStatus = SupplierApprovalStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.view));
  readonly canSubmit = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.submit));
  readonly canApprove = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.approve));
  readonly canReject = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.reject));
  readonly canReopen = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.reopen));
  readonly canViewGroups = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierGroups.view));

  private readonly permissionSignature = computed(() =>
    [this.canView(), this.canSubmit(), this.canApprove(), this.canReject(),
      this.canReopen(), this.canViewGroups()].join(':'));

  private readonly currentUserId = computed(() => {
    this.auth.sessionGenerationSignal();

    const user = this.auth.getCurrentUser();

    if (!user) return null;

    if ('id' in user && typeof user.id === 'string') {
      return user.id.toLowerCase();
    }

    if ('userId' in user && typeof user.userId === 'string') {
      return user.userId.toLowerCase();
    }

    return null;
  });

  // =========================================================
  // Page State
  // =========================================================

  readonly activeView = signal<SupplierApprovalView>('directory');
  readonly approvals = signal<SupplierApproval[]>([]);
  readonly selectedApproval = signal<SupplierApproval | null>(null);
  private readonly selectedSupplierId = signal<number | null>(null);

  readonly isLoadingApprovals = signal(false);
  readonly isLoadingDetails = signal(false);
  readonly isLoadingHistory = signal(false);
  readonly isChangingStatus = signal(false);
  readonly directoryError = signal<string | null>(null);
  readonly detailsError = signal<string | null>(null);
  readonly historyError = signal<string | null>(null);

  // =========================================================
  // Directory Filters and Pagination
  // =========================================================

  readonly searchName = signal('');
  readonly searchCode = signal('');
  readonly searchPhone = signal('');
  readonly selectedGroupId = signal<number | null>(null);
  readonly selectedIsActive = signal<boolean | null>(null);
  readonly selectedApprovalStatus = signal<SupplierApprovalStatus | null>(
    SupplierApprovalStatus.Pending);
  readonly sortBy = signal('name');
  readonly sortDirection = signal<SupplierApprovalSortDirection>('asc');
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly hasPreviousPage = computed(() => this.pageNumber() > 1);
  readonly hasNextPage = computed(() => this.pageNumber() < this.totalPages());

  // =========================================================
  // Group Lookup
  // =========================================================

  readonly groupOptions = signal<SupplierGroup[]>([]);
  readonly groupSearch = signal('');
  readonly isLoadingGroups = signal(false);
  readonly groupLookupError = signal(false);
  readonly groupPage = signal(1);
  readonly groupTotalPages = signal(0);
  readonly hasMoreGroups = computed(() => this.groupPage() < this.groupTotalPages());

  // =========================================================
  // Approval History
  // =========================================================

  readonly approvalHistory = signal<SupplierApprovalHistory[]>([]);
  readonly historyPageNumber = signal(1);
  readonly historyPageSize = signal(20);
  readonly historyTotalCount = signal(0);
  readonly historyTotalPages = signal(0);
  readonly hasPreviousHistoryPage = computed(() => this.historyPageNumber() > 1);
  readonly hasNextHistoryPage = computed(() =>
    this.historyPageNumber() < this.historyTotalPages());

  // =========================================================
  // Approval Actions and Confirmation
  // =========================================================

  readonly pendingAction = signal<PendingApprovalAction | null>(null);
  private readonly approvalDialog =
    viewChild<ElementRef<HTMLDialogElement>>('approvalDialog');

  readonly approvalForm = this.formBuilder.nonNullable.group({
    remarks: ['', Validators.maxLength(1000)]
  });

  readonly requiresRemarks = computed(() => {
    const action = this.pendingAction()?.action;
    return action === 'reject' || action === 'reopen';
  });

  readonly isOwnSubmission = computed(() => {
    const submittedBy = this.selectedApproval()?.submittedByUserId;
    const currentUserId = this.currentUserId();
    return !!submittedBy && !!currentUserId &&
      submittedBy.toLowerCase() === currentUserId;
  });

  readonly canSubmitSelected = computed(() => this.canPerformAction('submit'));
  readonly canApproveSelected = computed(() => this.canPerformAction('approve'));
  readonly canRejectSelected = computed(() => this.canPerformAction('reject'));
  readonly canReopenSelected = computed(() => this.canPerformAction('reopen'));

  // =========================================================
  // Request Scope and Subscriptions
  // =========================================================

  private readonly requestScope = signal<ApprovalRequestScope | null>(null);
  private readonly directoryRequest: ApprovalRequestSlot = { version: 0, subscription: null };
  private readonly detailsRequest: ApprovalRequestSlot = { version: 0, subscription: null };
  private readonly historyRequest: ApprovalRequestSlot = { version: 0, subscription: null };
  private readonly groupRequest: ApprovalRequestSlot = { version: 0, subscription: null };
  private readonly mutationRequest: ApprovalRequestSlot = { version: 0, subscription: null };

  // =========================================================
  // Lifecycle
  // =========================================================

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.isAuthenticated();
      const permissionStatus = this.permissionStatus();
      const permissionSignature = this.permissionSignature();
      const canView = this.canView();
      const canViewGroups = this.canViewGroups();
      const query = this.routeQuery();
      const supplierParam = query.get('supplierId');
      const companyParam = query.get('companyId');
      const requestedSupplierId = supplierParam === null ? null : Number(supplierParam);
      const requestedCompanyId = companyParam === null ? null : Number(companyParam);

      untracked(() => {
        this.resetWorkspace();

        if (!initialized || !authenticated || !canView ||
            permissionStatus !== 'ready' || !this.isValidId(companyId)) return;

        this.requestScope.set({ companyId, sessionGeneration, permissionSignature });

        // A link from Supplier Directory targets one supplier, not the pending queue.
        if (supplierParam !== null &&
            this.isValidId(requestedSupplierId) &&
            requestedCompanyId === companyId) {
          this.openSupplier(requestedSupplierId);
        } else {
          if (supplierParam !== null || companyParam !== null) {
            this.notificationService.warning(
              'This approval link is invalid or belongs to another company.',
              { title: 'Supplier approval unavailable' }
            );
          }

          this.loadApprovals();
        }

        if (canViewGroups) this.loadGroupOptions();
      });
    });

    effect(() => {
      const dialog = this.approvalDialog()?.nativeElement;
      const visible = this.pendingAction() !== null;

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
    if (this.isChangingStatus() || this.pendingAction()) return;

    const query = this.routeQuery();

    if (query.has('supplierId') || query.has('companyId')) {
      // Remove the direct selection so refresh does not reopen the supplier.
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { supplierId: null, companyId: null },
        queryParamsHandling: 'merge',
        replaceUrl: true
      });
      return;
    }

    this.cancelRequest(this.detailsRequest);
    this.cancelRequest(this.historyRequest);
    this.isLoadingDetails.set(false);
    this.isLoadingHistory.set(false);
    this.activeView.set('directory');
    this.loadApprovals();
  }

  showDetails(): void {
    const supplierId = this.selectedSupplierId();
    if (!this.isValidId(supplierId)) return;
    this.openSupplier(supplierId);
  }

  refreshDirectory(): void {
    if (this.isChangingStatus() || this.pendingAction()) return;

    if (this.activeView() === 'details') {
      this.refreshDetails();
      return;
    }

    this.loadApprovals();
  }

  // =========================================================
  // Directory Loading
  // =========================================================

  loadApprovals(): void {
    const scope = this.getScope();
    if (!scope) return;

    const query: SupplierApprovalListQuery = {
      name: this.searchName().trim() || undefined,
      code: this.searchCode().trim() || undefined,
      phone: this.searchPhone().trim() || undefined,
      supplierGroupId: this.selectedGroupId() ?? undefined,
      approvalStatus: this.selectedApprovalStatus() ?? undefined,
      isActive: this.selectedIsActive() ?? undefined,
      includeInactive: true,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.directoryError.set(null);

    this.runRequest(this.directoryRequest, scope, this.isLoadingApprovals,
      this.approvalService.getSupplierApprovals(scope.companyId, query),
      result => {
        if (result.items.length === 0 &&
            result.pageNumber > Math.max(1, result.totalPages)) {
          this.pageNumber.set(Math.max(1, result.totalPages));
          const version = this.directoryRequest.version;
          queueMicrotask(() => {
            if (this.isCurrentScope(scope) &&
                version === this.directoryRequest.version) this.loadApprovals();
          });
          return;
        }

        if (result.items.some(item => item.supplier.companyId !== scope.companyId)) {
          this.approvals.set([]);
          this.totalCount.set(0);
          this.totalPages.set(0);
          this.directoryError.set('Unable to verify supplier approvals.');
          this.notificationService.error('Refresh supplier approvals and try again.');
          return;
        }

        this.approvals.set(result.items);
        this.totalCount.set(result.totalCount);
        this.totalPages.set(result.totalPages);
      },
      error => {
        this.approvals.set([]);
        this.totalCount.set(0);
        this.totalPages.set(0);
        const message = this.getErrorMessage(error, 'load supplier approvals');
        this.directoryError.set(message);
        this.notificationService.error(message, { title: 'Unable to load supplier approvals' });
      });
  }

  searchApprovals(): void {
    if (this.isChangingStatus() || this.pendingAction()) return;
    this.pageNumber.set(1);
    this.loadApprovals();
  }

  changeApprovalFilter(value: string): void {
    const status = value === '' ? null : Number(value);
    if (status !== null && status !== SupplierApprovalStatus.NotSubmitted &&
        status !== SupplierApprovalStatus.Pending && status !== SupplierApprovalStatus.Approved &&
        status !== SupplierApprovalStatus.Rejected) return;
    this.selectedApprovalStatus.set(status);
    this.searchApprovals();
  }

  changeActiveFilter(value: string): void {
    this.selectedIsActive.set(value === '' ? null : value === 'true');
    this.searchApprovals();
  }

  changeGroupFilter(value: string): void {
    const groupId = value === '' ? null : Number(value);
    if (groupId !== null && !this.isValidId(groupId)) return;
    this.selectedGroupId.set(groupId);
    this.searchApprovals();
  }

  changeSortBy(value: string): void {
    if (value !== 'name' && value !== 'code') return;
    this.sortBy.set(value);
    this.searchApprovals();
  }

  changeSortDirection(value: string): void {
    if (value !== 'asc' && value !== 'desc') return;
    this.sortDirection.set(value);
    this.searchApprovals();
  }

  clearFilters(): void {
    this.resetFilters();
    this.selectedApprovalStatus.set(null);
    this.loadApprovals();
  }

  changePageSize(value: string): void {
    const pageSize = Number(value);
    if (![10, 20, 50, 100].includes(pageSize)) return;
    this.pageSize.set(pageSize);
    this.searchApprovals();
  }

  previousPage(): void {
    if (!this.hasPreviousPage() || this.isLoadingApprovals()) return;
    this.pageNumber.update(page => page - 1);
    this.loadApprovals();
  }

  nextPage(): void {
    if (!this.hasNextPage() || this.isLoadingApprovals()) return;
    this.pageNumber.update(page => page + 1);
    this.loadApprovals();
  }

  // =========================================================
  // Supplier Group Lookup
  // =========================================================

  searchGroups(): void {
    this.loadGroupOptions(1);
  }

  loadMoreGroups(): void {
    if (!this.hasMoreGroups() || this.isLoadingGroups()) return;
    this.loadGroupOptions(this.groupPage() + 1);
  }

  loadGroupOptions(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || !this.canViewGroups()) return;

    this.groupLookupError.set(false);

    this.runRequest(this.groupRequest, scope, this.isLoadingGroups,
      this.groupService.getSupplierGroups(scope.companyId, {
        includeInactive: true,
        name: this.groupSearch().trim() || undefined,
        pageNumber,
        pageSize: 100,
        sortBy: 'name',
        sortDirection: 'asc'
      }),
      result => {
        const retained = pageNumber === 1
          ? this.groupOptions().filter(group => group.id === this.selectedGroupId())
          : this.groupOptions();

        const groups = new Map<number, SupplierGroup>();

        for (const group of [...retained, ...result.items]) {
          groups.set(group.id, group);
        }

        this.groupOptions.set([...groups.values()].sort((a, b) =>
          a.name.localeCompare(b.name) || a.id - b.id));
        this.groupPage.set(result.pageNumber);
        this.groupTotalPages.set(result.totalPages);
      },
      error => {
        this.groupLookupError.set(true);
        this.notificationService.error(this.getErrorMessage(error, 'load supplier groups'),
          { title: 'Supplier groups unavailable' });
      });
  }

  // =========================================================
  // Supplier Details
  // =========================================================

  openSupplier(supplierId: number): void {
    const scope = this.getScope();

    if (!scope || !this.isValidId(supplierId) ||
        this.isChangingStatus() || this.pendingAction()) return;

    this.cancelRequest(this.historyRequest);
    this.isLoadingHistory.set(false);
    this.selectedSupplierId.set(supplierId);
    this.selectedApproval.set(null);
    this.approvalHistory.set([]);
    this.historyPageNumber.set(1);
    this.historyTotalCount.set(0);
    this.historyTotalPages.set(0);
    this.historyError.set(null);
    this.detailsError.set(null);
    this.activeView.set('details');

    this.runRequest(this.detailsRequest, scope, this.isLoadingDetails,
      this.approvalService.getSupplierApprovalById(scope.companyId, supplierId),
      result => {
        if (this.selectedSupplierId() !== supplierId ||
            this.activeView() !== 'details') return;

        if (result.supplier.id !== supplierId ||
            result.supplier.companyId !== scope.companyId) {
          this.detailsError.set('Unable to verify supplier details.');
          this.notificationService.error('Refresh the supplier details and try again.');
          return;
        }

        this.selectedApproval.set(result);
        this.loadHistory();
      },
      error => {
        const message = this.getErrorMessage(error, 'load supplier details');
        this.detailsError.set(message);
        this.notificationService.error(message, { title: 'Unable to load supplier details' });
      });
  }

  refreshDetails(): void {
    const supplierId = this.selectedSupplierId();
    if (this.isValidId(supplierId)) this.openSupplier(supplierId);
  }

  // =========================================================
  // Approval History
  // =========================================================

  loadHistory(): void {
    const scope = this.getScope();
    const selected = this.selectedApproval();

    if (!scope || !selected || this.activeView() !== 'details' ||
        selected.supplier.companyId !== scope.companyId) return;

    const supplierId = selected.supplier.id;
    this.historyError.set(null);

    this.runRequest(this.historyRequest, scope, this.isLoadingHistory,
      this.approvalService.getSupplierApprovalHistory(scope.companyId, supplierId, {
        pageNumber: this.historyPageNumber(),
        pageSize: this.historyPageSize()
      }),
      result => {
        if (this.selectedSupplierId() !== supplierId ||
            this.activeView() !== 'details') return;

        if (result.items.some(item => item.companyId !== scope.companyId ||
            item.supplierId !== supplierId)) {
          this.approvalHistory.set([]);
          this.historyTotalCount.set(0);
          this.historyTotalPages.set(0);
          this.historyError.set('Unable to verify approval history.');
          this.notificationService.error('Refresh supplier details and try again.');
          return;
        }

        this.approvalHistory.set(result.items);
        this.historyTotalCount.set(result.totalCount);
        this.historyTotalPages.set(result.totalPages);
      },
      error => {
        this.approvalHistory.set([]);
        this.historyTotalCount.set(0);
        this.historyTotalPages.set(0);
        const message = this.getErrorMessage(error, 'load approval history');
        this.historyError.set(message);
        this.notificationService.error(message, { title: 'Unable to load approval history' });
      });
  }

  previousHistoryPage(): void {
    if (!this.hasPreviousHistoryPage() || this.isLoadingHistory()) return;
    this.historyPageNumber.update(page => page - 1);
    this.loadHistory();
  }

  nextHistoryPage(): void {
    if (!this.hasNextHistoryPage() || this.isLoadingHistory()) return;
    this.historyPageNumber.update(page => page + 1);
    this.loadHistory();
  }

  // =========================================================
  // Approval Workflow
  // =========================================================

  private canPerformAction(action: SupplierApprovalAction): boolean {
    const selected = this.selectedApproval();
    const scope = this.getScope();

    if (!selected || !scope || this.activeView() !== 'details' ||
        selected.supplier.companyId !== scope.companyId ||
        !selected.supplier.rowVersion || this.isLoadingDetails() ||
        this.isChangingStatus()) return false;

    const status = selected.approvalStatus;

    switch (action) {
      case 'submit':
        return this.canSubmit() && selected.supplier.isActive &&
          (status === SupplierApprovalStatus.NotSubmitted ||
            status === SupplierApprovalStatus.Rejected);
      case 'approve':
        return this.canApprove() && selected.supplier.isActive &&
          status === SupplierApprovalStatus.Pending && !this.isOwnSubmission();
      case 'reject':
        return this.canReject() && status === SupplierApprovalStatus.Pending &&
          !this.isOwnSubmission();
      case 'reopen':
        return this.canReopen() &&
          (status === SupplierApprovalStatus.Pending ||
            status === SupplierApprovalStatus.Approved);
    }
  }

  openApprovalConfirmation(action: SupplierApprovalAction): void {
    const selected = this.selectedApproval();
    const scope = this.getScope();

    if (!selected || !scope || this.pendingAction() ||
        !this.canPerformAction(action)) return;

    this.approvalForm.reset();
    this.approvalForm.controls.remarks.setValidators(
      action === 'reject' || action === 'reopen'
        ? [Validators.required, Validators.pattern(/\S/), Validators.maxLength(1000)]
        : [Validators.maxLength(1000)]);
    this.approvalForm.controls.remarks.updateValueAndValidity();

    this.pendingAction.set({
      scope,
      supplierId: selected.supplier.id,
      supplierName: selected.supplier.name,
      rowVersion: selected.supplier.rowVersion,
      action
    });
  }

  closeApprovalConfirmation(): void {
    if (!this.isChangingStatus()) this.pendingAction.set(null);
  }

  confirmApprovalAction(): void {
    const pending = this.pendingAction();
    const selected = this.selectedApproval();

    if (!pending || !selected || !this.isCurrentScope(pending.scope) ||
        !this.canPerformAction(pending.action) ||
        selected.supplier.id !== pending.supplierId ||
        selected.supplier.rowVersion !== pending.rowVersion) return;

    if (this.approvalForm.invalid) {
      this.approvalForm.markAllAsTouched();
      this.notificationService.warning('Review the remarks before continuing.');
      return;
    }

    const request: ChangeSupplierApprovalStatusRequest = {
      rowVersion: pending.rowVersion,
      remarks: this.approvalForm.controls.remarks.value.trim() || null
    };

    this.pendingAction.set(null);

    const companyId = pending.scope.companyId;
    const supplierId = pending.supplierId;
    let operation: Observable<SupplierApproval>;

    switch (pending.action) {
      case 'submit':
        operation = this.approvalService.submitSupplier(companyId, supplierId, request);
        break;
      case 'approve':
        operation = this.approvalService.approveSupplier(companyId, supplierId, request);
        break;
      case 'reject':
        operation = this.approvalService.rejectSupplier(companyId, supplierId, request);
        break;
      case 'reopen':
        operation = this.approvalService.reopenSupplierApproval(companyId, supplierId, request);
        break;
    }

    this.runRequest(this.mutationRequest, pending.scope, this.isChangingStatus,
      operation,
      result => {
        if (result.supplier.companyId !== companyId ||
            result.supplier.id !== supplierId) {
          this.selectedApproval.set(null);
          this.detailsError.set('Unable to verify the updated supplier.');
          this.notificationService.warning('Refresh supplier details before continuing.');
          return;
        }

        this.selectedApproval.set(result);
        this.historyPageNumber.set(1);
        this.notificationService.success(
          `${result.supplier.name} was ${this.completedActionLabel(pending.action)} successfully.`,
          { title: 'Supplier approval updated' });
        this.loadApprovals();
        this.loadHistory();
      },
      error => {
        this.notificationService.error(
          this.getErrorMessage(error, 'change the supplier approval'),
          { title: 'Supplier approval failed' });

        if (error.status === 409 || error.status === 404 || error.status === 0) {
          this.selectedApproval.set(null);
          this.detailsError.set('Refresh the supplier details before trying again.');
          this.approvalHistory.set([]);
        }
      });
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

  actionLabel(action: SupplierApprovalAction): string {
    switch (action) {
      case 'submit': return 'Submit for approval';
      case 'approve': return 'Approve supplier';
      case 'reject': return 'Reject supplier';
      case 'reopen': return 'Reopen approval';
    }
  }

  private completedActionLabel(action: SupplierApprovalAction): string {
    switch (action) {
      case 'submit': return 'submitted for approval';
      case 'approve': return 'approved';
      case 'reject': return 'rejected';
      case 'reopen': return 'reopened';
    }
  }

  // =========================================================
  // Workspace Reset and Request Cancellation
  // =========================================================

  private isValidId(value: number | null): value is number {
    return value !== null && Number.isSafeInteger(value) && value > 0;
  }

  private getScope(): ApprovalRequestScope | null {
    const scope = this.requestScope();
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: ApprovalRequestScope): boolean {
    return this.requestScope() === scope &&
      this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.isAuthenticated() &&
      this.workspaceContext.isInitialized() &&
      this.permissionStatus() === 'ready' &&
      this.canView() &&
      this.permissionSignature() === scope.permissionSignature;
  }

  private runRequest<T>(
    slot: ApprovalRequestSlot,
    scope: ApprovalRequestScope,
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

  private cancelRequest(slot: ApprovalRequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private cancelRequests(): void {
    this.cancelRequest(this.directoryRequest);
    this.cancelRequest(this.detailsRequest);
    this.cancelRequest(this.historyRequest);
    this.cancelRequest(this.groupRequest);
    this.cancelRequest(this.mutationRequest);
  }

  private resetFilters(): void {
    this.searchName.set('');
    this.searchCode.set('');
    this.searchPhone.set('');
    this.selectedGroupId.set(null);
    this.selectedIsActive.set(null);
    this.selectedApprovalStatus.set(SupplierApprovalStatus.Pending);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
  }

  private resetWorkspace(): void {
    this.requestScope.set(null);
    this.cancelRequests();
    this.pendingAction.set(null);
    this.approvalForm.reset();
    this.activeView.set('directory');
    this.approvals.set([]);
    this.selectedApproval.set(null);
    this.selectedSupplierId.set(null);
    this.approvalHistory.set([]);
    this.groupOptions.set([]);
    this.groupSearch.set('');
    this.groupPage.set(1);
    this.groupTotalPages.set(0);
    this.totalCount.set(0);
    this.totalPages.set(0);
    this.pageSize.set(20);
    this.historyPageNumber.set(1);
    this.historyTotalCount.set(0);
    this.historyTotalPages.set(0);
    this.isLoadingApprovals.set(false);
    this.isLoadingDetails.set(false);
    this.isLoadingHistory.set(false);
    this.isLoadingGroups.set(false);
    this.isChangingStatus.set(false);
    this.directoryError.set(null);
    this.detailsError.set(null);
    this.historyError.set(null);
    this.groupLookupError.set(false);
    this.resetFilters();
  }

  // =========================================================
  // Error Handling
  // =========================================================

  private getErrorMessage(error: HttpErrorResponse, action: string): string {
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to perform this action.';
    }
    if (error.status === 404) return 'The supplier or company was not found. Refresh and try again.';
    if (error.status === 400) return 'Review the information you entered and try again.';
    if (error.status === 409) {
      return 'The approval could not be completed. Refresh the supplier details and check its current approval status.';
    }
    return `Unable to ${action}. Please try again.`;
  }
}