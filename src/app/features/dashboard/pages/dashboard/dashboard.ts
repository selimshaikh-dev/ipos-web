import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../../../../core/auth/services/auth.service';
import { EffectivePermissionService } from '../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../core/authorization/permission-registry';
import { WorkspaceContextService } from '../../../../core/workspace/services/workspace-context.service';
import { NotificationService } from '../../../../core/notifications/notification.service';
import { BranchDashboardOperations } from '../../../branch/pages/branch-dashboard/components/branch-dashboard-operations/branch-dashboard-operations';
import { DashboardOverview, DashboardScope } from '../../models/dashboard.model';
import { DashboardService } from '../../service/dashboard.service';

interface DashboardRequest {
  readonly key: string;
  readonly companyId: number;
  readonly branchId: number | null;
  readonly scope: DashboardScope;
}

interface DashboardState {
  readonly key: string;
  readonly status: 'loading' | 'ready' | 'error';
  readonly data: DashboardOverview | null;
}

interface StatusItem {
  readonly label: string;
  readonly count: number;
  readonly tone: 'neutral' | 'warning' | 'success' | 'danger' | 'primary';
}

interface SummarySection {
  readonly key: string;
  readonly title: string;
  readonly total: number;
  readonly route: string;
  readonly icon: string;
  readonly items: readonly StatusItem[];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, DatePipe, DecimalPipe, BranchDashboardOperations],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Dashboard {
  private readonly auth = inject(AuthService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly permissions = inject(EffectivePermissionService);
  private readonly notifications = inject(NotificationService);
  private readonly dashboardService = inject(DashboardService);
  private readonly router = inject(Router);

  // The company route uses the default. The branch route explicitly selects branch.
  readonly scope = input<DashboardScope>('company');
  readonly companyName = this.workspace.companyDisplayName;
  readonly branchName = this.workspace.branchDisplayName;
  readonly companyId = this.workspace.companyId;
  readonly isBranch = computed(() => this.scope() === 'branch');
  readonly permissionStatus = computed(() =>
    this.isBranch() ? this.permissions.branchStatus() : this.permissions.companyStatus());
  readonly currentDate = new Date();
  readonly userName = computed(() => {
    this.auth.sessionGenerationSignal();
    return this.auth.getCurrentUser()?.fullName?.trim() || 'there';
  });
  readonly greeting = computed(() => {
    const hour = this.currentDate.getHours();
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  });

  readonly can = computed(() => {
    const scope = this.scope();
    const has = (code: Parameters<EffectivePermissionService['hasPermission']>[0]) =>
      this.permissions.hasPermission(code, scope);
    return {
      products: scope === 'company' && has(PermissionCodes.products.view),
      suppliers: scope === 'company' && has(PermissionCodes.supplierDirectory.view),
      branches: scope === 'company' && has(PermissionCodes.branches.view),
      supplierApprovals: scope === 'company' && has(PermissionCodes.supplierApprovals.view),
      supplierReview: scope === 'company' && (has(PermissionCodes.supplierApprovals.approve) ||
        has(PermissionCodes.supplierApprovals.reject)),
      warehouses: scope === 'branch' && has(PermissionCodes.warehouses.view),
      counters: scope === 'branch' && has(PermissionCodes.posCounters.view),
      requisitions: has(PermissionCodes.purchaseRequisitions.view),
      requisitionReview: has(PermissionCodes.purchaseRequisitions.approve) ||
        has(PermissionCodes.purchaseRequisitions.reject),
      rfqs: has(PermissionCodes.requestsForQuotation.view)
    };
  });

  readonly requisitionRoute = computed(() => this.isBranch()
    ? '/branch/purchases/purchase-requisitions' : '/purchases/purchase-requisitions');
  readonly rfqRoute = computed(() => this.isBranch()
    ? '/branch/purchases/requests-for-quotation' : '/purchases/requests-for-quotation');

  private readonly refreshVersion = signal(0);
  private readonly state = signal<DashboardState | null>(null);
  private readonly request = computed<DashboardRequest | null>(() => {
    const companyId = this.workspace.companyId();
    const scope = this.scope();
    const branchId = scope === 'branch' ? this.workspace.branchId() : null;
    const generation = this.auth.sessionGenerationSignal();
    const version = this.refreshVersion();
    const access = this.can();
    const branchContext = this.workspace.branchId();
    const roles = scope === 'branch' ? this.permissions.branchRoleNames() : this.permissions.companyRoleNames();
    if (!this.auth.isAuthenticated() || !this.workspace.isInitialized() ||
        this.permissionStatus() !== 'ready' || companyId === null || companyId <= 0 ||
        (scope === 'branch' && (branchId === null || branchId <= 0))) return null;
    return {
      companyId, branchId, scope,
      key: JSON.stringify([companyId, branchId, branchContext, generation, version, scope, access, roles])
    };
  });

  readonly visibleState = computed(() => {
    const request = this.request();
    const state = this.state();
    return request && state?.key === request.key ? state : null;
  });
  readonly overview = computed(() => this.visibleState()?.data ?? null);
  readonly loading = computed(() =>
    this.permissionStatus() === 'loading' || this.permissionStatus() === 'idle' ||
    (!!this.request() && (!this.visibleState() || this.visibleState()?.status === 'loading')));
  readonly failed = computed(() => this.permissionStatus() === 'error' ||
    this.visibleState()?.status === 'error');

  readonly companyMetrics = computed(() => {
    const data = this.overview()?.companyMetrics;
    const can = this.can();
    return {
      products: can.products ? data?.activeProducts ?? null : null,
      suppliers: can.suppliers ? data?.activeSuppliers ?? null : null,
      branches: can.branches ? data?.branches ?? null : null
    };
  });
  readonly branchMetrics = computed(() => {
    const data = this.overview()?.branchMetrics;
    const can = this.can();
    return {
      warehouses: can.warehouses ? data?.warehouses ?? null : null,
      posCounters: can.counters ? data?.posCounters ?? null : null
    };
  });

  readonly supplierQueue = computed(() => this.can().supplierApprovals && this.can().supplierReview
    ? this.overview()?.supplierApprovals?.reviewQueue ?? null : null);
  readonly requisitionQueue = computed(() => this.can().requisitions && this.can().requisitionReview
    ? this.overview()?.purchaseRequisitions?.reviewQueue ?? null : null);
  readonly hasReviewQueues = computed(() => this.supplierQueue() !== null || this.requisitionQueue() !== null);

  readonly summaries = computed<readonly SummarySection[]>(() => {
    const data = this.overview();
    const can = this.can();
    const result: SummarySection[] = [];
    const r = can.requisitions ? data?.purchaseRequisitions : null;
    if (r) result.push(this.summary('requisitions', 'Purchase requisitions', 'assignment', this.requisitionRoute(), [
      { label: 'Draft', count: r.draft, tone: 'neutral' },
      { label: 'Pending approval', count: r.pendingApproval, tone: 'warning' },
      { label: 'Approved', count: r.approved, tone: 'success' },
      { label: 'Rejected', count: r.rejected, tone: 'danger' },
      { label: 'Cancelled', count: r.cancelled, tone: 'neutral' }
    ]));
    const f = can.rfqs ? data?.requestsForQuotation : null;
    if (f) result.push(this.summary('rfqs', 'Requests for quotation', 'request_quote', this.rfqRoute(), [
      { label: 'Draft', count: f.draft, tone: 'neutral' },
      { label: 'Issued', count: f.issued, tone: 'primary' },
      { label: 'Closed', count: f.closed, tone: 'success' },
      { label: 'Cancelled', count: f.cancelled, tone: 'neutral' }
    ]));
    const s = can.supplierApprovals ? data?.supplierApprovals : null;
    if (s) result.push(this.summary('suppliers', 'Supplier approvals', 'verified_user',
      '/settings/suppliers/supplier-approvals', [
        { label: 'Not submitted', count: s.notSubmitted, tone: 'neutral' },
        { label: 'Pending approval', count: s.pending, tone: 'warning' },
        { label: 'Approved', count: s.approved, tone: 'success' },
        { label: 'Rejected', count: s.rejected, tone: 'danger' }
      ]));
    return result;
  });

  readonly hasCompanyMetrics = computed(() => {
    const m = this.companyMetrics();
    return m.products !== null || m.suppliers !== null || m.branches !== null;
  });
  readonly hasBranchMetrics = computed(() => {
    const m = this.branchMetrics();
    return m.warehouses !== null || m.posCounters !== null;
  });
  readonly hasContent = computed(() =>
    this.hasCompanyMetrics() || this.hasBranchMetrics() || this.summaries().length > 0);
  readonly accessible = computed(() => !this.isBranch() ? this.overview()?.accessibleBranches ?? null : null);
  readonly availableBranches = computed(() => {
    const approved = this.workspace.branchOptions();
    return (this.accessible()?.items ?? []).filter(x => approved.some(branch => branch.id === x.id));
  });
  readonly canEnterBranch = computed(() => this.workspace.branchOptions().length > 0);

  constructor() {
    effect(onCleanup => {
      const request = this.request();
      untracked(() => {
        this.state.set(null);
        if (!request) return;
        this.state.set({ key: request.key, status: 'loading', data: null });
        const subscription = this.dashboardService.getOverview(request.companyId, request.branchId)
          .subscribe({
            next: data => {
              if (this.request()?.key !== request.key) return;
              if (!data || data.companyId !== request.companyId || data.branchId !== request.branchId ||
                  data.scope !== request.scope || !Array.isArray(data.roleNames) ||
                  !Number.isFinite(Date.parse(data.generatedAtUtc))) {
                this.fail(request, 'The dashboard response could not be verified.');
                return;
              }
              this.state.set({ key: request.key, status: 'ready', data });
            },
            error: () => this.fail(request, 'Dashboard information could not be loaded. Please try again.')
          });
        onCleanup(() => subscription.unsubscribe());
      });
    });
  }

  refreshOverview(): void {
    this.permissions.refresh();
    this.refreshVersion.update(x => x + 1);
  }

  openBranch(branchId: number): void {
    if (!this.availableBranches().some(branch => branch.id === branchId) ||
        !this.workspace.selectBranch(branchId)) {
      this.notifications.warning('This branch is no longer available.');
      return;
    }
    void this.router.navigateByUrl('/branch/dashboard');
  }

  private fail(request: DashboardRequest, message: string): void {
    if (this.request()?.key !== request.key) return;
    this.state.set({ key: request.key, status: 'error', data: null });
    this.notifications.error(message);
  }

  private summary(key: string, title: string, icon: string, route: string,
                  items: readonly StatusItem[]): SummarySection {
    return { key, title, icon, route, items, total: items.reduce((total, item) => total + item.count, 0) };
  }
}