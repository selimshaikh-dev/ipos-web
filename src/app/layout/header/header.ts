import {
  Component,
  ElementRef,
  inject,
  signal,
  viewChild
} from '@angular/core';

import {
  NavigationEnd,
  Router
} from '@angular/router';

import { filter, timeout } from 'rxjs';

import {
  takeUntilDestroyed
} from '@angular/core/rxjs-interop';

import {
  AuthService
} from '../../core/auth/services/auth.service';

import {
  EffectivePermissionService
} from '../../core/authorization/effective-permission.service';

import {
  NotificationService
} from '../../core/notifications/notification.service';

import {
  WorkspaceContextService
} from '../../core/workspace/services/workspace-context.service';

@Component({
  selector: 'app-header',
  standalone: true,
  templateUrl: './header.html',
  styleUrl: './header.scss',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape($event)'
  }
})
export class Header {

  private readonly authService = inject(AuthService);

  private readonly permissions =
    inject(EffectivePermissionService);

  private readonly workspace =
    inject(WorkspaceContextService);

  private readonly notifications =
    inject(NotificationService);

  private readonly router = inject(Router);

  private readonly userMenuWrapper =
    viewChild<ElementRef<HTMLElement>>('userMenuWrapper');

  private readonly userMenuTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('userMenuTrigger');

  private readonly currentUrl = signal(this.router.url);

