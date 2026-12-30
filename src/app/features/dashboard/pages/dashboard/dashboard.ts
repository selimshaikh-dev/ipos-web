import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { catchError, forkJoin, map, Observable, of } from 'rxjs';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../../core/auth/services/auth.service';
import { EffectivePermissionService } from '../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../core/authorization/permission-registry';
import { WorkspaceContextService } from '../../../../core/workspace/services/workspace-context.service';

import { NotificationService } from '../../../../core/notifications/notification.service';
import { ProductService } from '../../../settings/catalog/products/service/product.service';
import { SupplierService } from '../../../settings/suppliers/supplier-directory/service/supplier.service';
import { SupplierApprovalService } from '../../../settings/suppliers/supplier-approvals/service/supplier-approval.service';
import { SupplierApprovalStatus } from '../../../settings/suppliers/supplier-directory/models/supplier.model';
import { BranchService } from '../../../settings/organization/branch-management/services/branch.service';

interface DashboardMetric<T> {
  readonly value: T | null;
  readonly failed: boolean;
}

interface PendingSupplier {
  readonly id: number;
  readonly name: string;
  readonly code: string;
}

interface DashboardOverview {
  readonly products: DashboardMetric<number>;
  readonly suppliers: DashboardMetric<number>;
  readonly approvals: DashboardMetric<{ total: number; items: readonly PendingSupplier[] }>;
  readonly approved: DashboardMetric<number>;
  readonly rejected: DashboardMetric<number>;
  readonly notSubmitted: DashboardMetric<number>;
  readonly branches: DashboardMetric<{ active: number; inactive: number }>;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, DecimalPipe],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Dashboard {

  private readonly authService = inject(AuthService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);

  private readonly productService = inject(ProductService);
  private readonly supplierService = inject(SupplierService);
  private readonly supplierApprovalService = inject(SupplierApprovalService);
  private readonly branchService = inject(BranchService);
  private readonly notificationService = inject(NotificationService);

  readonly companyName = this.workspaceContext.companyDisplayName;
  readonly companyId = this.workspaceContext.companyId;
  readonly permissionStatus = this.permissionService.companyStatus;

  get userName(): string {
    return this.authService.getCurrentUser()?.fullName?.trim() || 'there';
  }

  get greeting(): string {
    const hour = new Date().getHours();

    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  readonly currentDate = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  private readonly overviewState = signal<{
    companyId: number;
    sessionGeneration: number;
    data: DashboardOverview;
  } | null>(null);
  private readonly refreshVersion = signal(0);
  readonly isLoadingOverview = signal(false);
  readonly overview = computed(() => {
    const state = this.overviewState();
    return this.authService.isAuthenticated() && this.permissionStatus() === 'ready' &&
      state !== null && state.companyId === this.companyId() &&
      state.sessionGeneration === this.authService.sessionGenerationSignal()
      ? state.data : null;
  });

  readonly canViewProducts = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.products.view));
  readonly canViewSuppliers = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.view));
  readonly canViewApprovals = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.view));
  readonly canViewBranches = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.branches.view));

  readonly hasOverviewMetrics = computed(() =>
    this.canViewProducts() || this.canViewSuppliers() || this.canViewBranches());

  readonly overviewTitle = computed(() =>
    this.canViewApprovals() && !this.hasOverviewMetrics() ? 'Supplier Approvals' : 'Business Overview');

  readonly activeBranchRatio = computed(() => {
    const branches = this.overview()?.branches.value;
    if (!branches || branches.active + branches.inactive === 0) return 0;
    return branches.active / (branches.active + branches.inactive) * 100;
  });

  constructor() {
    effect(onCleanup => {
      const companyId = this.companyId();
      const sessionGeneration = this.authService.sessionGenerationSignal();
      const ready = this.permissionStatus() === 'ready';
      const authenticated = this.authService.isAuthenticated();
      const products = this.canViewProducts();
      const suppliers = this.canViewSuppliers();
      const approvals = this.canViewApprovals();
      const branches = this.canViewBranches();
      this.refreshVersion();

      untracked(() => {
        this.overviewState.set(null);
        this.isLoadingOverview.set(false);
        if (!authenticated || !ready || companyId === null || companyId <= 0) return;

        this.isLoadingOverview.set(true);

        const subscription = forkJoin({
          products: this.readMetric(products ? this.productService.getProducts(companyId, {
            isActive: true, pageNumber: 1, pageSize: 1
          }).pipe(map(result => result.totalCount)) : null),
          suppliers: this.readMetric(suppliers ? this.supplierService.getSuppliers(companyId, {
            isActive: true, pageNumber: 1, pageSize: 1
          }).pipe(map(result => result.totalCount)) : null),
          approvals: this.readMetric(approvals ? this.supplierApprovalService.getSupplierApprovals(companyId, {
            approvalStatus: SupplierApprovalStatus.Pending, isActive: true,
            includeInactive: false, pageNumber: 1, pageSize: 5
          }).pipe(map(result => ({
            total: result.totalCount,
            items: result.items.map(item => ({
              id: item.supplier.id,
              name: item.supplier.name,
              code: item.supplier.code
            }))
          }))) : null),
          approved: this.readMetric(approvals ? this.getApprovalCount(companyId, SupplierApprovalStatus.Approved) : null),
          rejected: this.readMetric(approvals ? this.getApprovalCount(companyId, SupplierApprovalStatus.Rejected) : null),
          notSubmitted: this.readMetric(approvals ? this.getApprovalCount(companyId, SupplierApprovalStatus.NotSubmitted) : null),
          branches: this.readMetric(branches ? this.branchService.getBranches(companyId).pipe(
            map(result => ({
              active: result.filter(branch => branch.isActive).length,
              inactive: result.filter(branch => !branch.isActive).length
            }))
          ) : null)
        }).subscribe(data => {
          if (this.companyId() !== companyId ||
              this.authService.sessionGenerationSignal() !== sessionGeneration ||
              !this.authService.isAuthenticated() ||
              this.permissionStatus() !== 'ready' ||
              products !== this.canViewProducts() ||
              suppliers !== this.canViewSuppliers() ||
              approvals !== this.canViewApprovals() ||
              branches !== this.canViewBranches()) return;
          this.overviewState.set({ companyId, sessionGeneration, data });
          this.isLoadingOverview.set(false);
          if (Object.values(data).some(metric => metric.failed)) {
            this.notificationService.warning('Some dashboard information could not be loaded. Refresh to try again.');
          }
        });

        onCleanup(() => subscription.unsubscribe());
      });
    });
  }

  refreshOverview(): void {
    this.refreshVersion.update(version => version + 1);
  }

  private getApprovalCount(
    companyId: number,
    status: SupplierApprovalStatus
  ): Observable<number> {
    return this.supplierApprovalService.getSupplierApprovals(companyId, {
      approvalStatus: status,
      isActive: true,
      includeInactive: false,
      pageNumber: 1,
      pageSize: 1
    }).pipe(map(result => result.totalCount));
  }

  private readMetric<T>(request: Observable<T> | null): Observable<DashboardMetric<T>> {
    if (!request) return of({ value: null, failed: false });
    return request.pipe(
      map(value => ({ value, failed: false })),
      catchError(() => of({ value: null, failed: true }))
    );
  }
}