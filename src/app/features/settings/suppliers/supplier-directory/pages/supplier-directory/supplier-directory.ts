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
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, Subscription } from 'rxjs';

import {
  ChangeSupplierStatusRequest,
  CreateSupplierRequest,
  Supplier,
  SupplierApprovalStatus,
  SupplierListQuery,
  SupplierPagedResult,
  UpdateSupplierRequest
} from '../../models/supplier.model';
import { SupplierService } from '../../service/supplier.service';
import { SupplierGroup } from '../../../supplier-groups/models/supplier-group.model';
import { SupplierGroupService } from '../../../supplier-groups/service/supplier-group.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';

type SupplierActiveView = 'directory' | 'details';
type SupplierSortDirection = 'asc' | 'desc';
type PendingDuplicate =
  | { mode: 'create'; companyId: number; request: CreateSupplierRequest }
  | { mode: 'update'; companyId: number; supplierId: number; request: UpdateSupplierRequest };

@Component({
  selector: 'app-supplier-directory',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './supplier-directory.html',
  styleUrl: './supplier-directory.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierDirectory {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly supplierService = inject(SupplierService);
  private readonly groupService = inject(SupplierGroupService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly destroyRef = inject(DestroyRef);

  readonly companyId = this.workspaceContext.companyId;

  // =========================================================
  // Permissions
  // =========================================================

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.view));
  readonly canCreate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.create));
  readonly canUpdate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.update));
  readonly canActivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.activate));
  readonly canDeactivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierDirectory.deactivate));
  readonly canViewGroups = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierGroups.view));
  readonly canViewApprovals = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierApprovals.view));

  // =========================================================
  // Page State
  // =========================================================

  readonly activeView = signal<SupplierActiveView>('directory');
  readonly suppliers = signal<Supplier[]>([]);
  readonly selectedSupplier = signal<Supplier | null>(null);
  private readonly selectedSupplierId = signal<number | null>(null);
  readonly isLoadingSuppliers = signal(false);
  readonly isLoadingSupplierDetails = signal(false);
  readonly directoryError = signal<string | null>(null);
  readonly supplierDetailsError = signal<string | null>(null);

  // Approval status is managed exclusively by Supplier Approvals.
  // Only not-submitted or rejected profiles are editable.
  readonly isApprovalProfileLocked = computed(() => {
    const supplier = this.selectedSupplier();
    return supplier !== null && !this.isApprovalProfileEditable(supplier.approvalStatus);
  });

  readonly canEditSelected = computed(() =>
    this.canView() && this.canUpdate() &&
    this.selectedSupplier() !== null &&
    this.selectedSupplier()?.companyId === this.companyId() &&
    !this.isApprovalProfileLocked());

  readonly isCreateOpen = signal(false);
  readonly isEditOpen = signal(false);
  readonly isCreating = signal(false);
  readonly isUpdating = signal(false);
  readonly isChangingStatus = signal(false);
  readonly isSaving = computed(() =>
    this.isCreating() || this.isUpdating() || this.isChangingStatus());

  readonly pendingStatus = signal<{
    companyId: number; supplierId: number; rowVersion: string; isActive: boolean
  } | null>(null);
  readonly pendingDuplicate = signal<PendingDuplicate | null>(null);
  private readonly statusDialog = viewChild<ElementRef<HTMLDialogElement>>('statusDialog');
  private readonly duplicateDialog = viewChild<ElementRef<HTMLDialogElement>>('duplicateDialog');

  // =========================================================
  // Directory Filters and Pagination
  // =========================================================

  readonly searchName = signal('');
  readonly searchCode = signal('');
  readonly searchPhone = signal('');
  readonly selectedGroupId = signal<number | null>(null);
  readonly selectedIsActive = signal<boolean | null>(null);
  readonly sortBy = signal('name');
  readonly sortDirection = signal<SupplierSortDirection>('asc');
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly hasPreviousPage = computed(() => this.pageNumber() > 1);
  readonly hasNextPage = computed(() => this.pageNumber() < this.totalPages());

  // =========================================================
  // Supplier Group Lookup
  // =========================================================

  readonly groupOptions = signal<SupplierGroup[]>([]);
  readonly activeGroupOptions = computed(() =>
    this.groupOptions().filter(group => group.isActive));
  readonly groupSearch = signal('');
  readonly isLoadingGroups = signal(false);
  readonly groupLookupError = signal(false);
  readonly groupPage = signal(1);
  readonly groupTotalPages = signal(0);
  readonly hasMoreGroups = computed(() => this.groupPage() < this.groupTotalPages());

  // =========================================================
  // Request Subscriptions
  // =========================================================

  private directorySubscription: Subscription | null = null;
  private detailsSubscription: Subscription | null = null;
  private groupSubscription: Subscription | null = null;
  private mutationSubscription: Subscription | null = null;
  private directoryRequestVersion = 0;
  private detailsRequestVersion = 0;
  private groupRequestVersion = 0;
  private mutationRequestVersion = 0;

  // =========================================================
  // Forms
  // =========================================================

  readonly createForm = this.buildSupplierForm();
  readonly editForm = this.buildSupplierForm();

  private buildSupplierForm() {
    return this.formBuilder.nonNullable.group({
      name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)]],
      supplierGroupId: this.formBuilder.control<number | null>(null),
      contactPerson: ['', Validators.maxLength(150)],
      designation: ['', Validators.maxLength(100)],
      phone: ['', Validators.maxLength(50)],
      alternatePhone: ['', Validators.maxLength(50)],
      email: ['', [Validators.email, Validators.maxLength(254)]],
      tradeLicenseNumber: ['', Validators.maxLength(50)],
      tin: ['', Validators.maxLength(50)],
      bin: ['', Validators.maxLength(50)],
      website: ['', Validators.maxLength(500)],
      address: ['', Validators.maxLength(500)],
      city: ['', Validators.maxLength(100)],
      postalCode: ['', Validators.maxLength(20)],
      country: ['', Validators.maxLength(100)],
      creditPeriodDays: [0, [
        Validators.required, Validators.min(0), Validators.max(3650),
        Validators.pattern(/^\d+$/)
      ]],
      notes: ['', Validators.maxLength(2000)]
    });
  }

  // =========================================================
  // Lifecycle
  // =========================================================

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const canView = this.canView();
      const canViewGroups = this.canViewGroups();

      untracked(() => {
        this.resetForCompanyChange();

        if (this.isValidCompany(companyId) && canView) {
          this.loadSuppliers();

          if (canViewGroups) {
            this.loadGroupOptions();
          }
        }
      });
    });

    effect(() => {
      this.syncDialog(this.statusDialog()?.nativeElement, this.pendingStatus() !== null);
      this.syncDialog(this.duplicateDialog()?.nativeElement, this.pendingDuplicate() !== null);
    });

    this.destroyRef.onDestroy(() => this.cancelRequests());
  }

  private syncDialog(dialog: HTMLDialogElement | undefined, visible: boolean): void {
    if (!dialog || !dialog.isConnected) return;
    if (visible && !dialog.open) dialog.showModal();
    if (!visible && dialog.open) dialog.close();
  }

  // =========================================================
  // Navigation
  // =========================================================

  showDirectory(): void {
    if (this.isSaving() || this.pendingDuplicate()) return;
    this.cancelDetailsRequest();
    this.isLoadingSupplierDetails.set(false);
    this.closeEditSupplier();
    this.activeView.set('directory');
  }

  showDetails(): void {
    if (!this.selectedSupplier() || this.isSaving() || this.isCreateOpen()) return;
    this.activeView.set('details');
  }

  refreshDirectory(): void {
    if (this.isSaving() || this.pendingDuplicate()) return;

    if (this.activeView() === 'details') {
      this.refreshSupplierDetails();
      return;
    }

    this.loadSuppliers();
  }

  // =========================================================
  // Directory Loading
  // =========================================================

  loadSuppliers(): void {
    const companyId = this.companyId();
    this.cancelDirectoryRequest();
    const version = this.directoryRequestVersion;

    if (!this.isValidCompany(companyId) || !this.canView()) {
      this.clearDirectory();
      this.isLoadingSuppliers.set(false);
      return;
    }

    const query: SupplierListQuery = {
      name: this.searchName().trim() || undefined,
      code: this.searchCode().trim() || undefined,
      phone: this.searchPhone().trim() || undefined,
      supplierGroupId: this.selectedGroupId() ?? undefined,
      isActive: this.selectedIsActive() ?? undefined,
      includeInactive: true,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.isLoadingSuppliers.set(true);
    this.directoryError.set(null);

    this.directorySubscription = this.supplierService.getSuppliers(companyId, query)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
        if (version === this.directoryRequestVersion) this.isLoadingSuppliers.set(false);
      }))
      .subscribe({
        next: (result: SupplierPagedResult) => {
          if (version !== this.directoryRequestVersion ||
              this.companyId() !== companyId || !this.canView()) return;

          if (result.items.length === 0 && result.pageNumber > 1 &&
              result.pageNumber > Math.max(1, result.totalPages)) {
            this.pageNumber.set(Math.max(1, result.totalPages));
            // Schedule after the current subscription has been assigned.
            queueMicrotask(() => {
              if (version === this.directoryRequestVersion && this.companyId() === companyId) {
                this.loadSuppliers();
              }
            });
            return;
          }

          this.suppliers.set(result.items);
          this.totalCount.set(result.totalCount);
          this.totalPages.set(result.totalPages);
          this.pageNumber.set(result.pageNumber);
          this.pageSize.set(result.pageSize);
        },
        error: (error: HttpErrorResponse) => {
          if (version !== this.directoryRequestVersion || this.companyId() !== companyId || !this.canView()) return;
          this.clearDirectory();
          const message = this.getErrorMessage(error, 'load suppliers');
          this.directoryError.set(message);
          this.notificationService.error(message, { title: 'Unable to load suppliers' });
        }
      });
  }

  searchSuppliers(name: string, code: string, phone: string): void {
    this.searchName.set(name.trim());
    this.searchCode.set(code.trim());
    this.searchPhone.set(phone.trim());
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  filterByStatus(isActive: boolean | null): void {
    this.selectedIsActive.set(isActive);
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  filterByGroup(groupId: number | null): void {
    this.selectedGroupId.set(groupId);
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  clearFilters(): void {
    this.searchName.set('');
    this.searchCode.set('');
    this.searchPhone.set('');
    this.selectedGroupId.set(null);
    this.selectedIsActive.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  changeSorting(sortBy: string, direction: SupplierSortDirection): void {
    if (!['name', 'code', 'id'].includes(sortBy)) return;
    this.sortBy.set(sortBy);
    this.sortDirection.set(direction);
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  previousPage(): void {
    if (this.isLoadingSuppliers() || !this.hasPreviousPage()) return;
    this.pageNumber.update(page => page - 1);
    this.loadSuppliers();
  }

  nextPage(): void {
    if (this.isLoadingSuppliers() || !this.hasNextPage()) return;
    this.pageNumber.update(page => page + 1);
    this.loadSuppliers();
  }

  changePageSize(size: number): void {
    if (!Number.isInteger(size) || size < 1 || size > 100) return;
    this.pageSize.set(size);
    this.pageNumber.set(1);
    this.loadSuppliers();
  }

  // =========================================================
  // Supplier Group Lookup
  // =========================================================

  searchGroups(name: string): void {
    this.groupSearch.set(name.trim());
    this.loadGroupOptions(1);
  }

  loadMoreGroups(): void {
    if (!this.isLoadingGroups() && this.hasMoreGroups()) {
      this.loadGroupOptions(this.groupPage() + 1);
    }
  }

  loadGroupOptions(pageNumber = 1): void {
    const companyId = this.companyId();
    this.cancelGroupRequest();
    const version = this.groupRequestVersion;

    if (!this.isValidCompany(companyId) || !this.canView() || !this.canViewGroups()) {
      this.groupOptions.set([]);
      this.isLoadingGroups.set(false);
      return;
    }

    const retainedIds = [
      this.selectedGroupId(),
      this.createForm.controls.supplierGroupId.value,
      this.editForm.controls.supplierGroupId.value
    ];

    this.isLoadingGroups.set(true);
    this.groupLookupError.set(false);

    this.groupSubscription = this.groupService.getSupplierGroups(companyId, {
      includeInactive: true,
      name: this.groupSearch() || undefined,
      pageNumber,
      pageSize: 100,
      sortBy: 'name',
      sortDirection: 'asc'
    }).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (version === this.groupRequestVersion) this.isLoadingGroups.set(false);
    })).subscribe({
      next: result => {
        if (version !== this.groupRequestVersion || this.companyId() !== companyId ||
            !this.canView() || !this.canViewGroups()) return;

        const retained = pageNumber === 1
          ? this.groupOptions().filter(group => retainedIds.includes(group.id) ||
              group.id === this.selectedGroupId() ||
              group.id === this.createForm.controls.supplierGroupId.value ||
              group.id === this.editForm.controls.supplierGroupId.value)
          : this.groupOptions();

        const items = new Map<number, SupplierGroup>();
        for (const group of [...retained, ...result.items]) items.set(group.id, group);
        this.groupOptions.set([...items.values()].sort((a, b) =>
          a.name.localeCompare(b.name) || a.id - b.id));
        this.groupPage.set(result.pageNumber);
        this.groupTotalPages.set(result.totalPages);
      },
      error: (error: HttpErrorResponse) => {
        if (version !== this.groupRequestVersion || this.companyId() !== companyId ||
            !this.canView() || !this.canViewGroups()) return;
        this.groupLookupError.set(true);
        this.notificationService.error(this.getErrorMessage(error, 'load supplier groups'),
          { title: 'Supplier groups unavailable' });
      }
    });
  }

  // =========================================================
  // Supplier Details
  // =========================================================

  viewSupplier(supplierId: number): void {
    const companyId = this.companyId();
    if (this.isSaving() || this.pendingDuplicate() ||
        !this.isValidCompany(companyId) || !this.canView() ||
        !Number.isSafeInteger(supplierId) || supplierId <= 0) return;

    this.cancelDetailsRequest();
    const version = this.detailsRequestVersion;
    this.closeEditSupplier();
    this.cancelCreateSupplier();
    this.selectedSupplier.set(null);
    this.selectedSupplierId.set(supplierId);
    this.activeView.set('details');
    this.supplierDetailsError.set(null);
    this.isLoadingSupplierDetails.set(true);

    this.detailsSubscription = this.supplierService.getSupplierById(companyId, supplierId)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
        if (version === this.detailsRequestVersion) this.isLoadingSupplierDetails.set(false);
      }))
      .subscribe({
        next: supplier => {
          if (version !== this.detailsRequestVersion || this.companyId() !== companyId || !this.canView()) return;
          this.selectedSupplier.set(supplier);
        },
        error: (error: HttpErrorResponse) => {
          if (version !== this.detailsRequestVersion || this.companyId() !== companyId || !this.canView()) return;
          const message = this.getErrorMessage(error, 'load supplier details');
          this.supplierDetailsError.set(message);
          this.notificationService.error(message, { title: 'Unable to load supplier details' });
        }
      });
  }

  refreshSupplierDetails(): void {
    const supplierId = this.selectedSupplierId();
    if (supplierId !== null && !this.isSaving() && !this.isEditOpen()) this.viewSupplier(supplierId);
  }

  // =========================================================
  // Create and Edit Supplier
  // =========================================================

  openCreateSupplier(): void {
    if (!this.canView() || !this.canCreate() || this.isSaving() ||
        this.pendingDuplicate() || !this.isValidCompany(this.companyId()) || this.isEditOpen()) return;
    this.cancelDetailsRequest();
    this.isLoadingSupplierDetails.set(false);
    this.createForm.reset();
    this.isCreateOpen.set(true);
    this.activeView.set('directory');
  }

  cancelCreateSupplier(): void {
    if (this.isCreating() || this.pendingDuplicate()) return;
    this.isCreateOpen.set(false);
    this.createForm.reset();
  }

  createSupplier(): void {
    const companyId = this.companyId();
    if (!this.isCreateOpen() || this.isSaving() || this.pendingDuplicate() ||
        !this.canView() || !this.canCreate() || !this.isValidCompany(companyId)) return;
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      this.notificationService.warning('Review the highlighted fields before saving.');
      return;
    }
    this.saveSupplier({
      mode: 'create',
      companyId,
      request: this.buildRequest(this.createForm.getRawValue())
    });
  }

  openEditSupplier(): void {
    const supplier = this.selectedSupplier();
    if (!supplier || supplier.companyId !== this.companyId() || !this.canView() ||
        !this.canUpdate() || this.isSaving() || this.isLoadingSupplierDetails() ||
        this.pendingDuplicate()) return;

    if (!this.isApprovalProfileEditable(supplier.approvalStatus)) {
      this.notifyApprovalProfileLocked();
      return;
    }

    this.editForm.reset({
      name: supplier.name,
      supplierGroupId: supplier.supplierGroupId,
      contactPerson: supplier.contactPerson ?? '',
      designation: supplier.designation ?? '',
      phone: supplier.phone ?? '',
      alternatePhone: supplier.alternatePhone ?? '',
      email: supplier.email ?? '',
      tradeLicenseNumber: supplier.tradeLicenseNumber ?? '',
      tin: supplier.tin ?? '',
      bin: supplier.bin ?? '',
      website: supplier.website ?? '',
      address: supplier.address ?? '',
      city: supplier.city ?? '',
      postalCode: supplier.postalCode ?? '',
      country: supplier.country ?? '',
      creditPeriodDays: supplier.creditPeriodDays,
      notes: supplier.notes ?? ''
    });
    this.isEditOpen.set(true);
  }

  closeEditSupplier(): void {
    if (this.isUpdating() || this.pendingDuplicate()) return;
    this.isEditOpen.set(false);
    this.editForm.reset();
  }

  updateSupplier(): void {
    const supplier = this.selectedSupplier();
    const companyId = this.companyId();
    if (!supplier || !this.isValidCompany(companyId) ||
        supplier.companyId !== companyId || !supplier.rowVersion ||
        !this.isEditOpen() || this.isSaving() || this.pendingDuplicate() ||
        !this.canView() || !this.canUpdate()) return;

    if (!this.isApprovalProfileEditable(supplier.approvalStatus)) {
      this.notifyApprovalProfileLocked();
      return;
    }

    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      this.notificationService.warning('Review the highlighted fields before saving.');
      return;
    }
    this.saveSupplier({
      mode: 'update',
      companyId,
      supplierId: supplier.id,
      request: { ...this.buildRequest(this.editForm.getRawValue()), rowVersion: supplier.rowVersion }
    });
  }

  private buildRequest(value: ReturnType<typeof this.createForm.getRawValue>): CreateSupplierRequest {
    const optional = (input: string): string | null => input.trim() || null;

    return {
      name: value.name.trim(),
      supplierGroupId: value.supplierGroupId,
      contactPerson: optional(value.contactPerson),
      designation: optional(value.designation),
      phone: optional(value.phone),
      alternatePhone: optional(value.alternatePhone),
      email: optional(value.email),
      tradeLicenseNumber: optional(value.tradeLicenseNumber),
      tin: optional(value.tin),
      bin: optional(value.bin),
      website: optional(value.website),
      address: optional(value.address),
      city: optional(value.city),
      postalCode: optional(value.postalCode),
      country: optional(value.country),
      creditPeriodDays: value.creditPeriodDays,
      notes: optional(value.notes),
      allowPossibleDuplicate: false
    };
  }

  private saveSupplier(pending: PendingDuplicate): void {
    if (this.isSaving() || !this.canView() || this.companyId() !== pending.companyId ||
        (pending.mode === 'create' ? !this.canCreate() || !this.isCreateOpen() :
          !this.canUpdate() || !this.isEditOpen() ||
          this.selectedSupplier()?.id !== pending.supplierId ||
          this.selectedSupplier()?.rowVersion !== pending.request.rowVersion)) return;

    if (pending.mode === 'update') {
      const supplier = this.selectedSupplier();

      if (!supplier || !this.isApprovalProfileEditable(supplier.approvalStatus)) {
        this.notifyApprovalProfileLocked();
        return;
      }
    }

    this.cancelMutationRequest();
    const version = this.mutationRequestVersion;
    const creating = pending.mode === 'create';
    this.isCreating.set(creating);
    this.isUpdating.set(!creating);

    const operation = pending.mode === 'create'
      ? this.supplierService.createSupplier(pending.companyId, pending.request)
      : this.supplierService.updateSupplier(pending.companyId, pending.supplierId, pending.request);

    this.mutationSubscription = operation.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (version === this.mutationRequestVersion) {
          this.isCreating.set(false);
          this.isUpdating.set(false);
        }
      })
    ).subscribe({
      next: supplier => {
        if (version !== this.mutationRequestVersion ||
            this.companyId() !== pending.companyId || !this.canView()) return;

        this.cancelDetailsRequest();
        this.isLoadingSupplierDetails.set(false);
        this.selectedSupplier.set(supplier);
        this.selectedSupplierId.set(supplier.id);
        this.isCreateOpen.set(false);
        this.isEditOpen.set(false);
        this.pendingDuplicate.set(null);
        this.createForm.reset();
        this.editForm.reset();
        this.activeView.set('details');
        this.supplierDetailsError.set(null);

        this.notificationService.success(
          `${supplier.name} was ${creating ? 'created' : 'updated'} successfully.`,
          { title: creating ? 'Supplier created' : 'Supplier updated' });

        if (creating) this.pageNumber.set(1);
        this.loadSuppliers();
      },
      error: (error: HttpErrorResponse) => {
        if (version !== this.mutationRequestVersion ||
            this.companyId() !== pending.companyId || !this.canView()) return;

        if (error.status === 409 && error.error?.code === 'possible_duplicate' &&
            !pending.request.allowPossibleDuplicate) {
          this.pendingDuplicate.set(pending);
          this.notificationService.warning('A similar supplier already exists. Review before continuing.');
          return;
        }

        // The supplier may have been submitted or approved after editing began.
        // Close the stale edit session and reload the authoritative profile.
        if (!creating && error.status === 409 &&
            error.error?.code === 'approval_profile_locked') {
          this.pendingDuplicate.set(null);
          this.isEditOpen.set(false);
          this.editForm.reset();
          this.selectedSupplier.set(null);

          this.notificationService.warning(
            'The supplier profile is now locked. Your changes were not saved. Reopen its approval before editing.',
            { title: 'Supplier profile locked' });

          queueMicrotask(() => {
            if (version === this.mutationRequestVersion &&
                this.companyId() === pending.companyId &&
                this.canView() && this.activeView() === 'details') {
              this.refreshSupplierDetails();
              this.loadSuppliers();
            }
          });
          return;
        }

        const message = this.getErrorMessage(error, creating ? 'create the supplier' : 'update the supplier');
        this.notificationService.error(message, {
          title: creating ? 'Supplier creation failed' : 'Supplier update failed'
        });
      }
    });
  }

  cancelDuplicateConfirmation(): void {
    this.pendingDuplicate.set(null);
  }

  confirmDuplicate(): void {
    const pending = this.pendingDuplicate();
    if (!pending || this.isSaving()) return;
    this.pendingDuplicate.set(null);

    if (pending.mode === 'create') {
      this.saveSupplier({ ...pending, request: { ...pending.request, allowPossibleDuplicate: true } });
    } else {
      this.saveSupplier({ ...pending, request: { ...pending.request, allowPossibleDuplicate: true } });
    }
  }

  // =========================================================
  // Activate / Deactivate Supplier
  // =========================================================

  openStatusConfirmation(isActive: boolean): void {
    const supplier = this.selectedSupplier();
    const companyId = this.companyId();
    if (!supplier || !this.isValidCompany(companyId) || supplier.companyId !== companyId ||
        supplier.isActive === isActive || !supplier.rowVersion || !this.canView() ||
        this.isSaving() || this.isEditOpen() || this.isLoadingSupplierDetails() ||
        !(isActive ? this.canActivate() : this.canDeactivate())) return;
    this.pendingStatus.set({ companyId, supplierId: supplier.id, rowVersion: supplier.rowVersion, isActive });
  }

  closeStatusConfirmation(): void {
    this.pendingStatus.set(null);
  }

  confirmStatusChange(): void {
    const pending = this.pendingStatus();
    const supplier = this.selectedSupplier();
    this.pendingStatus.set(null);

    if (!pending || !supplier || this.companyId() !== pending.companyId ||
        supplier.companyId !== pending.companyId || supplier.id !== pending.supplierId ||
        supplier.rowVersion !== pending.rowVersion || !this.canView() || this.isSaving() ||
        !(pending.isActive ? this.canActivate() : this.canDeactivate())) return;

    const request: ChangeSupplierStatusRequest = { rowVersion: pending.rowVersion };

    this.cancelMutationRequest();
    const version = this.mutationRequestVersion;
    this.isChangingStatus.set(true);

    const operation = pending.isActive
      ? this.supplierService.activateSupplier(pending.companyId, pending.supplierId, request)
      : this.supplierService.deactivateSupplier(pending.companyId, pending.supplierId, request);

    this.mutationSubscription = operation.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (version === this.mutationRequestVersion) this.isChangingStatus.set(false);
      })
    ).subscribe({
      next: updated => {
        if (version !== this.mutationRequestVersion ||
            this.companyId() !== pending.companyId || !this.canView()) return;
        this.selectedSupplier.set(updated);
        this.notificationService.success(
          `${updated.name} was ${pending.isActive ? 'activated' : 'deactivated'} successfully.`,
          { title: 'Supplier status updated' });
        this.loadSuppliers();
      },
      error: (error: HttpErrorResponse) => {
        if (version !== this.mutationRequestVersion ||
            this.companyId() !== pending.companyId || !this.canView()) return;
        this.notificationService.error(
          this.getErrorMessage(error, 'change supplier status'), { title: 'Supplier status change failed' });
      }
    });
  }

  // =========================================================
  // Workspace Reset and Request Cancellation
  // =========================================================

  private isValidCompany(companyId: number | null): companyId is number {
    return companyId !== null && Number.isSafeInteger(companyId) && companyId > 0;
  }

  private resetForCompanyChange(): void {
    this.cancelRequests();
    this.pendingStatus.set(null);
    this.pendingDuplicate.set(null);
    this.isLoadingSuppliers.set(false);
    this.isLoadingSupplierDetails.set(false);
    this.isLoadingGroups.set(false);
    this.isCreating.set(false);
    this.isUpdating.set(false);
    this.isChangingStatus.set(false);
    this.isCreateOpen.set(false);
    this.isEditOpen.set(false);
    this.createForm.reset();
    this.editForm.reset();
    this.selectedSupplier.set(null);
    this.selectedSupplierId.set(null);
    this.directoryError.set(null);
    this.supplierDetailsError.set(null);
    this.groupLookupError.set(false);
    this.groupOptions.set([]);
    this.groupSearch.set('');
    this.groupPage.set(1);
    this.groupTotalPages.set(0);
    this.searchName.set('');
    this.searchCode.set('');
    this.searchPhone.set('');
    this.selectedGroupId.set(null);
    this.selectedIsActive.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
    this.pageSize.set(20);
    this.clearDirectory();
    this.activeView.set('directory');
  }

  private clearDirectory(): void {
    this.suppliers.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
  }

  private cancelRequests(): void {
    this.cancelDirectoryRequest();
    this.cancelDetailsRequest();
    this.cancelGroupRequest();
    this.cancelMutationRequest();
  }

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

  private cancelGroupRequest(): void {
    ++this.groupRequestVersion;
    this.groupSubscription?.unsubscribe();
    this.groupSubscription = null;
  }

  private cancelMutationRequest(): void {
    ++this.mutationRequestVersion;
    this.mutationSubscription?.unsubscribe();
    this.mutationSubscription = null;
  }

  // =========================================================
  // Supplier Approval Status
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

  private isApprovalProfileEditable(status: SupplierApprovalStatus): boolean {
    return status === SupplierApprovalStatus.NotSubmitted ||
      status === SupplierApprovalStatus.Rejected;
  }

  private notifyApprovalProfileLocked(): void {
    this.notificationService.warning(
      'This supplier profile cannot be edited until its approval is reopened or its current status is verified.',
      { title: 'Supplier profile locked' });
  }

  // =========================================================
  // Error Handling
  // =========================================================

  private getErrorMessage(error: HttpErrorResponse, action: string): string {
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.status === 401 || error.status === 403) return 'You do not have permission to perform this action.';
    if (error.status === 404) return 'The requested company or supplier was not found. Refresh and try again.';
    if (error.status === 400) return 'Review the information you entered and try again.';
    if (error.status === 409) {
      if (error.error?.code === 'approval_profile_locked') {
        return 'The supplier profile is locked. Reopen its approval before editing.';
      }
      if (error.error?.code === 'supplier_group_unavailable') {
        return 'The selected group is unavailable. Choose an active supplier group.';
      }
      if (error.error?.code === 'possible_duplicate') {
        return 'A similar supplier already exists. Review the supplier directory.';
      }
      if (error.error?.code === 'concurrency_conflict' || action === 'change supplier status') {
        return 'This supplier was updated by another user. Refresh its details and try again.';
      }
      return 'Unable to save the supplier because of a conflict. Please refresh and try again.';
    }
    return `Unable to ${action}. Please try again.`;
  }
}