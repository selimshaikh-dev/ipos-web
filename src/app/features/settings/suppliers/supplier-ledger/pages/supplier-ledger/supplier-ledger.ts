import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';

import { SupplierApprovalStatus } from '../../../supplier-directory/models/supplier.model';
import {
  SupplierLedgerDetails, SupplierLedgerEntryType, SupplierLedgerOpeningBalance,
  SupplierLedgerOpeningBalanceStatus, SupplierLedgerPagedResult, SupplierLedgerSupplier,
  SupplierLedgerQuery, SubmitSupplierLedgerOpeningBalanceRequest
} from '../../models/supplier-ledger.model';
import { SupplierLedgerService } from '../../service/supplier-ledger.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

type LedgerView = 'directory' | 'details' | 'opening-balances' | 'create' | 'review';
type ReviewDecision = SupplierLedgerOpeningBalanceStatus.Posted | SupplierLedgerOpeningBalanceStatus.Rejected;

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissions: string;
}

@Component({
  selector: 'app-supplier-ledger',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe],
  templateUrl: './supplier-ledger.html',
  styleUrl: './supplier-ledger.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierLedger {
  private readonly formBuilder = inject(FormBuilder);
  private readonly ledgerService = inject(SupplierLedgerService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // Workspace and permissions
  readonly companyId = this.workspaceContext.companyId;
  readonly permissionStatus = this.permissionService.companyStatus;
  readonly canView = computed(() => this.permissionService.hasCompanyPermission(PermissionCodes.supplierLedger.view));
  readonly canSubmit = computed(() => this.canView() && this.permissionService.hasCompanyPermission(PermissionCodes.supplierLedger.openingBalanceSubmit));
  readonly canApprove = computed(() => this.canView() && this.permissionService.hasCompanyPermission(PermissionCodes.supplierLedger.openingBalanceApprove));
  readonly canReject = computed(() => this.canView() && this.permissionService.hasCompanyPermission(PermissionCodes.supplierLedger.openingBalanceReject));
  private readonly permissionSignature = computed(() => [this.canView(), this.canSubmit(), this.canApprove(), this.canReject()].join(':'));

  readonly activeView = signal<LedgerView>('directory');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly loadFailed = signal(false);
  readonly search = signal('');
  readonly supplierPage = signal<SupplierLedgerPagedResult<SupplierLedgerSupplier> | null>(null);
  readonly selectedSupplier = signal<SupplierLedgerSupplier | null>(null);
  readonly ledger = signal<SupplierLedgerDetails | null>(null);
  readonly companyCurrency = signal('');
  readonly businessDate = signal('');
  readonly openingPage = signal<SupplierLedgerPagedResult<SupplierLedgerOpeningBalance> | null>(null);
  readonly openingSupplierId = signal<number | null>(null);
  readonly openingStatus = signal<SupplierLedgerOpeningBalanceStatus | null>(null);
  readonly selectedOpening = signal<SupplierLedgerOpeningBalance | null>(null);
  readonly reviewDecision = signal<ReviewDecision>(SupplierLedgerOpeningBalanceStatus.Posted);
  readonly Status = SupplierLedgerOpeningBalanceStatus;

  readonly pageSize = signal(20);
  readonly busy = computed(() => this.loading() || this.saving());
  readonly eligibleToSubmit = computed(() => {
    const supplier = this.selectedSupplier();
    return this.canSubmit() && !!supplier?.isActive &&
      supplier.approvalStatus === SupplierApprovalStatus.Approved && !!this.companyCurrency();
  });

  readonly ledgerFilters = this.formBuilder.nonNullable.group({
    dateFrom: '', dateTo: '', currencyCode: ''
  });
  readonly openingForm = this.formBuilder.nonNullable.group({
    businessDate: ['', Validators.required],
    referenceNumber: ['', [Validators.required, Validators.maxLength(100)]],
    description: ['', [Validators.required, Validators.maxLength(1000)]],
    direction: ['credit', Validators.required],
    amount: ['', Validators.required]
  });
  readonly reviewForm = this.formBuilder.nonNullable.group({
    remarks: ['', Validators.maxLength(1000)]
  });

  private scope: RequestScope | null = null;
  private request: Subscription | null = null;
  private requestVersion = 0;
  private lastSubmission: SubmitSupplierLedgerOpeningBalanceRequest | null = null;
  private appliedLedgerQuery: SupplierLedgerQuery = { pageNumber: 1, pageSize: 20 };
  private appliedSearch = '';

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const generation = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.hasSessionIdentity();
      const status = this.permissionStatus();
      const permissions = this.permissionSignature();
      const allowed = this.canView();

      untracked(() => {
        this.resetWorkspace();
        if (initialized && authenticated && status === 'ready' && allowed &&
            typeof companyId === 'number' && Number.isSafeInteger(companyId) && companyId > 0) {
          this.scope = { companyId, sessionGeneration: generation, permissions };
          this.loadSuppliers();
        }
      });
    });
    this.destroyRef.onDestroy(() => { this.scope = null; this.cancelRequest(); });
  }

  showDirectory(): void {
    if (this.saving()) return;
    this.activeView.set('directory');
    this.loadSuppliers();
  }

  searchSuppliers(): void {
    if (this.search().trim().length > 200) {
      this.notificationService.warning('Search cannot exceed 200 characters.');
      return;
    }
    this.appliedSearch = this.search().trim();
    this.loadSuppliers(1);
  }

  loadSuppliers(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || this.saving()) return;
    this.supplierPage.set(null);
    this.run(scope, this.ledgerService.getSuppliers(scope.companyId, this.appliedSearch,
      pageNumber, this.pageSize()), result => this.supplierPage.set(result));
  }

  openSupplier(supplier: SupplierLedgerSupplier): void {
    if (!this.getScope() || this.saving()) return;
    this.selectedSupplier.set(supplier);
    this.companyCurrency.set('');
    this.businessDate.set('');
    this.ledgerFilters.reset();
    this.appliedLedgerQuery = { pageNumber: 1, pageSize: this.pageSize() };
    this.activeView.set('details');
    this.loadLedger(1, true);
  }

  showDetails(): void {
    if (!this.selectedSupplier() || this.saving()) return;
    this.activeView.set('details');
    this.loadLedger(1, !this.companyCurrency());
  }

  applyLedgerFilters(): void {
    const { dateFrom, dateTo, currencyCode } = this.ledgerFilters.getRawValue();
    if (!dateFrom || !dateTo || dateFrom > dateTo || dateTo > this.businessDate()) {
      this.notificationService.warning('Select a valid date range ending on or before the company business date.');
      return;
    }
    this.appliedLedgerQuery = { dateFrom, dateTo, currencyCode, pageNumber: 1, pageSize: this.pageSize() };
    this.loadLedger();
  }

  loadLedger(pageNumber = 1, initialize = false): void {
    const scope = this.getScope();
    const supplier = this.selectedSupplier();
    if (!scope || !supplier || this.saving()) return;
    this.ledger.set(null);
    const query = initialize ? { pageNumber, pageSize: this.pageSize() } :
      { ...this.appliedLedgerQuery, pageNumber, pageSize: this.pageSize() };
    this.run(scope, this.ledgerService.getEntries(scope.companyId, supplier.id, query), result => {
      if (result.supplier.id !== supplier.id) {
        this.loadFailed.set(true);
        this.notificationService.error('The ledger response could not be verified. Refresh and try again.');
        return;
      }
      this.selectedSupplier.set(result.supplier);
      this.ledger.set(result);
      this.businessDate.set(result.businessDate);
      if (initialize) this.companyCurrency.set(result.currencyCode);
      this.appliedLedgerQuery = {
        dateFrom: result.dateFrom, dateTo: result.dateTo, currencyCode: result.currencyCode,
        pageNumber: result.pageNumber, pageSize: result.pageSize
      };
      this.ledgerFilters.reset({ dateFrom: result.dateFrom, dateTo: result.dateTo, currencyCode: result.currencyCode });
    });
  }

  showOpeningBalances(supplierOnly = false): void {
    if (!this.getScope() || this.saving()) return;
    this.activeView.set('opening-balances');
    this.openingSupplierId.set(supplierOnly ? this.selectedSupplier()?.id ?? null : null);
    this.selectedOpening.set(null);
    this.loadOpeningBalances();
  }

  changeOpeningStatus(value: string): void {
    this.openingStatus.set(value === 'all' ? null : Number(value) as SupplierLedgerOpeningBalanceStatus);
    this.loadOpeningBalances();
  }

  loadOpeningBalances(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || this.saving()) return;
    this.openingPage.set(null);
    this.run(scope, this.ledgerService.getOpeningBalances(scope.companyId, this.openingSupplierId(),
      this.openingStatus(), pageNumber, this.pageSize()), result => this.openingPage.set(result));
  }

  startOpeningBalance(): void {
    if (!this.getScope() || !this.eligibleToSubmit() || this.busy()) return;
    this.lastSubmission = null;
    this.openingForm.reset({ businessDate: this.businessDate(), direction: 'credit', amount: '', referenceNumber: '', description: '' });
    this.activeView.set('create');
  }

  submitOpeningBalance(): void {
    const scope = this.getScope();
    const supplier = this.selectedSupplier();
    if (!scope || !supplier || !this.eligibleToSubmit() || this.busy()) return;
    const form = this.openingForm.getRawValue();
    const referenceNumber = form.referenceNumber.trim();
    const description = form.description.trim();
    const rawAmount = form.amount.trim();
    const amount = Number(rawAmount);
    // Keep four-decimal input within JavaScript's exact scaled-integer range.
    this.openingForm.markAllAsTouched();
    if (this.openingForm.invalid || !referenceNumber || !description ||
        !form.businessDate || form.businessDate > this.businessDate() ||
        !/^[0-9]{1,11}(\.[0-9]{1,4})?$/.test(rawAmount) || !Number.isFinite(amount) || amount <= 0 ||
        !['debit', 'credit'].includes(form.direction)) {
      this.notificationService.warning('Enter the date, source reference, description and a positive amount (up to four decimal places).');
      return;
    }
    const data = {
      supplierId: supplier.id, currencyCode: this.companyCurrency(),
      businessDate: form.businessDate, referenceNumber, description,
      debitAmount: form.direction === 'debit' ? amount : 0,
      creditAmount: form.direction === 'credit' ? amount : 0
    };
    const previous = this.lastSubmission;
    const key = previous && JSON.stringify({ ...previous, submissionKey: undefined }) === JSON.stringify(data)
      ? previous.submissionKey : this.newSubmissionKey();
    const request = { ...data, submissionKey: key };
    this.lastSubmission = request;
    this.run(scope, this.ledgerService.submitOpeningBalance(scope.companyId, request), result => {
      if (result.companyId !== scope.companyId || result.supplierId !== supplier.id) {
        this.notificationService.error('Unable to verify the response. Check the opening balance history before resubmitting.');
        return;
      }
      this.notificationService.success('Opening balance submission received. Check its status in the approval history.');
      this.lastSubmission = null;
      this.openingStatus.set(null);
      this.openingSupplierId.set(supplier.id);
      this.activeView.set('opening-balances');
      this.loadOpeningBalances();
    }, true);
  }

  mayReview(item: SupplierLedgerOpeningBalance, decision: ReviewDecision): boolean {
    const userId = this.auth.getCurrentUser()?.userId;
    return item.status === this.Status.PendingApproval && !!userId &&
      userId.toLowerCase() !== item.submittedByUserId.toLowerCase() &&
      (decision === this.Status.Posted ? this.canApprove() : this.canReject());
  }

  startReview(item: SupplierLedgerOpeningBalance, decision: ReviewDecision): void {
    if (this.busy() || !this.getScope() || !this.mayReview(item, decision)) return;
    this.selectedOpening.set(item);
    this.reviewDecision.set(decision);
    this.reviewForm.reset({ remarks: '' });
    this.activeView.set('review');
  }

  reviewOpeningBalance(): void {
    const scope = this.getScope();
    const item = this.selectedOpening();
    const decision = this.reviewDecision();
    const remarks = this.reviewForm.getRawValue().remarks.trim();
    if (!scope || !item || this.busy() || item.companyId !== scope.companyId ||
        !this.mayReview(item, decision)) return;
    this.reviewForm.markAllAsTouched();
    if (this.reviewForm.invalid || (decision === this.Status.Rejected && !remarks)) {
      this.notificationService.warning('Enter a rejection reason (maximum 1,000 characters).');
      return;
    }
    this.run(scope, this.ledgerService.reviewOpeningBalance(scope.companyId, item.id, {
      decision, remarks: remarks || null, rowVersion: item.rowVersion
    }), result => {
      if (result.id !== item.id || result.companyId !== scope.companyId || result.status !== decision) {
        this.notificationService.error('Unable to verify the decision. Refresh the opening balance history.');
        return;
      }
      this.notificationService.success(decision === this.Status.Posted
        ? 'Opening balance approved and posted to the supplier ledger.' : 'Opening balance rejected.');
      this.selectedOpening.set(null);
      this.activeView.set('opening-balances');
      this.loadOpeningBalances();
    }, true);
  }

  cancelForm(): void {
    if (this.saving()) return;
    if (this.activeView() === 'create') {
      this.lastSubmission = null;
      this.showDetails();
    } else {
      this.selectedOpening.set(null);
      this.activeView.set('opening-balances');
      this.loadOpeningBalances();
    }
  }

  refresh(): void {
    if (this.busy()) return;
    switch (this.activeView()) {
      case 'directory': this.loadSuppliers(this.supplierPage()?.pageNumber ?? 1); break;
      case 'details': this.loadLedger(this.ledger()?.pageNumber ?? 1, !this.companyCurrency()); break;
      case 'opening-balances': this.loadOpeningBalances(this.openingPage()?.pageNumber ?? 1); break;
    }
  }

  changePageSize(value: string): void {
    const size = Number(value);
    if (![20, 50, 100].includes(size) || this.busy()) return;
    this.pageSize.set(size);
    if (this.activeView() === 'directory') this.loadSuppliers();
    else if (this.activeView() === 'details') this.loadLedger();
    else if (this.activeView() === 'opening-balances') this.loadOpeningBalances();
  }

  entryTypeLabel(type: SupplierLedgerEntryType): string {
    switch (type) {
      case SupplierLedgerEntryType.OpeningBalance: return 'Opening balance';
      case SupplierLedgerEntryType.PurchaseInvoice: return 'Purchase invoice';
      case SupplierLedgerEntryType.SupplierPayment: return 'Supplier payment';
      case SupplierLedgerEntryType.PurchaseReturn: return 'Purchase return';
      case SupplierLedgerEntryType.Reversal: return 'Reversal';
      default: return 'Transaction';
    }
  }

  supplierStatus(item: SupplierLedgerSupplier): string {
    if (!item.isActive) return 'Inactive';
    switch (item.approvalStatus) {
      case SupplierApprovalStatus.Approved: return 'Approved';
      case SupplierApprovalStatus.Pending: return 'Pending approval';
      case SupplierApprovalStatus.Rejected: return 'Rejected';
      default: return 'Not submitted';
    }
  }

  openingStatusLabel(status: SupplierLedgerOpeningBalanceStatus): string {
    return status === this.Status.Posted ? 'Posted' : status === this.Status.Rejected ? 'Rejected' : 'Pending approval';
  }

  // Guards and request lifetime
  private getScope(): RequestScope | null {
    const scope = this.scope;
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
    return this.scope === scope && this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration && this.auth.hasSessionIdentity() &&
      this.workspaceContext.isInitialized() && this.permissionStatus() === 'ready' &&
      this.canView() && this.permissionSignature() === scope.permissions;
  }

  private run<T>(scope: RequestScope, operation: Observable<T>, next: (result: T) => void, write = false): void {
    this.cancelRequest();
    const version = this.requestVersion;
    this.loading.set(!write);
    this.saving.set(write);
    this.loadFailed.set(false);
    const current = () => this.requestVersion === version && this.isCurrentScope(scope);
    this.request = operation.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (current()) { this.loading.set(false); this.saving.set(false); }
    })).subscribe({
      next: result => {
        if (!current()) return;
        this.loading.set(false);
        this.saving.set(false);
        next(result);
      },
      error: (error: HttpErrorResponse) => {
        if (!current()) return;
        if (!write) this.loadFailed.set(true);
        const message = this.errorMessage(error);
        this.notificationService.error(message, { title: write ? 'Opening balance' : 'Supplier ledger' });
        if (write && (error.status === 0 || error.status >= 500)) {
          this.notificationService.info('The result could not be confirmed. Check opening balance history before creating another request.');
        }
      }
    });
  }

  private newSubmissionKey(): string {
    // Also supports intranet HTTP installations where randomUUID is unavailable.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  private cancelRequest(): void {
    this.requestVersion++;
    this.request?.unsubscribe();
    this.request = null;
    this.loading.set(false);
    this.saving.set(false);
  }

  private resetWorkspace(): void {
    this.scope = null;
    this.cancelRequest();
    this.activeView.set('directory');
    this.search.set('');
    this.appliedSearch = '';
    this.supplierPage.set(null);
    this.selectedSupplier.set(null);
    this.ledger.set(null);
    this.companyCurrency.set('');
    this.businessDate.set('');
    this.openingPage.set(null);
    this.openingSupplierId.set(null);
    this.openingStatus.set(null);
    this.selectedOpening.set(null);
    this.lastSubmission = null;
    this.loadFailed.set(false);
    this.ledgerFilters.reset();
    this.openingForm.reset();
    this.reviewForm.reset();
    this.appliedLedgerQuery = { pageNumber: 1, pageSize: this.pageSize() };
  }

  private errorMessage(error: HttpErrorResponse): string {
    if (error.error?.code === 'session_refreshed_retry') return 'Your session has been refreshed. Review and try again.';
    if (error.error?.code === 'session_refresh_unavailable') return 'Unable to refresh your session. Check your connection and try again.';
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.status === 401) return 'Your session could not be authorized. Sign in again if needed.';
    if (error.status === 403) return 'You do not have permission for this action.';
    if ([400, 404, 409].includes(error.status) && typeof error.error?.message === 'string') return error.error.message;
    return 'Unable to complete the request. Refresh and try again.';
  }
}