  protected readonly pageContext = () => {
    const path = this.currentUrl()
      .split(/[?#]/, 1)[0]
      .replace(/\/$/, '') || '/';

    switch (path) {

      case '/platform':
        return {
          title: 'Platform Dashboard',
          subtitle: 'System Administration'
        };

      case '/settings/organization/company-management':
        return {
          title: 'Company Management',
          subtitle: 'Platform / Organization'
        };

      case '/settings/organization/branch-management':
        return {
          title: 'Branch Management',
          subtitle: 'Settings / Organization'
        };

      case '/dashboard':
        return {
          title: 'Dashboard',
          subtitle: 'Business Overview'
        };

      default:
        return {
          title: 'iPOS',
          subtitle: 'Business Management'
        };
    }
  };

  // The POS Terminal route is not implemented yet.
  protected readonly showNewSale = () => false;

  constructor() {
    this.router.events
      .pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd
        ),
        takeUntilDestroyed()
      )
      .subscribe(event => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.closeUserMenu();
      });
  }

  protected get currentUser() {
    return this.authService.getCurrentUser();
  }

  protected readonly isUserMenuOpen = signal(false);

  protected readonly isSigningOut = signal(false);

  protected toggleUserMenu(): void {
    if (this.isSigningOut()) {
      return;
    }

    this.isUserMenuOpen.update(isOpen => !isOpen);
  }

  protected closeUserMenu(): void {
    this.isUserMenuOpen.set(false);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (
      !this.isUserMenuOpen() ||
      this.isSigningOut()
    ) {
      return;
    }

    const wrapper =
      this.userMenuWrapper()?.nativeElement;

    if (
      wrapper &&
      event.target instanceof Node &&
      !wrapper.contains(event.target)
    ) {
      this.closeUserMenu();
    }
  }

  protected onMenuFocusOut(event: FocusEvent): void {
    if (
      !this.isUserMenuOpen() ||
      this.isSigningOut()
    ) {
      return;
    }

    const wrapper =
      this.userMenuWrapper()?.nativeElement;

    if (
      wrapper &&
      event.relatedTarget instanceof Node &&
      !wrapper.contains(event.relatedTarget)
    ) {
      this.closeUserMenu();
    }
  }

  protected onEscape(event: Event): void {
    if (
      !this.isUserMenuOpen() ||
      this.isSigningOut()
    ) {
      return;
    }

    event.preventDefault();

    this.closeUserMenu();

    this.userMenuTrigger()
      ?.nativeElement
      .focus();
  }

  protected logout(): void {
    if (this.isSigningOut()) {
      return;
    }

    this.isSigningOut.set(true);

    this.authService
      .logout()
      .pipe(
        timeout({
          first: 15_000
        })
      )
      .subscribe({

        next: () => {
          this.finishLogout();
        },

        error: () => {
          this.authService.clearLocalSession();

          this.notifications.warning(
            'Your local session has been cleared, but the server sign-out could not be confirmed.',
            {
              title: 'Signed out locally'
            }
          );

          this.finishLogout();
        }
      });
  }

  private finishLogout(): void {
    this.closeUserMenu();

    void this.router
      .navigateByUrl('/login')
      .then(
        () => this.isSigningOut.set(false),
        () => this.isSigningOut.set(false)
      );
  }

  protected get userInitials(): string {
    const name =
      this.currentUser?.fullName?.trim();

    if (!name) {
      return 'U';
    }

    const parts = name
      .split(/\s+/)
      .filter(Boolean);

    if (parts.length === 1) {
      return parts[0]
        .substring(0, 2)
        .toUpperCase();
    }

    return (
      parts[0][0] +
      parts[parts.length - 1][0]
    ).toUpperCase();
  }

  protected get accountRoles(): string {
    const roles =
      this.currentUser?.roles ?? [];

    const names = [
      ...new Set(
        roles
          .map(role => role.trim())
          .filter(Boolean)
      )
    ];

    return names.length
      ? names.join(', ')
      : 'Not assigned';
  }

  private get workspaceScope():
    'platform' | 'company' | 'branch' | null {

    // The current route determines the active
    // workspace independently of account roles.
    this.currentUrl();

    let route =
      this.router.routerState.snapshot.root;

    let scope: unknown =
      route.data['workspaceScope'];

    while (route.firstChild) {
      route = route.firstChild;

      scope =
        route.data['workspaceScope'] ?? scope;
    }

    return (
      scope === 'platform' ||
      scope === 'branch' ||
      scope === 'company'
    )
      ? scope
      : null;
  }

  protected get workspaceCaption(): string {
    switch (this.workspaceScope) {

      case 'platform':
        return 'Platform workspace';

      case 'branch':
        return 'Branch workspace';

      case 'company':
        return 'Company workspace';

      default:
        return 'Signed in';
    }
  }

  protected get workspaceName(): string {
    switch (this.workspaceScope) {

      case 'company':
        return this.workspace.companyDisplayName();

      case 'branch':
        return this.workspace.branchDisplayName();

      case 'platform':
        return 'Platform administration';

      default:
        return 'No workspace selected';
    }
  }

  protected get isPlatformWorkspace(): boolean {
    return this.workspaceScope === 'platform';
  }

  protected get workspaceRoleNames():
    readonly string[] | null {

    switch (this.workspaceScope) {

      case 'company':
        return this.permissions.companyRoleNames();

      case 'branch':
        return this.permissions.branchRoleNames();

      default:
        return null;
    }
  }

  protected get workspaceRoleDetails(): string {
    const scope = this.workspaceScope;

    if (scope === 'platform') {
      return this.accountRoles;
    }

    if (scope === null) {
      return 'Select a workspace';
    }

    if (!this.workspace.companyId()) {
      return 'Select a company';
    }

    if (
      scope === 'branch' &&
      !this.workspace.branchId()
    ) {
      return 'Select a branch';
    }

    const status =
      scope === 'branch'
        ? this.permissions.branchStatus()
        : this.permissions.companyStatus();

    if (status === 'error') {
      return 'Role information unavailable';
    }

    if (status !== 'ready') {
      return 'Checking workspace access';
    }

    const names = this.workspaceRoleNames;

    if (names === null) {
      return 'Role information unavailable';
    }

    return names.length
      ? names.join(', ')
      : 'No assigned roles';
  }

  protected get workspaceRoleCaption(): string {
    if (this.workspaceScope === 'platform') {
      return this.accountRoles;
    }

    const names = this.workspaceRoleNames;

    if (names === null) {
      return this.workspaceCaption;
    }

    if (names.length === 0) {
      return 'No assigned roles';
    }

    return names.length > 1
      ? `${names[0]} +${names.length - 1}`
      : names[0];
  }
}