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
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import { finalize, Subscription } from 'rxjs';

import {
  ChangeSupplierGroupStatusRequest,
  CreateSupplierGroupRequest,
  SupplierGroup,
  SupplierGroupListQuery,
  SupplierGroupPagedResult,
  UpdateSupplierGroupRequest
} from '../../models/supplier-group.model';

import { SupplierGroupService } from '../../service/supplier-group.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';

type GroupActiveView = 'directory' | 'details';
type GroupSortDirection = 'asc' | 'desc';

@Component({
  selector: 'app-supplier-groups',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './supplier-groups.html',
  styleUrl: './supplier-groups.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierGroups {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly groupService = inject(SupplierGroupService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace Context
  // =========================================================

  // Workspace selection is not an authorization boundary.
  // The backend validates company access on every request.

  readonly companyId = this.workspaceContext.companyId;

  // =========================================================
  // Permissions
  // =========================================================

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(
      PermissionCodes.supplierGroups.view
    )
  );

  readonly canCreate = computed(() =>
    this.permissionService.hasCompanyPermission(
      PermissionCodes.supplierGroups.create
    )
  );

  readonly canUpdate = computed(() =>
    this.permissionService.hasCompanyPermission(
      PermissionCodes.supplierGroups.update
    )
  );

  readonly canActivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierGroups.activate)
  );

  readonly canDeactivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierGroups.deactivate)
  );

  readonly isChangingStatus = signal(false);
  readonly statusError = signal<string | null>(null);

  // =========================================================
  // Page State
  // =========================================================

  readonly activeView = signal<GroupActiveView>('directory');

  // =========================================================
  // Create State
  // =========================================================

  readonly isCreateOpen = signal(false);
  readonly isCreating = signal(false);
  readonly createError = signal<string | null>(null);
  readonly lastCreatedGroup = signal<SupplierGroup | null>(null);

  // =========================================================
  // Details / Edit State
  // =========================================================

  readonly selectedGroup = signal<SupplierGroup | null>(null);
  private readonly selectedGroupId = signal<number | null>(null);
  readonly pendingStatus = signal<{ companyId: number; groupId: number; rowVersion: string; isActive: boolean } | null>(null);
  readonly isLoadingGroupDetails = signal(false);
  readonly groupDetailsError = signal<string | null>(null);

  readonly isEditOpen = signal(false);
  readonly isUpdating = signal(false);
  readonly updateError = signal<string | null>(null);

  // =========================================================
  // Directory State
  // =========================================================

  readonly groups = signal<SupplierGroup[]>([]);
  readonly isLoadingGroups = signal(false);
  readonly directoryError = signal<string | null>(null);

  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);

  readonly hasPreviousPage = computed(() =>
    this.pageNumber() > 1
  );

  readonly hasNextPage = computed(() =>
    this.pageNumber() < this.totalPages()
  );

  // =========================================================
  // Directory Filters
  // =========================================================

  readonly searchCode = signal('');
  readonly searchName = signal('');

  readonly selectedIsActive = signal<boolean | null>(null);

  readonly sortBy = signal('name');
  readonly sortDirection = signal<GroupSortDirection>('asc');

  // =========================================================
  // Request Subscriptions
  // =========================================================

  private directorySubscription: Subscription | null = null;
  private detailsSubscription: Subscription | null = null;
  private createSubscription: Subscription | null = null;
  private updateSubscription: Subscription | null = null;
  private statusSubscription: Subscription | null = null;

  // =========================================================
  // Request Versions
  // =========================================================

  private directoryRequestVersion = 0;
  private detailsRequestVersion = 0;
  private createRequestVersion = 0;
  private updateRequestVersion = 0;
  private statusRequestVersion = 0;

  // =========================================================
  // Forms
  // =========================================================

  readonly createForm = this.formBuilder.nonNullable.group({
    name: ['', [
      Validators.required,
      Validators.pattern(/\S/),
      Validators.maxLength(200)
    ]]
  });

  readonly editForm = this.formBuilder.nonNullable.group({
    name: ['', [
      Validators.required,
      Validators.pattern(/\S/),
      Validators.maxLength(200)
    ]]
  });

  // =========================================================
  // Lifecycle
  // =========================================================

  constructor() {

    effect(() => {
      const companyId = this.companyId();
      const canView = this.canView();

      untracked(() => {
        this.resetForCompanyChange();

        if (
          companyId !== null &&
          Number.isSafeInteger(companyId) &&
          companyId > 0 &&
          canView
        ) {
          this.loadGroups();
        }
      });
    });

    this.destroyRef.onDestroy(() => {
      this.cancelDirectoryRequest();
      this.cancelDetailsRequest();
      this.cancelCreateRequest();
      this.cancelUpdateRequest();
      this.cancelStatusRequest();
    });
  }

  // =========================================================
  // Navigation
  // =========================================================

  showDirectory(): void {

    if (
      this.isCreating() ||
      this.isUpdating() ||
      this.isChangingStatus()
    ) {
      return;
    }

    this.closeEditGroup();
    this.cancelDetailsRequest();

    this.isLoadingGroupDetails.set(false);
    this.activeView.set('directory');
  }

  showDetails(): void {

    if (
      this.selectedGroup() === null ||
      this.isCreating() ||
      this.isChangingStatus()
    ) {
      return;
    }

    this.activeView.set('details');
  }

  // =========================================================
  // Directory Loading
  // =========================================================

  loadGroups(): void {

    const companyId = this.companyId();

    this.cancelDirectoryRequest();

    const requestVersion = this.directoryRequestVersion;

    if (
      companyId === null ||
      !Number.isSafeInteger(companyId) ||
      companyId <= 0 ||
      !this.canView()
    ) {
      this.clearDirectory();
      this.isLoadingGroups.set(false);
      this.directoryError.set(null);
      return;
    }

    const query: SupplierGroupListQuery = {
      code: this.searchCode().trim() || undefined,
      name: this.searchName().trim() || undefined,
      isActive: this.selectedIsActive() ?? undefined,
      includeInactive: true,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.isLoadingGroups.set(true);
    this.directoryError.set(null);

    this.directorySubscription = this.groupService
      .getSupplierGroups(companyId, query)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (
            requestVersion === this.directoryRequestVersion
          ) {
            this.isLoadingGroups.set(false);
          }
        })
      )
      .subscribe({
        next: (result: SupplierGroupPagedResult) => {

          if (
            requestVersion !== this.directoryRequestVersion ||
            this.companyId() !== companyId ||
            !this.canView()
          ) {
            return;
          }

          if (result.items.length === 0 && result.pageNumber > 1) {
            this.pageNumber.set(Math.max(1, result.totalPages));
            this.loadGroups();
            return;
          }

          this.groups.set(result.items);
          this.totalCount.set(result.totalCount);
          this.totalPages.set(result.totalPages);
          this.pageNumber.set(result.pageNumber);
          this.pageSize.set(result.pageSize);
        },

        error: (error: HttpErrorResponse) => {

          if (
            requestVersion !== this.directoryRequestVersion ||
            this.companyId() !== companyId
          ) {
            return;
          }

          this.clearDirectory();

          const message = this.getDirectoryErrorMessage(error);
          this.directoryError.set(message);
          this.notificationService.error(message, { title: 'Unable to load supplier groups' });
        }
      });
  }

  refreshDirectory(): void {
    if (this.activeView() === 'details') {
      this.refreshGroupDetails();
      return;
    }
    this.loadGroups();
  }

  // =========================================================
  // Directory Search
  // =========================================================

  searchGroups(code: string, name: string): void {

    this.searchCode.set(code.trim());
    this.searchName.set(name.trim());

    this.pageNumber.set(1);
    this.loadGroups();
  }

  clearSearch(): void {

    this.searchCode.set('');
    this.searchName.set('');

    this.pageNumber.set(1);
    this.loadGroups();
  }

  // =========================================================
  // Directory Filters
  // =========================================================

  filterByStatus(isActive: boolean | null): void {

    this.selectedIsActive.set(isActive);

    this.pageNumber.set(1);
    this.loadGroups();
  }

  clearFilters(): void {

    this.searchCode.set('');
    this.searchName.set('');
    this.selectedIsActive.set(null);

    this.sortBy.set('name');
    this.sortDirection.set('asc');

    this.pageNumber.set(1);
    this.loadGroups();
  }

  // =========================================================
  // Sorting
  // =========================================================

  changeSorting(
    sortBy: string,
    direction: GroupSortDirection
  ): void {

    this.sortBy.set(sortBy);
    this.sortDirection.set(direction);

    this.pageNumber.set(1);
    this.loadGroups();
  }

  // =========================================================
  // Pagination
  // =========================================================

  previousPage(): void {

    if (
      this.isLoadingGroups() ||
      !this.hasPreviousPage()
    ) {
      return;
    }

    this.pageNumber.update(page =>
      Math.max(1, page - 1)
    );

    this.loadGroups();
  }

  nextPage(): void {

    if (
      this.isLoadingGroups() ||
      !this.hasNextPage()
    ) {
      return;
    }

    this.pageNumber.update(page => page + 1);

    this.loadGroups();
  }

  changePageSize(size: number): void {

    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > 100
    ) {
      return;
    }

    this.pageSize.set(size);
    this.pageNumber.set(1);

    this.loadGroups();
  }

  // =========================================================
  // Group Details
  // =========================================================

  viewGroup(groupId: number): void {

    if (this.isChangingStatus() || this.isUpdating() || this.isCreating()) return;

    const companyId = this.companyId();

    this.cancelDetailsRequest();

    const requestVersion = this.detailsRequestVersion;

    this.closeEditGroup();

    this.selectedGroup.set(null);
    this.selectedGroupId.set(null);
    this.lastCreatedGroup.set(null);
    this.groupDetailsError.set(null);
    this.statusError.set(null);
    this.isLoadingGroupDetails.set(false);

    if (
      companyId === null ||
      !Number.isSafeInteger(companyId) ||
      companyId <= 0 ||
      !Number.isSafeInteger(groupId) ||
      groupId <= 0 ||
      !this.canView()
    ) {
      this.groupDetailsError.set(
        'Select a valid company and supplier group.'
      );

      this.activeView.set('details');
      return;
    }

    this.selectedGroupId.set(groupId);
    this.isCreateOpen.set(false);
    this.activeView.set('details');
    this.isLoadingGroupDetails.set(true);

    this.detailsSubscription = this.groupService
      .getSupplierGroupById(companyId, groupId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (
            requestVersion === this.detailsRequestVersion
          ) {
            this.isLoadingGroupDetails.set(false);
          }
        })
      )
      .subscribe({
        next: group => {

          if (
            requestVersion !== this.detailsRequestVersion ||
            this.companyId() !== companyId ||
            !this.canView()
          ) {
            return;
          }

          this.selectedGroup.set(group);
        },

        error: (error: HttpErrorResponse) => {

          if (
            requestVersion !== this.detailsRequestVersion ||
            this.companyId() !== companyId
          ) {
            return;
          }

          const message = this.getDetailsErrorMessage(error);
          this.groupDetailsError.set(message);
          this.notificationService.error(message, { title: 'Unable to load group details' });
        }
      });
  }

  refreshGroupDetails(): void {

    if (this.isChangingStatus() || this.isUpdating()) return;

    const groupId = this.selectedGroupId();

    if (groupId !== null) {
      this.viewGroup(groupId);
    }
  }

  // =========================================================
  // Create Group
  // =========================================================

  openCreateGroup(): void {

    if (
      !this.canCreate() ||
      this.isCreating() ||
      this.isUpdating() ||
      this.isChangingStatus()
    ) {
      return;
    }

    const companyId = this.companyId();

    if (
      companyId === null ||
      !Number.isSafeInteger(companyId) ||
      companyId <= 0
    ) {
      this.notificationService.error(
        'Select a company before creating a group.',
        { title: 'Company selection required' }
      );
      return;
    }

    this.createForm.reset({
      name: ''
    });

    this.createError.set(null);
    this.isCreateOpen.set(true);
    this.activeView.set('directory');
  }

  cancelCreateGroup(): void {

    if (this.isCreating()) {
      return;
    }

    this.isCreateOpen.set(false);
    this.createError.set(null);
    this.createForm.reset();
  }

  createGroup(): void {

    if (
      !this.isCreateOpen() ||
      this.isCreating() ||
      !this.canCreate()
    ) {
      return;
    }

    const companyId = this.companyId();

    if (
      companyId === null ||
      !Number.isSafeInteger(companyId) ||
      companyId <= 0
    ) {
      this.createError.set(
        'Select a valid company before creating a group.'
      );
      return;
    }

    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }

    const value = this.createForm.getRawValue();
    const name = value.name.trim();

    if (!name) {
      this.createForm.markAllAsTouched();
      this.createError.set('Group name is required.');
      return;
    }

    const request: CreateSupplierGroupRequest = {
      name
    };

    this.cancelCreateRequest();

    const requestVersion = this.createRequestVersion;

    this.createError.set(null);
    this.isCreating.set(true);

    this.createSubscription = this.groupService
      .createSupplierGroup(companyId, request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (
            requestVersion === this.createRequestVersion
          ) {
            this.isCreating.set(false);
          }
        })
      )
      .subscribe({
        next: group => {

          if (
            requestVersion !== this.createRequestVersion ||
            this.companyId() !== companyId ||
            !this.canView()
          ) {
            return;
          }

          this.cancelDetailsRequest();

          this.selectedGroup.set(group);
          this.selectedGroupId.set(group.id);
          this.lastCreatedGroup.set(group);
          this.groupDetailsError.set(null);
          this.isLoadingGroupDetails.set(false);

          this.isCreateOpen.set(false);
          this.createForm.reset();

          this.notificationService.success(
            `${group.name} was created successfully.`,
            { title: 'Group created' }
          );

          this.pageNumber.set(1);
          this.loadGroups();

          this.activeView.set('details');
        },

        error: (error: HttpErrorResponse) => {

          if (
            requestVersion !== this.createRequestVersion ||
            this.companyId() !== companyId
          ) {
            return;
          }

          const message = this.getCreateErrorMessage(error);

          this.createError.set(null);

          this.notificationService.error(
            message,
            { title: 'Group creation failed' }
          );
        }
      });
  }

  // =========================================================
  // Edit Group
  // =========================================================

  openEditGroup(): void {

    const group = this.selectedGroup();

    if (
      !group ||
      !this.canUpdate() ||
      this.isUpdating() ||
      this.isChangingStatus() ||
      this.isLoadingGroupDetails() ||
      this.companyId() !== group.companyId
    ) {
      return;
    }

    this.editForm.reset({
      name: group.name
    });

    this.updateError.set(null);
    this.isEditOpen.set(true);
  }

  closeEditGroup(): void {

    if (this.isUpdating()) {
      return;
    }

    this.isEditOpen.set(false);
    this.updateError.set(null);
    this.editForm.reset();
  }

  updateGroup(): void {

    if (
      !this.isEditOpen() ||
      this.isUpdating() ||
      this.isChangingStatus() ||
      !this.canUpdate()
    ) {
      return;
    }

    const group = this.selectedGroup();
    const companyId = this.companyId();

    if (
      !group ||
      companyId === null ||
      !Number.isSafeInteger(companyId) ||
      companyId <= 0 ||
      group.companyId !== companyId ||
      !group.rowVersion
    ) {
      this.updateError.set(
        'Group details are unavailable. Reload and try again.'
      );
      return;
    }

    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      return;
    }

    const value = this.editForm.getRawValue();
    const name = value.name.trim();

    if (!name) {
      this.editForm.markAllAsTouched();
      this.updateError.set('Group name is required.');
      return;
    }

    const request: UpdateSupplierGroupRequest = {
      name,
      rowVersion: group.rowVersion
    };

    this.cancelUpdateRequest();

    const requestVersion = this.updateRequestVersion;

    this.updateError.set(null);
    this.isUpdating.set(true);

    this.updateSubscription = this.groupService
      .updateSupplierGroup(companyId, group.id, request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (
            requestVersion === this.updateRequestVersion
          ) {
            this.isUpdating.set(false);
          }
        })
      )
      .subscribe({
        next: updated => {

          if (
            requestVersion !== this.updateRequestVersion ||
            this.companyId() !== companyId ||
            !this.canView()
          ) {
            return;
          }

          this.selectedGroup.set(updated);

          this.groups.update(items =>
            items.map(item =>
              item.id === updated.id ? updated : item
            )
          );

          this.isEditOpen.set(false);
          this.editForm.reset();

          this.notificationService.success(
            `${updated.name} was updated successfully.`,
            { title: 'Group updated' }
          );

          this.loadGroups();
        },

        error: (error: HttpErrorResponse) => {

          if (
            requestVersion !== this.updateRequestVersion ||
            this.companyId() !== companyId
          ) {
            return;
          }

          const message = this.getUpdateErrorMessage(error);

          this.updateError.set(null);

          this.notificationService.error(
            message,
            { title: 'Group update failed' }
          );
        }
      });
  }

  // =========================================================
  // Activate / Deactivate Group
  // =========================================================

  openStatusConfirmation(isActive: boolean, dialog: HTMLDialogElement): void {
    const group = this.selectedGroup();
    const companyId = this.companyId();

    if (!group || companyId === null || group.companyId !== companyId ||
        group.isActive === isActive || !group.rowVersion || !this.canView() ||
        this.isChangingStatus() || this.isUpdating() || this.isCreating() ||
        this.isEditOpen() || this.isLoadingGroupDetails() ||
        !(isActive ? this.canActivate() : this.canDeactivate())) return;

    this.pendingStatus.set({
      companyId, groupId: group.id, rowVersion: group.rowVersion, isActive
    });
    if (!dialog.open) dialog.showModal();
  }

  closeStatusConfirmation(dialog: HTMLDialogElement): void {
    this.pendingStatus.set(null);
    if (dialog.open) dialog.close();
  }

  confirmStatusChange(dialog: HTMLDialogElement): void {
    const pending = this.pendingStatus();
    const group = this.selectedGroup();
    this.closeStatusConfirmation(dialog);

    if (!pending || !group || this.companyId() !== pending.companyId ||
        group.companyId !== pending.companyId || group.id !== pending.groupId ||
        group.rowVersion !== pending.rowVersion) {
      this.notificationService.error(
        'This group has changed. Refresh its details and try again.',
        { title: 'Refresh required' }
      );
      return;
    }

    this.changeGroupStatus(pending.isActive);
  }

  private changeGroupStatus(isActive: boolean): void {
    const group = this.selectedGroup();
    const companyId = this.companyId();

    if (
      !group || companyId === null || !Number.isSafeInteger(companyId) ||
      companyId <= 0 || group.companyId !== companyId ||
      !group.rowVersion || group.isActive === isActive ||
      !this.canView() || this.isChangingStatus() || this.isUpdating() ||
      this.isEditOpen() || this.isCreating() || this.isLoadingGroupDetails() ||
      !(isActive ? this.canActivate() : this.canDeactivate())
    ) return;

    const request: ChangeSupplierGroupStatusRequest = { rowVersion: group.rowVersion };
    this.cancelStatusRequest();
    const requestVersion = this.statusRequestVersion;
    this.statusError.set(null);
    this.isChangingStatus.set(true);

    const operation = isActive
      ? this.groupService.activateSupplierGroup(companyId, group.id, request)
      : this.groupService.deactivateSupplierGroup(companyId, group.id, request);

    this.statusSubscription = operation.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (requestVersion === this.statusRequestVersion) {
          this.isChangingStatus.set(false);
        }
      })
    ).subscribe({
      next: updated => {
        if (requestVersion !== this.statusRequestVersion ||
            this.companyId() !== companyId || !this.canView()) return;

        this.selectedGroup.set(updated);
        this.groups.update(items => items.map(item =>
          item.id === updated.id ? updated : item
        ));
        this.notificationService.success(
          `${updated.name} was ${isActive ? 'activated' : 'deactivated'} successfully.`,
          { title: 'Group status updated' }
        );
        this.loadGroups();
      },
      error: (error: HttpErrorResponse) => {
        if (requestVersion !== this.statusRequestVersion ||
            this.companyId() !== companyId) return;
        const message = this.getStatusErrorMessage(error);
        this.statusError.set(message);
        this.notificationService.error(message, { title: 'Group status change failed' });
      }
    });
  }

  private getStatusErrorMessage(error: HttpErrorResponse): string {
    if (error.status === 400) return 'Invalid group status request. Reload the group and try again.';
    if (error.status === 401 || error.status === 403) return 'You do not have permission to change this group status.';
    if (error.status === 404) return 'The company or group was not found. Refresh the directory.';
    if (error.status === 409) {
      return 'This group was changed by another user. Refresh its details before retrying.';
    }
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    return 'Unable to change group status. Please try again.';
  }

  // =========================================================
  // Workspace Reset
  // =========================================================

  private resetForCompanyChange(): void {

    this.cancelDirectoryRequest();
    this.cancelDetailsRequest();
    this.cancelCreateRequest();
    this.cancelUpdateRequest();
    this.cancelStatusRequest();

    this.pendingStatus.set(null);
    this.isChangingStatus.set(false);
    this.statusError.set(null);
    this.isCreating.set(false);
    this.isUpdating.set(false);

    this.isCreateOpen.set(false);
    this.isEditOpen.set(false);

    this.createError.set(null);
    this.updateError.set(null);

    this.createForm.reset();
    this.editForm.reset();

    this.selectedGroup.set(null);
    this.selectedGroupId.set(null);
    this.lastCreatedGroup.set(null);

    this.groupDetailsError.set(null);
    this.isLoadingGroupDetails.set(false);

    this.searchCode.set('');
    this.searchName.set('');
    this.selectedIsActive.set(null);

    this.sortBy.set('name');
    this.sortDirection.set('asc');

    this.pageNumber.set(1);
    this.pageSize.set(20);

    this.clearDirectory();

    this.directoryError.set(null);
    this.isLoadingGroups.set(false);

    this.activeView.set('directory');
  }

  private clearDirectory(): void {

    this.groups.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
  }

  // =========================================================
  // Request Cancellation
  // =========================================================

  private cancelDirectoryRequest(): void {

    ++this.directoryRequestVersion;

    this.directorySubscription?.unsubscribe();
    this.directorySubscription = null;
  }

  private cancelDetailsRequest(): void {

    ++this.detailsRequestVersion;

    this.detailsSubscription?.unsubscribe();
    this.detailsSubscription = null;
  }

  private cancelCreateRequest(): void {

    ++this.createRequestVersion;

    this.createSubscription?.unsubscribe();
    this.createSubscription = null;
  }

  private cancelUpdateRequest(): void {

    ++this.updateRequestVersion;

    this.updateSubscription?.unsubscribe();
    this.updateSubscription = null;
  }

  private cancelStatusRequest(): void {
    ++this.statusRequestVersion;
    this.statusSubscription?.unsubscribe();
    this.statusSubscription = null;
  }

  // =========================================================
  // Error Handling
  // =========================================================

  private getDirectoryErrorMessage(
    error: HttpErrorResponse
  ): string {

    if (error.status === 400) {
      return 'Invalid group search or filter parameters.';
    }

    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to view supplier groups.';
    }

    if (error.status === 404) {
      return 'The selected company could not be found.';
    }

    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    return 'Unable to load supplier groups. Please try again.';
  }

  private getDetailsErrorMessage(
    error: HttpErrorResponse
  ): string {

    if (error.status === 400) {
      return 'Invalid group or company identifier.';
    }

    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to view this group.';
    }

    if (error.status === 404) {
      return 'The requested supplier group was not found.';
    }

    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    return 'Unable to load group details. Please try again.';
  }

  private getCreateErrorMessage(
    error: HttpErrorResponse
  ): string {

    if (error.status === 400) {
      return 'Invalid group details. Review the form and try again.';
    }

    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to create supplier groups.';
    }

    if (error.status === 404) {
      return 'The selected company was not found.';
    }

    if (error.status === 409) {
      return error.error?.message === 'A supplier group with this name already exists in this company.'
        ? 'A supplier group with this name already exists. Choose a different name.'
        : 'Unable to create this group because of a conflict. Please refresh and try again.';
    }

    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    return 'Unable to create the group. Please try again.';
  }

  private getUpdateErrorMessage(
    error: HttpErrorResponse
  ): string {

    if (error.status === 400) {
      return 'Invalid group details.';
    }

    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to update supplier groups.';
    }

    if (error.status === 404) {
      return 'The group was not found. Return to the directory and refresh.';
    }

    if (error.status === 409) {
      return error.error?.message === 'A supplier group with this name already exists in this company.'
        ? 'A supplier group with this name already exists. Choose a different name.'
        : 'This group has changed. Refresh its details before retrying.';
    }

    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    return 'Unable to update the group. Please try again.';
  }
}