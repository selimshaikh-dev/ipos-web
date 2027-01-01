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
import { Observable, Subscription } from 'rxjs';

import {
  RoleAssignment,
  RoleAssignmentListQuery,
  RoleAssignmentPagedResult,
  RoleAssignmentScope
} from '../../models/role-assignment.model';
import { RoleAssignmentService } from '../../services/role-assignment.service';
import { RoleDirectoryItem, RolePagedResult } from '../../../role-management/models/role.model';
import { RoleService } from '../../../role-management/services/role.service';
import { UserDirectoryItem, UserPagedResult } from '../../../user-management/models/user.model';
import { UserService } from '../../../user-management/services/user.service';
import { UserBranchAccess } from '../../../company-branch-access/models/company-branch-access.model';
import { CompanyBranchAccessService } from '../../../company-branch-access/services/company-branch-access.service';

import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

type RequestKey = 'directory' | 'users' | 'roles' | 'branches' | 'mutation';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

@Component({
  selector: 'app-role-assignments',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './role-assignments.html',
  styleUrl: './role-assignments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RoleAssignments {

  private readonly assignmentService = inject(RoleAssignmentService);
  private readonly userService = inject(UserService);
  private readonly roleService = inject(RoleService);
  private readonly organizationAccessService = inject(CompanyBranchAccessService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly notificationService = inject(NotificationService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace and Authorization
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;
  readonly companyName = this.workspaceContext.companyDisplayName;
  readonly permissionStatus = this.permissionService.companyStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.roles.view) &&
    this.permissionService.hasCompanyPermission(PermissionCodes.users.view));

  readonly canAssign = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.roles.assign));

  readonly canRevoke = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.roles.revoke));

  readonly canViewBranches = computed(() => this.canAssign() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.organizationAccess.view));

  private readonly permissionSignature = computed(() =>
    [this.canView(), this.canAssign(), this.canRevoke(), this.canViewBranches()].join(':'));

  private readonly currentUserId = computed(() => {
    this.auth.sessionGenerationSignal();
    const user = this.auth.getCurrentUser();

    if (!user) return null;
    if ('id' in user && typeof user.id === 'string') return user.id.toLowerCase();
    if ('userId' in user && typeof user.userId === 'string') return user.userId.toLowerCase();
    return null;
  });

  private requestScope: RequestScope | null = null;
  private readonly requests = new Map<RequestKey, Subscription>();

  // =========================================================
  // Directory
  // =========================================================

  readonly assignments = signal<RoleAssignment[]>([]);
  readonly isLoading = signal(false);
  readonly directoryError = signal(false);
  readonly searchText = signal('');
  readonly selectedScope = signal<RoleAssignmentScope>('all');
  readonly selectedStatus = signal<boolean | null>(null);
  readonly selectedRoleFilter = signal<{ id: number; name: string } | null>(null);
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly hasPreviousPage = signal(false);
  readonly hasNextPage = signal(false);

  // =========================================================
  // Assignment Editor
  // =========================================================

  readonly isAssigning = signal(false);
  readonly isSaving = signal(false);
  readonly users = signal<UserPagedResult | null>(null);
  readonly roles = signal<RolePagedResult | null>(null);
  readonly userSearch = signal('');
  readonly roleSearch = signal('');
  readonly isLoadingUsers = signal(false);
  readonly isLoadingRoles = signal(false);
  readonly selectedUser = signal<UserDirectoryItem | null>(null);
  readonly selectedRole = signal<RoleDirectoryItem | null>(null);
  readonly assignmentScope = signal<'company' | 'branch'>('company');
  readonly branches = signal<UserBranchAccess[]>([]);
  readonly isLoadingBranches = signal(false);
  readonly branchId = signal<number | null>(null);

  readonly canSave = computed(() => {
    const user = this.selectedUser();
    const role = this.selectedRole();

    if (!this.isAssigning() || !this.canAssign() || this.isSaving() ||
        !user?.isActive || !role?.isActive || role.isSystemRole || this.isOwnUser(user.id)) return false;

    return this.assignmentScope() === 'company' ||
      (this.canViewBranches() && !this.isLoadingBranches() &&
        this.branches().some(branch => branch.branchId === this.branchId()));
  });

  readonly pendingRevoke = signal<RoleAssignment | null>(null);
  private readonly revokeDialog = viewChild<ElementRef<HTMLDialogElement>>('revokeDialog');

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const authenticated = this.auth.isAuthenticated();
      const initialized = this.workspaceContext.isInitialized();
      const permissionStatus = this.permissionStatus();
      const signature = this.permissionSignature();
      const canView = this.canView();

      untracked(() => {
        this.resetWorkspace();

        if (!authenticated || !initialized || permissionStatus !== 'ready' ||
            !canView || typeof companyId !== 'number' ||
            !Number.isSafeInteger(companyId) || companyId <= 0) return;

        this.requestScope = { companyId, sessionGeneration, permissionSignature: signature };
        this.loadDirectory();
      });
    });

    effect(() => {
      const dialog = this.revokeDialog()?.nativeElement;
      const visible = this.pendingRevoke() !== null;
      if (!dialog?.isConnected) return;
      if (visible && !dialog.open) dialog.showModal();
      if (!visible && dialog.open) dialog.close();
    });

    this.destroyRef.onDestroy(() => {
      this.requestScope = null;
      this.cancelRequests();
    });
  }

  // =========================================================
  // Directory Actions
  // =========================================================

  loadDirectory(): void {
    const scope = this.getScope();
    if (!scope || this.isAssigning() || this.isSaving()) return;

    this.isLoading.set(true);
    this.directoryError.set(false);
    const query: RoleAssignmentListQuery = {
      search: this.searchText(),
      scope: this.selectedScope(),
      isActive: this.selectedStatus() ?? undefined,
      accessRoleId: this.selectedRoleFilter()?.id,
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.runRequest('directory', scope,
      this.assignmentService.getRoleAssignments(scope.companyId, query),
      result => this.applyDirectoryResult(result, scope),
      error => {
        this.assignments.set([]);
        this.totalCount.set(0);
        this.totalPages.set(0);
        this.directoryError.set(true);
        this.isLoading.set(false);
        this.notifyError(error, 'Unable to load role assignments.');
      });
  }

  private applyDirectoryResult(result: RoleAssignmentPagedResult, scope: RequestScope): void {
    if (result.items.some(item => item.companyId !== scope.companyId)) {
      this.assignments.set([]);
      this.directoryError.set(true);
      this.isLoading.set(false);
      this.notificationService.error('The assignment response could not be verified.');
      return;
    }

    if (result.totalPages > 0 && result.items.length === 0 &&
        this.pageNumber() > result.totalPages) {
      this.pageNumber.set(result.totalPages);
      this.loadDirectory();
      return;
    }

    this.assignments.set(result.items);
    this.totalCount.set(result.totalCount);
    this.totalPages.set(result.totalPages);
    this.pageNumber.set(result.pageNumber);
    this.hasPreviousPage.set(result.hasPreviousPage);
    this.hasNextPage.set(result.hasNextPage);
    this.isLoading.set(false);
  }

  search(value: string): void {
    if (this.isSaving()) return;
    this.searchText.set(value.trim().slice(0, 200));
    this.reloadFirstPage();
  }

  filterByScope(value: string): void {
    this.selectedScope.set(value === 'company' || value === 'branch' ? value : 'all');
    this.reloadFirstPage();
  }

  filterByStatus(value: string): void {
    this.selectedStatus.set(value === '' ? null : value === 'true');
    this.reloadFirstPage();
  }

  filterByRole(item: RoleAssignment): void {
    if (item.companyId !== this.getScope()?.companyId) return;
    this.selectedRoleFilter.set({ id: item.accessRoleId, name: item.roleName });
    this.reloadFirstPage();
  }

  clearRoleFilter(): void {
    this.selectedRoleFilter.set(null);
    this.reloadFirstPage();
  }

  clearFilters(): void {
    this.searchText.set('');
    this.selectedScope.set('all');
    this.selectedStatus.set(null);
    this.selectedRoleFilter.set(null);
    this.reloadFirstPage();
  }

  changePageSize(value: number): void {
    if (![10, 20, 50, 100].includes(value)) return;
    this.pageSize.set(value);
    this.reloadFirstPage();
  }

  previousPage(): void {
    if (!this.hasPreviousPage() || this.isLoading()) return;
    this.pageNumber.update(page => page - 1);
    this.loadDirectory();
  }

  nextPage(): void {
    if (!this.hasNextPage() || this.isLoading()) return;
    this.pageNumber.update(page => page + 1);
    this.loadDirectory();
  }

  private reloadFirstPage(): void {
    this.pageNumber.set(1);
    this.loadDirectory();
  }

  // =========================================================
  // Assign Role
  // =========================================================

  openAssignRole(): void {
    if (!this.getScope() || !this.canAssign() || this.isSaving()) return;
    this.cancelRequest('directory');
    this.isLoading.set(false);
    this.resetEditor();
    this.isAssigning.set(true);
    this.loadUsers('', 1);
    this.loadRoles('', 1);
  }

  closeAssignRole(): void {
    if (this.isSaving()) return;
    this.resetEditor();
    this.loadDirectory();
  }

  loadUsers(search: string, page: number): void {
    const scope = this.getScope();
    if (!scope || !this.isAssigning() || !this.canAssign() || this.isSaving()) return;
    this.userSearch.set(search.trim().slice(0, 200));
    this.isLoadingUsers.set(true);
    this.users.set(null);

    this.runRequest('users', scope, this.userService.getUsers(scope.companyId, {
      search: this.userSearch(), isActive: true, pageNumber: page, pageSize: 10
    }), result => {
      this.users.set(result);
      this.isLoadingUsers.set(false);
    }, error => {
      this.isLoadingUsers.set(false);
      this.notifyError(error, 'Unable to load users.');
    });
  }

  loadRoles(search: string, page: number): void {
    const scope = this.getScope();
    if (!scope || !this.isAssigning() || !this.canAssign() || this.isSaving()) return;
    this.roleSearch.set(search.trim().slice(0, 200));
    this.isLoadingRoles.set(true);
    this.roles.set(null);

    this.runRequest('roles', scope, this.roleService.getRoles(scope.companyId, {
      search: this.roleSearch(), isActive: true, roleType: 'custom', pageNumber: page, pageSize: 10
    }), result => {
      this.isLoadingRoles.set(false);

      // Keep server-side pagination consistent with the custom-role filter.
      if (result.items.some(role => role.isSystemRole)) {
        this.roles.set(null);
        this.selectedRole.set(null);
        this.notificationService.error('The server returned an unexpected role type. Please search again.');
        return;
      }

      this.roles.set(result);
    }, error => {
      this.isLoadingRoles.set(false);
      this.notifyError(error, 'Unable to load roles.');
    });
  }

  isOwnUser(userId: string): boolean {
    return this.currentUserId() === userId.toLowerCase();
  }

  selectUser(user: UserDirectoryItem): void {
    if (!this.getScope() || !this.canAssign() || this.isSaving() ||
        !user.isActive || this.isOwnUser(user.id) ||
        !this.users()?.items.some(item => item.id === user.id)) return;

    this.selectedUser.set(user);
    this.resetBranches();
    if (this.assignmentScope() === 'branch') this.loadBranches();
  }

  selectRole(role: RoleDirectoryItem): void {
    if (!this.getScope() || !this.canAssign() || this.isSaving() ||
        !role.isActive || role.isSystemRole || !this.roles()?.items.some(item => item.id === role.id && item.isActive && !item.isSystemRole)) return;
    this.selectedRole.set(role);
  }

  changeAssignmentScope(value: string): void {
    if (this.isSaving() || !this.canAssign()) return;
    this.resetBranches();
    this.assignmentScope.set(value === 'branch' && this.canViewBranches() ? 'branch' : 'company');
    if (this.assignmentScope() === 'branch') this.loadBranches();
  }

  private loadBranches(): void {
    const scope = this.getScope();
    const user = this.selectedUser();

    if (!scope || !user || !this.canViewBranches() ||
        this.assignmentScope() !== 'branch') return;

    this.isLoadingBranches.set(true);

    this.runRequest('branches', scope,
      this.organizationAccessService.getUserOrganizationAccess(scope.companyId, user.id),
      result => {
        this.isLoadingBranches.set(false);
        if (result.companyId !== scope.companyId ||
            result.userId.toLowerCase() !== user.id.toLowerCase() ||
            !result.isCompanyAccessActive || !result.isGlobalAccountActive) {
          this.notificationService.warning('The user does not have active company access.');
          return;
        }

        this.branches.set(result.branches.filter(branch =>
          branch.isBranchActive && branch.hasDirectAssignment && branch.isDirectAssignmentActive));
      }, error => {
        this.isLoadingBranches.set(false);
        this.notifyError(error, 'Unable to load branch access.');
      });
  }

  selectBranch(value: string): void {
    const id = Number(value);
    this.branchId.set(this.branches().some(branch => branch.branchId === id) ? id : null);
  }

  saveAssignment(): void {
    const scope = this.getScope();
    const user = this.selectedUser();
    const role = this.selectedRole();

    if (!scope || !user || !role || !this.canSave()) return;

    this.isSaving.set(true);
    this.cancelRequest('users');
    this.cancelRequest('roles');

    this.runRequest('mutation', scope, this.assignmentService.assignRole(scope.companyId, {
      userId: user.id,
      accessRoleId: role.id,
      branchId: this.assignmentScope() === 'branch' ? this.branchId() : null
    }), () => {
      this.isSaving.set(false);
      this.notificationService.success('Role assignment saved.', { title: 'Role assignments' });
      this.resetEditor();
      this.clearFilters();
    }, error => {
      this.isSaving.set(false);
      this.isLoadingUsers.set(false);
      this.isLoadingRoles.set(false);
      this.notifyError(error, 'Unable to assign the role.');
    });
  }

  // =========================================================
  // Revoke Role
  // =========================================================

  openRevoke(item: RoleAssignment): void {
    if (!this.canRevoke() || this.isSaving() || !item.isActive ||
        this.isOwnUser(item.userId) || !item.rowVersion ||
        item.companyId !== this.getScope()?.companyId) return;

    this.pendingRevoke.set(item);
  }

  closeRevoke(): void {
    if (!this.isSaving()) this.pendingRevoke.set(null);
  }

  cancelRevoke(event: Event): void {
    event.preventDefault();
    this.closeRevoke();
  }

  confirmRevoke(): void {
    const scope = this.getScope();
    const item = this.pendingRevoke();

    if (!scope || !item || !this.canRevoke() || this.isSaving() ||
        this.isOwnUser(item.userId) || item.companyId !== scope.companyId ||
        !item.isActive || !item.rowVersion) return;

    this.isSaving.set(true);

    this.runRequest('mutation', scope,
      this.assignmentService.revokeRole(scope.companyId, item.id, { rowVersion: item.rowVersion }),
      () => {
        this.isSaving.set(false);
        this.pendingRevoke.set(null);
        this.notificationService.success('Role assignment revoked.', { title: 'Role assignments' });
        this.loadDirectory();
      }, error => {
        this.isSaving.set(false);
        this.pendingRevoke.set(null);
        this.notifyError(error, 'Unable to revoke the role.');
        this.loadDirectory();
      });
  }

  hasInactivePrerequisite(item: RoleAssignment): boolean {
    return item.isActive && (!item.isUserActive || !item.hasActiveCompanyAccess ||
      !item.isRoleActive || (item.branchId !== null &&
        (!item.isBranchActive || !item.hasActiveBranchAccess)));
  }

  // =========================================================
  // Request Lifecycle
  // =========================================================

  private getScope(): RequestScope | null {
    const scope = this.requestScope;
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
    return this.requestScope === scope &&
      this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.isAuthenticated() &&
      this.workspaceContext.isInitialized() &&
      this.permissionStatus() === 'ready' &&
      this.permissionSignature() === scope.permissionSignature &&
      this.canView();
  }

  private runRequest<T>(
    key: RequestKey,
    scope: RequestScope,
    operation: Observable<T>,
    next: (value: T) => void,
    error: (error: HttpErrorResponse) => void
  ): void {
    this.cancelRequest(key);

    const holder = new Subscription();
    this.requests.set(key, holder);

    const isCurrent = () => this.requests.get(key) === holder && this.isCurrentScope(scope);

    holder.add(operation.subscribe({
      next: value => { if (isCurrent()) next(value); },
      error: failure => {
        if (isCurrent()) {
          this.requests.delete(key);
          error(failure);
        }
      },
      complete: () => {
        if (this.requests.get(key) === holder) this.requests.delete(key);
      }
    }));
  }

  private cancelRequest(key: RequestKey): void {
    const request = this.requests.get(key);
    this.requests.delete(key);
    request?.unsubscribe();
  }

  private cancelRequests(): void {
    this.requests.forEach(request => request.unsubscribe());
    this.requests.clear();
  }

  private resetBranches(): void {
    this.cancelRequest('branches');
    this.branches.set([]);
    this.branchId.set(null);
    this.isLoadingBranches.set(false);
  }

  private resetEditor(): void {
    this.cancelRequest('users');
    this.cancelRequest('roles');
    this.resetBranches();
    this.isAssigning.set(false);
    this.users.set(null);
    this.roles.set(null);
    this.userSearch.set('');
    this.roleSearch.set('');
    this.selectedUser.set(null);
    this.selectedRole.set(null);
    this.assignmentScope.set('company');
    this.isLoadingUsers.set(false);
    this.isLoadingRoles.set(false);
  }

  private resetWorkspace(): void {
    this.requestScope = null;
    this.cancelRequests();
    this.resetEditor();
    this.isSaving.set(false);
    this.pendingRevoke.set(null);
    this.assignments.set([]);
    this.isLoading.set(false);
    this.directoryError.set(false);
    this.totalCount.set(0);
    this.totalPages.set(0);
    this.hasPreviousPage.set(false);
    this.hasNextPage.set(false);
    this.pageNumber.set(1);
    this.pageSize.set(20);
    this.searchText.set('');
    this.selectedScope.set('all');
    this.selectedStatus.set(null);
    this.selectedRoleFilter.set(null);
  }

  private notifyError(error: HttpErrorResponse, fallback: string): void {
    let message = fallback;

    if (error.status === 0) message = 'Unable to connect to the server. Check your connection.';
    else if (error.status === 401 || error.status === 403) {
      message = 'You do not have permission to perform this action.';
    } else if (error.status === 404) {
      message = 'The requested information is unavailable. Refresh and try again.';
    } else if (error.status === 400 || error.status === 409) {
      const serverMessage = error.error?.message;
      if (typeof serverMessage === 'string' && serverMessage.trim()) {
        message = serverMessage;
      } else if (error.status === 409) {
        message = 'The assignment has changed. Refresh and try again.';
      }
    }

    this.notificationService.error(message, { title: 'Role assignments' });
  }
}