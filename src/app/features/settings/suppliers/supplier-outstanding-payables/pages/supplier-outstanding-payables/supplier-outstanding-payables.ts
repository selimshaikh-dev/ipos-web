import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, finalize } from 'rxjs';

import {
  SupplierBalanceType, SupplierOutstandingPayablesData, SupplierOutstandingPayablesQuery,
  SupplierPayablesSortBy, SupplierPayablesSortDirection
} from '../../models/supplier-outstanding-payables.model';
import { SupplierOutstandingPayablesService } from '../../service/supplier-outstanding-payables.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
}

@Component({
  selector: 'app-supplier-outstanding-payables',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe],
  templateUrl: './supplier-outstanding-payables.html',
  styleUrl: './supplier-outstanding-payables.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierOutstandingPayables {
  private readonly formBuilder = inject(FormBuilder);
  private readonly payablesService = inject(SupplierOutstandingPayablesService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly companyId = this.workspaceContext.companyId;
  readonly permissionStatus = this.permissionService.companyStatus;
  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierOutstandingPayables.view));

  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly report = signal<SupplierOutstandingPayablesData | null>(null);
  readonly businessDate = signal('');
  readonly currencies = signal<string[]>([]);
  readonly pageSize = signal(20);
  readonly filters = this.formBuilder.nonNullable.group({
    search: '',
    asOfDate: '',
    currencyCode: '',
    balanceType: this.formBuilder.nonNullable.control<SupplierBalanceType>('payable'),
    sortBy: this.formBuilder.nonNullable.control<SupplierPayablesSortBy>('balance'),
    sortDirection: this.formBuilder.nonNullable.control<SupplierPayablesSortDirection>('desc')
  });

  private scope: RequestScope | null = null;
  private request: Subscription | null = null;
  private requestVersion = 0;
  private appliedQuery = this.defaultQuery();

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const generation = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.hasSessionIdentity();
      const status = this.permissionStatus();
      const allowed = this.canView();

      untracked(() => {
        this.resetWorkspace();
        if (initialized && authenticated && status === 'ready' && allowed &&
            typeof companyId === 'number' && Number.isSafeInteger(companyId) && companyId > 0) {
          this.scope = { companyId, sessionGeneration: generation };
          this.load();
        }
      });
    });
    this.destroyRef.onDestroy(() => {
      this.scope = null;
      this.cancelRequest();
    });
  }

  applyFilters(): void {
    if (this.loading() || !this.getScope()) return;
    const values = this.filters.getRawValue();
    if (values.search.trim().length > 150) {
      this.notificationService.warning('Search cannot exceed 150 characters.');
      return;
    }
    if (!values.asOfDate || values.asOfDate < '0001-01-02' ||
        values.asOfDate > this.businessDate() || !/^\d{4}-\d{2}-\d{2}$/.test(values.asOfDate)) {
      this.notificationService.warning('Select a valid date on or before the company business date.');
      return;
    }
    if (!this.currencies().includes(values.currencyCode)) {
      this.notificationService.warning('Select an available currency.');
      return;
    }
    this.appliedQuery = { ...values, search: values.search.trim(), pageNumber: 1, pageSize: this.pageSize() };
    this.load();
  }

  clearFilters(): void {
    if (this.loading() || !this.getScope()) return;
    this.filters.reset();
    this.appliedQuery = this.defaultQuery();
    this.load();
  }

  refresh(): void {
    if (!this.loading()) this.load();
  }

  changePage(pageNumber: number): void {
    const report = this.report();
    if (this.loading() || !report || pageNumber < 1 || pageNumber > report.totalPages) return;
    this.appliedQuery = { ...this.appliedQuery, pageNumber };
    this.load();
  }

  previousPage(): void {
    const report = this.report();
    if (this.loading() || !report || report.pageNumber <= 1) return;
    this.appliedQuery = { ...this.appliedQuery,
      pageNumber: Math.max(1, Math.min(report.pageNumber - 1, report.totalPages)) };
    this.load();
  }

  changePageSize(value: string): void {
    const size = Number(value);
    if (this.loading() || ![20, 50, 100].includes(size)) return;
    this.pageSize.set(size);
    this.appliedQuery = { ...this.appliedQuery, pageNumber: 1, pageSize: size };
    this.load();
  }

  absoluteBalance(balance: number): number {
    return Math.abs(balance);
  }

  private load(): void {
    const scope = this.getScope();
    if (!scope) return;

    this.cancelRequest();
    const version = this.requestVersion;
    const query = { ...this.appliedQuery };
    this.report.set(null);
    this.loadFailed.set(false);
    this.loading.set(true);
    this.filters.disable({ emitEvent: false });

    const current = () => version === this.requestVersion && this.isCurrentScope(scope);
    this.request = this.payablesService.getOutstandingPayables(scope.companyId, query)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
        if (current()) {
          this.loading.set(false);
          this.filters.enable({ emitEvent: false });
        }
      })).subscribe({
        next: result => {
          if (!current()) return;
          this.businessDate.set(result.businessDate);
          this.currencies.set(result.availableCurrencies);
          // Keep the report date and currency stable while moving between pages.
          this.appliedQuery = {
            ...query, asOfDate: result.asOfDate, currencyCode: result.currencyCode,
            pageNumber: result.pageNumber, pageSize: result.pageSize
          };
          this.filters.reset({
            search: query.search, asOfDate: result.asOfDate, currencyCode: result.currencyCode,
            balanceType: query.balanceType, sortBy: query.sortBy, sortDirection: query.sortDirection
          }, { emitEvent: false });
          this.report.set(result);
        },
        error: (error: HttpErrorResponse) => {
          if (!current()) return;
          this.loadFailed.set(true);
          this.notificationService.error(this.errorMessage(error), { title: 'Outstanding payables' });
        }
      });
  }

  private defaultQuery(): SupplierOutstandingPayablesQuery {
    return { search: '', balanceType: 'payable', sortBy: 'balance',
      sortDirection: 'desc', pageNumber: 1, pageSize: this.pageSize() };
  }

  private getScope(): RequestScope | null {
    const scope = this.scope;
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
    return this.scope === scope && this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration && this.auth.hasSessionIdentity() &&
      this.workspaceContext.isInitialized() && this.permissionStatus() === 'ready' && this.canView();
  }

  private cancelRequest(): void {
    this.requestVersion++;
    this.request?.unsubscribe();
    this.request = null;
    this.loading.set(false);
  }

  private resetWorkspace(): void {
    this.scope = null;
    this.cancelRequest();
    this.report.set(null);
    this.loadFailed.set(false);
    this.businessDate.set('');
    this.currencies.set([]);
    this.pageSize.set(20);
    this.filters.enable({ emitEvent: false });
    this.filters.reset();
    this.appliedQuery = this.defaultQuery();
  }

  private errorMessage(error: HttpErrorResponse): string {
    if (error.error?.code === 'session_refreshed_retry') return 'Your session has been refreshed. Review and try again.';
    if (error.error?.code === 'session_refresh_unavailable') return 'Unable to refresh your session. Check your connection and try again.';
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.status === 401) return 'Your session could not be authorized. Sign in again if needed.';
    if (error.status === 403) return 'You do not have permission to view outstanding payables.';
    if ([400, 404, 409].includes(error.status) && typeof error.error?.message === 'string') return error.error.message;
    return 'Unable to load outstanding balances. Refresh and try again.';
  }
}