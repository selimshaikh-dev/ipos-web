
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal
} from '@angular/core';

import { Router } from '@angular/router';

import {
  takeUntilDestroyed
} from '@angular/core/rxjs-interop';

import {
  AuthService
} from '../../core/auth/services/auth.service';

import {
  WorkspaceOptionsService
} from '../../core/workspace/services/workspace-options.service';

import {
  WorkspaceContextService
} from '../../core/workspace/services/workspace-context.service';

import type {
  WorkspaceCompanyOption
} from '../../core/workspace/models/workspace-options.model';


// ============================================================
// iPOS | PLATFORM DASHBOARD
// Clean Premium Corporate Edition
// ============================================================

type WorkspaceFilter =
  | 'all'
  | 'with-branches'
  | 'without-branches';

type WorkspaceSort =
  | 'name-asc'
  | 'name-desc'
  | 'branches-desc'
  | 'branches-asc';

type WorkspaceView = 'grid' | 'list';

type CompanyTone =
  | 'blue'
  | 'purple'
  | 'teal'
  | 'green';

interface PlatformMetric {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly description: string;
  readonly icon: string;
  readonly tone: CompanyTone;
}

@Component({
  selector: 'app-platform-dashboard',
  standalone: true,
  templateUrl: './platform-dashboard.html',
  styleUrl: './platform-dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PlatformDashboard {

  // ==========================================================
  // APPLICATION SERVICES
  // ==========================================================

  private readonly api =
    inject(WorkspaceOptionsService);

  private readonly workspace =
    inject(WorkspaceContextService);

  private readonly authService =
    inject(AuthService);

  private readonly router =
    inject(Router);

  private readonly destroyRef =
    inject(DestroyRef);


  // ==========================================================
  // SESSION AND REQUEST VALIDATION
  // ==========================================================

  private requestVersion = 0;

  private loadedUserId: string | null = null;

  private loadedSessionGeneration: number | null = null;

  private destroyed = false;


  // ==========================================================
  // CONFIGURATION
  // ==========================================================

  readonly companyManagementRoute =
    '/settings/organization/company-management';

  readonly maximumSearchLength = 200;

  readonly pageSize = 12;

  private readonly numberFormatter =
    new Intl.NumberFormat('en-BD', {
      maximumFractionDigits: 0
    });

  private readonly timeFormatter =
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Dhaka'
    });


  // ==========================================================
  // REACTIVE STATE
  // ==========================================================

  readonly companies =
    signal<readonly WorkspaceCompanyOption[]>([]);

  readonly loading = signal(true);

  readonly failed = signal(false);

  readonly navigationFailed = signal(false);

  readonly enteringCompanyId =
    signal<number | null>(null);

  readonly lastLoadedAt =
    signal<Date | null>(null);

  readonly searchTerm = signal('');

  readonly workspaceFilter =
    signal<WorkspaceFilter>('all');

  readonly workspaceSort =
    signal<WorkspaceSort>('name-asc');

  readonly workspaceView =
    signal<WorkspaceView>('grid');

  readonly page = signal(1);


  // ==========================================================
  // REAL AUTHORIZED WORKSPACE METRICS
  // ==========================================================

  readonly ready = computed(
    () => !this.loading() && !this.failed()
  );

  readonly companyCount = computed(
    () => this.companies().length
  );

  readonly branchCount = computed(
    () => this.companies().reduce(
      (total, company) =>
        total + company.branches.length,
      0
    )
  );

  readonly companiesWithBranchCount = computed(
    () => this.companies().filter(
      company => company.branches.length > 0
    ).length
  );

  readonly metrics = computed<readonly PlatformMetric[]>(
    () => {

      const display = (value: number): string =>
        this.ready()
          ? this.formatNumber(value)
          : '—';

      return [
        {
          key: 'companies',
          label: 'Authorized Companies',
          value: display(this.companyCount()),
          description: 'Available company workspaces',
          icon: 'corporate_fare',
          tone: 'blue'
        },
        {
          key: 'branches',
          label: 'Authorized Branches',
          value: display(this.branchCount()),
          description: 'Available branch workspaces',
          icon: 'account_tree',
          tone: 'purple'
        },
        {
          key: 'branch-access',
          label: 'Companies with Branch Access',
          value: display(this.companiesWithBranchCount()),
          description: 'Companies with authorized branches',
          icon: 'storefront',
          tone: 'teal'
        }
      ];

    }
  );

  readonly lastLoadedLabel = computed(
    () => {
      const value = this.lastLoadedAt();

      return value
        ? this.timeFormatter.format(value)
        : 'Not yet retrieved';
    }
  );


  // ==========================================================
  // WORKSPACE DIRECTORY
  // ==========================================================

  readonly filteredCompanies = computed(
    () => {

      const query = this.normalizeSearch(
        this.searchTerm()
      );

      const filter = this.workspaceFilter();

      const sort = this.workspaceSort();

      let result = [...this.companies()];

      if (filter === 'with-branches') {

        result = result.filter(
          company => company.branches.length > 0
        );

      } else if (filter === 'without-branches') {

        result = result.filter(
          company => company.branches.length === 0
        );

      }

      if (query) {

        result = result.filter(
          company =>
            this.normalizeSearch(company.name)
              .includes(query) ||
            this.normalizeSearch(company.code)
              .includes(query)
        );

      }

      result.sort((first, second) => {

        const nameOrder = first.name.localeCompare(
          second.name,
          'en',
          {
            sensitivity: 'base',
            numeric: true
          }
        );

        switch (sort) {

          case 'name-desc':
            return -nameOrder || first.id - second.id;

          case 'branches-desc':
            return (
              second.branches.length -
              first.branches.length
            ) || nameOrder || first.id - second.id;

          case 'branches-asc':
            return (
              first.branches.length -
              second.branches.length
            ) || nameOrder || first.id - second.id;

          default:
            return nameOrder || first.id - second.id;

        }

      });

      return result;

    }
  );

  readonly filteredCount = computed(
    () => this.filteredCompanies().length
  );

  readonly hasFilters = computed(
    () =>
      this.searchTerm().trim().length > 0 ||
      this.workspaceFilter() !== 'all' ||
      this.workspaceSort() !== 'name-asc'
  );


  // ==========================================================
  // DIRECTORY PAGINATION
  // ==========================================================

  readonly totalPages = computed(
    () => Math.max(
      1,
      Math.ceil(this.filteredCount() / this.pageSize)
    )
  );

  readonly currentPage = computed(
    () => Math.min(
      Math.max(1, this.page()),
      this.totalPages()
    )
  );

  readonly visibleCompanies = computed(
    () => {

      const start =
        (this.currentPage() - 1) * this.pageSize;

      return this.filteredCompanies().slice(
        start,
        start + this.pageSize
      );

    }
  );

  readonly resultStart = computed(
    () => this.filteredCount() === 0
      ? 0
      : (this.currentPage() - 1) * this.pageSize + 1
  );

  readonly resultEnd = computed(
    () => Math.min(
      this.currentPage() * this.pageSize,
      this.filteredCount()
    )
  );


  // ==========================================================
  // INITIALIZATION
  // ==========================================================

  constructor() {

    this.destroyRef.onDestroy(() => {

      this.destroyed = true;

      ++this.requestVersion;

    });

    this.load();

  }


  // ==========================================================
  // LOAD AUTHORIZED WORKSPACES
  // ==========================================================

  load(): void {

    if (
      this.destroyed ||
      this.enteringCompanyId() !== null
    ) {
      return;
    }

    const requestedUserId =
      this.authService.getCurrentUser()?.userId;

    const requestedGeneration =
      this.authService.getSessionGeneration();

    const version = ++this.requestVersion;

    this.clearLoadedData();

    this.loading.set(true);

    this.failed.set(false);

    this.navigationFailed.set(false);

    if (
      !requestedUserId ||
      !this.authService.isAuthenticated()
    ) {

      this.setLoadFailed();

      return;

    }

    this.api
      .getOptions()
      .pipe(
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({

        next: response => {

          if (
            this.destroyed ||
            version !== this.requestVersion
          ) {
            return;
          }

          if (
            !this.isCurrentSession(
              requestedUserId,
              requestedGeneration
            )
          ) {

            this.setLoadFailed();

            return;

          }

          this.companies.set(
            response.companies ?? []
          );

          this.loadedUserId = requestedUserId;

          this.loadedSessionGeneration =
            requestedGeneration;

          this.lastLoadedAt.set(new Date());

          this.loading.set(false);

          this.failed.set(false);

        },

        error: () => {

          if (
            this.destroyed ||
            version !== this.requestVersion
          ) {
            return;
          }

          this.setLoadFailed();

        }

      });

  }

  refresh(): void {

    if (
      this.loading() ||
      this.destroyed ||
      this.enteringCompanyId() !== null
    ) {
      return;
    }

    this.load();

  }


  // ==========================================================
  // SAFE COMPANY WORKSPACE ENTRY
  // ==========================================================

  async enterCompany(companyId: number): Promise<void> {

    if (
      !Number.isSafeInteger(companyId) ||
      companyId <= 0 ||
      this.loading() ||
      this.failed() ||
      this.destroyed ||
      this.enteringCompanyId() !== null
    ) {
      return;
    }

    const userId = this.loadedUserId;

    const generation = this.loadedSessionGeneration;

    if (
      userId === null ||
      generation === null ||
      !this.isCurrentSession(userId, generation)
    ) {

      this.setLoadFailed();

      return;

    }

    const company = this.companies().find(
      item => item.id === companyId
    );

    if (!company) {
      return;
    }

    this.navigationFailed.set(false);

    this.enteringCompanyId.set(companyId);

    try {

      // Existing workspace configuration architecture.
      this.workspace.configureCompany(company);

      const navigated =
        await this.router.navigateByUrl('/dashboard');

      if (
        !this.destroyed &&
        this.isCurrentSession(userId, generation) &&
        !navigated
      ) {

        this.navigationFailed.set(true);

      }

    } catch {

      if (
        !this.destroyed &&
        this.isCurrentSession(userId, generation)
      ) {

        this.navigationFailed.set(true);

      }

    } finally {

      if (!this.destroyed) {

        this.enteringCompanyId.set(null);

      }

    }

  }


  // ==========================================================
  // COMPANY MANAGEMENT NAVIGATION
  // ==========================================================

  async openCompanyManagement(): Promise<void> {

    if (
      this.destroyed ||
      this.enteringCompanyId() !== null ||
      !this.authService.isAuthenticated()
    ) {
      return;
    }

    const userId =
      this.authService.getCurrentUser()?.userId;

    const generation =
      this.authService.getSessionGeneration();

    if (!userId) {
      return;
    }

    this.navigationFailed.set(false);

    try {

      const navigated =
        await this.router.navigateByUrl(
          this.companyManagementRoute
        );

      if (
        !navigated &&
        !this.destroyed &&
        this.isCurrentSession(userId, generation)
      ) {

        this.navigationFailed.set(true);

      }

    } catch {

      if (
        !this.destroyed &&
        this.isCurrentSession(userId, generation)
      ) {

        this.navigationFailed.set(true);

      }

    }

  }

  dismissNavigationError(): void {

    this.navigationFailed.set(false);

  }


  // ==========================================================
  // SEARCH, FILTER AND SORT
  // ==========================================================

  updateSearch(value: string): void {

    this.searchTerm.set(
      String(value ?? '').slice(
        0,
        this.maximumSearchLength
      )
    );

    this.page.set(1);

  }

  clearSearch(): void {

    this.searchTerm.set('');

    this.page.set(1);

  }

  updateFilter(value: string): void {

    if (
      value !== 'all' &&
      value !== 'with-branches' &&
      value !== 'without-branches'
    ) {
      return;
    }

    this.workspaceFilter.set(value);

    this.page.set(1);

  }

  updateSort(value: string): void {

    switch (value) {

      case 'name-asc':
      case 'name-desc':
      case 'branches-desc':
      case 'branches-asc':

        this.workspaceSort.set(value);

        this.page.set(1);

        break;

      default:
        return;

    }

  }

  selectView(view: WorkspaceView): void {

    if (view === 'grid' || view === 'list') {

      this.workspaceView.set(view);

    }

  }

  resetFilters(): void {

    this.searchTerm.set('');

    this.workspaceFilter.set('all');

    this.workspaceSort.set('name-asc');

    this.page.set(1);

  }

  changePage(page: number): void {

    if (
      Number.isSafeInteger(page) &&
      page >= 1 &&
      page <= this.totalPages()
    ) {

      this.page.set(page);

    }

  }


  // ==========================================================
  // COMPANY PRESENTATION HELPERS
  // ==========================================================

  getCompanyInitials(name: string): string {

    const words = String(name ?? '')
      .trim()
      .split(/\s+/u)
      .filter(Boolean);

    if (words.length === 0) {
      return 'CO';
    }

    if (words.length === 1) {

      return Array.from(words[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();

    }

    return (
      Array.from(words[0])[0] +
      Array.from(words[1])[0]
    ).toUpperCase();

  }

  getCompanyTone(companyId: number): CompanyTone {

    const tones: readonly CompanyTone[] = [
      'blue',
      'purple',
      'teal',
      'green'
    ];

    const id = Number.isSafeInteger(companyId)
      ? Math.abs(companyId)
      : 0;

    return tones[id % tones.length];

  }

  getBranchLabel(count: number): string {

    if (count === 0) {
      return 'No authorized branches';
    }

    if (count === 1) {
      return '1 authorized branch';
    }

    return `${this.formatNumber(count)} authorized branches`;

  }

  formatNumber(value: number): string {

    return Number.isFinite(value)
      ? this.numberFormatter.format(value)
      : '—';

  }

  private normalizeSearch(value: string): string {

    return String(value ?? '')
      .normalize('NFKC')
      .trim()
      .toLowerCase();

  }


  // ==========================================================
  // INTERNAL SESSION AND STATE HELPERS
  // ==========================================================

  private clearLoadedData(): void {

    this.companies.set([]);

    this.lastLoadedAt.set(null);

    this.loadedUserId = null;

    this.loadedSessionGeneration = null;

    this.page.set(1);

  }

  private setLoadFailed(): void {

    this.clearLoadedData();

    this.loading.set(false);

    this.failed.set(true);

  }

  private isCurrentSession(
    requestedUserId: string,
    requestedGeneration: number
  ): boolean {

    return (
      this.authService.isAuthenticated() &&
      this.authService.getCurrentUser()?.userId ===
        requestedUserId &&
      this.authService.getSessionGeneration() ===
        requestedGeneration
    );

  }

}