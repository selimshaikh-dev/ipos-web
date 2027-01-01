import {
  ChangeDetectionStrategy, Component, DestroyRef, WritableSignal, computed, effect, inject, signal, untracked
} from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { A11yModule } from '@angular/cdk/a11y';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';
import { AuthService } from '../../../../../core/auth/services/auth.service';
import { WorkspaceContextService } from '../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../core/authorization/effective-permission.service';
import { PermissionCode, PermissionCodes } from '../../../../../core/authorization/permission-registry';
import { NotificationService } from '../../../../../core/notifications/notification.service';
import { SupplierQuotationService } from '../../service/supplier-quotation.service';
import { SupplierQuotation, SupplierQuotationStatus, SupplierQuotationAction, SupplierQuotationTaxMode,
  SupplierQuotationListItem, SupplierQuotationPage, SupplierQuotationQuery, SupplierQuotationRfq,
  SupplierQuotationRfqLine, SupplierQuotationSupplier, SupplierQuotationLookup, SupplierQuotationBranch,
  SupplierQuotationDraft, SupplierQuotationOffer } from '../../models/supplier-quotation.model';

type Mode = 'list' | 'detail' | 'create' | 'edit' | 'revision';
type Channel = 'branches' | 'list' | 'detail' | 'lookup' | 'source' | 'write';
interface Scope { company: number; branch: number; generation: number; signature: string; }
interface Filters { search: string; status: string; dateFrom: string; dateTo: string; }
interface DraftFields { quotationDate: string; validUntil: string; externalReference: string;
  deliveryLeadDays: string; paymentTerms: string; notes: string; freightAmount: string; otherCharges: string; }
interface OfferRow extends SupplierQuotationRfqLine {
  quoted: boolean; quantity: string; unitPrice: string; discount: string; vat: string;
  taxMode: SupplierQuotationTaxMode; notes: string;
}
interface Amounts { gross: bigint; discount: bigint; net: bigint; vat: bigint; total: bigint; }
const zeroAmounts = (): Amounts => ({ gross: 0n, discount: 0n, net: 0n, vat: 0n, total: 0n });
const emptyFilters = (): Filters => ({ search: '', status: '', dateFrom: '', dateTo: '' });
const emptyDraft = (): DraftFields => ({ quotationDate: '', validUntil: '', externalReference: '',
  deliveryLeadDays: '', paymentTerms: '', notes: '', freightAmount: '0', otherCharges: '0' });
const maxSafeCents = BigInt(Number.MAX_SAFE_INTEGER);

// Fixed-point estimate, matching the backend's non-negative, midpoint-away-from-zero rounding.
// The backend remains the final authority and recalculates every persisted amount.
function scaled(value: string, places: number): bigint | null {
  const text = value.trim();
  if (!new RegExp('^\\d{1,14}(?:\\.\\d{1,' + places + '})?$').test(text)) return null;
  const [whole, fractional = ''] = text.split('.');
  const result = BigInt(whole) * (10n ** BigInt(places)) + BigInt(fractional.padEnd(places, '0') || '0');
  // Reject values which cannot make a lossless decimal round trip through JSON.
  if (result > maxSafeCents || Number(text).toFixed(places) !==
      whole.replace(/^0+(?=\d)/, '') + '.' + fractional.padEnd(places, '0')) return null;
  return result;
}
function rounded(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}
function estimate(row: OfferRow): Amounts | null {
  if (!row.quoted) return zeroAmounts();
  const qty = scaled(row.quantity, 4); const price = scaled(row.unitPrice, 4);
  const discount = scaled(row.discount, 4); const vat = scaled(row.vat, 4);
  const requested = scaled(String(row.requestedQuantity), 4);
  const conversion = scaled(String(row.conversionFactor), 4);
  if (qty === null || qty <= 0n || price === null || discount === null || vat === null ||
      requested === null || qty > requested || conversion === null || conversion <= 0n ||
      qty * conversion % 10000n !== 0n || qty * conversion / 10000n > maxSafeCents || discount > 1000000n || vat > 1000000n ||
      (row.taxMode !== SupplierQuotationTaxMode.Exclusive && row.taxMode !== SupplierQuotationTaxMode.Inclusive)) return null;
  const gross = rounded(qty * price, 1000000n);
  const discountValue = rounded(gross * discount, 1000000n);
  const after = gross - discountValue;
  const vatValue = rounded(after * vat, row.taxMode === SupplierQuotationTaxMode.Inclusive ? 1000000n + vat : 1000000n);
  const net = row.taxMode === SupplierQuotationTaxMode.Inclusive ? after - vatValue : after;
  const total = net + vatValue;
  return gross > maxSafeCents || total > maxSafeCents ? null : { gross, discount: discountValue, net, vat: vatValue, total };
}

@Component({
  selector: 'app-supplier-quotations',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, NgTemplateOutlet, A11yModule],
  templateUrl: './supplier-quotations.html',
  styleUrl: './supplier-quotations.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierQuotations {
  private readonly api = inject(SupplierQuotationService);
  private readonly auth = inject(AuthService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly permissions = inject(EffectivePermissionService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly codes = PermissionCodes.supplierQuotations;
  readonly companyScope = inject(ActivatedRoute).snapshot.data['workspaceScope'] === 'company';
  readonly companyId = this.workspace.companyId;
  readonly companyName = this.workspace.companyName;
  readonly branchId = computed(() => this.companyScope ? 0 : this.workspace.branchId());
  readonly branchName = this.workspace.branchName;
  readonly permissionStatus = this.companyScope ? this.permissions.companyStatus : this.permissions.branchStatus;
  private has(code: PermissionCode): boolean {
    return this.companyScope ? this.permissions.hasCompanyPermission(code) : this.permissions.hasBranchPermission(code);
  }
  readonly canView = computed(() => this.has(this.codes.view));
  readonly canCreate = computed(() => this.canView() && this.has(this.codes.create));
  readonly canUpdate = computed(() => this.canView() && this.has(this.codes.update));
  readonly canRevise = computed(() => this.canView() && this.has(this.codes.revise));
  readonly canReceive = computed(() => this.canView() && this.has(this.codes.receive));
  readonly canCancel = computed(() => this.canView() && this.has(this.codes.cancel));
  readonly canWithdraw = computed(() => this.canView() && this.has(this.codes.withdraw));
  private readonly signature = computed(() =>
    [this.canView(), this.canCreate(), this.canUpdate(), this.canRevise(), this.canReceive(), this.canCancel(), this.canWithdraw()].join(':'));
  private readonly user = computed(() => {
    this.auth.sessionGenerationSignal();
    return this.auth.getCurrentUser()?.userId?.toLowerCase() ?? null;
  });
  private readonly activeScope = signal<Scope | null>(null);
  readonly ready = computed(() => !!this.getScope());
  readonly Status = SupplierQuotationStatus;
  readonly Action = SupplierQuotationAction;
  readonly Tax = SupplierQuotationTaxMode;
  readonly statuses = [
    { value: this.Status.Draft, label: 'Draft' }, { value: this.Status.Received, label: 'Received' },
    { value: this.Status.Superseded, label: 'Superseded' }, { value: this.Status.Withdrawn, label: 'Withdrawn' },
    { value: this.Status.Cancelled, label: 'Cancelled' }
  ];
  readonly mode = signal<Mode>('list');
  readonly editor = computed(() => ['create','edit','revision'].includes(this.mode()));
  readonly list = signal<SupplierQuotationPage | null>(null);
  readonly detail = signal<SupplierQuotation | null>(null);
  readonly detailTarget = signal<{ id: number; branchId: number } | null>(null);
  readonly branches = signal<SupplierQuotationBranch[]>([]);
  readonly directoryBranch = signal(0);
  readonly branchesLoading = signal(false);
  readonly branchesFailed = signal(false);
  readonly listLoading = signal(false);
  readonly listFailed = signal(false);
  readonly detailLoading = signal(false);
  readonly detailFailed = signal(false);
  readonly lookupLoading = signal(false);
  readonly lookupFailed = signal(false);
  readonly sourceLoading = signal(false);
  readonly sourceFailed = signal(false);
  readonly saving = signal(false);
  readonly lookup = signal<SupplierQuotationLookup | null>(null);
  readonly source = signal<SupplierQuotationRfq | null>(null);
  readonly supplierOptions = signal<SupplierQuotationSupplier[]>([]);
  readonly selectedSupplier = signal<SupplierQuotationSupplier | null>(null);
  readonly sourceSearch = signal('');
  readonly productSearch = signal('');
  readonly businessDate = signal('');
  readonly fields = signal<DraftFields>(emptyDraft());
  readonly rows = signal<OfferRow[]>([]);
  readonly filters = signal<Filters>(emptyFilters());
  readonly dirty = signal(false);
  readonly action = signal<SupplierQuotationAction | null>(null);
  readonly receivedOn = signal('');
  readonly remarks = signal('');
  readonly discardRequested = signal(false);
  readonly detailTab = signal<'products' | 'history'>('products');
  readonly sourceStep = signal<'rfq' | 'supplier' | 'offer'>('rfq');
  readonly ownDraft = computed(() => {
    const doc = this.detail()?.document;
    return !!doc && doc.status === this.Status.Draft && !!this.user() && doc.preparedByUserId.toLowerCase() === this.user();
  });
  readonly mayEdit = computed(() => this.ownDraft() && this.canUpdate());
  readonly mayRevise = computed(() => this.detail()?.document.status === this.Status.Received && this.canRevise());
  readonly filteredRows = computed(() => {
    const term = this.productSearch().trim().toLowerCase();
    return this.rows().filter(row => !term || row.productName.toLowerCase().includes(term) || row.sku.toLowerCase().includes(term));
  });
  readonly filteredDetails = computed(() => {
    const term = this.productSearch().trim().toLowerCase();
    return (this.detail()?.lines ?? []).filter(row => !term || row.productName.toLowerCase().includes(term) || row.sku.toLowerCase().includes(term));
  });
  readonly totals = computed(() => {
    const sum = zeroAmounts();
    let valid = true, count = 0;
    for (const row of this.rows()) {
      if (!row.quoted) continue;
      count++;
      const amount = estimate(row);
      if (!amount) { valid = false; continue; }
      sum.gross += amount.gross; sum.discount += amount.discount; sum.net += amount.net;
      sum.vat += amount.vat; sum.total += amount.total;
    }
    const freight = scaled(this.fields().freightAmount, 2);
    const other = scaled(this.fields().otherCharges, 2);
    if (freight === null || other === null) valid = false;
    const total = sum.total + (freight ?? 0n) + (other ?? 0n);
    if ([sum.gross, sum.discount, sum.net, sum.vat, total].some(v => v > maxSafeCents)) valid = false;
    return { valid, count, gross: Number(sum.gross)/100, discount: Number(sum.discount)/100,
      net: Number(sum.net)/100, vat: Number(sum.vat)/100, total: Number(total)/100 };
  });
  readonly quotationDateMax = computed(() => {
    const date = this.businessDate();
    const deadline = this.source()?.quotationDeadline ?? '';
    return date && deadline ? (date < deadline ? date : deadline) : date || deadline;
  });
  private query: SupplierQuotationQuery = { search: '', status: null, dateFrom: '', dateTo: '', pageNumber: 1, pageSize: 20 };
  private appliedSourceSearch = '';
  private creationKey = '';
  private pendingSource: { id: number; branchId: number } | null = null;
  private readonly requests = new Map<Channel, Subscription>();
  private readonly requestIds = new Map<Channel, number>();

  constructor() {
    effect(() => {
      const company = this.companyId(), branch = this.branchId(), generation = this.auth.sessionGenerationSignal();
      const signature = this.signature(), allowed = this.canView(), status = this.permissionStatus();
      const initialized = this.workspace.isInitialized(), authenticated = this.auth.hasSessionIdentity();
      untracked(() => {
        if (this.activeScope() && this.saving()) this.notifications.info('Workspace access changed during a save. Verify the quotation before retrying.');
        else if (this.activeScope() && this.dirty()) this.notifications.warning('Workspace access changed. Unsaved quotation changes were discarded.');
        this.reset();
        if (initialized && authenticated && allowed && status === 'ready' && typeof company === 'number' && company > 0 &&
          typeof branch === 'number' && (this.companyScope || branch > 0)) {
          this.activeScope.set({ company, branch, generation, signature });
          if (this.companyScope) this.loadBranches();
          this.loadList();
        }
      });
    });
    this.destroyRef.onDestroy(() => this.reset());
  }
  private getScope(): Scope | null {
    const s = this.activeScope();
    return s && this.companyId() === s.company && this.branchId() === s.branch &&
      this.auth.sessionGenerationSignal() === s.generation && this.signature() === s.signature &&
      this.permissionStatus() === 'ready' && this.canView() && this.auth.hasSessionIdentity() &&
      this.workspace.isInitialized() ? s : null;
  }
  private cancel(channel: Channel): void {
    this.requestIds.set(channel, (this.requestIds.get(channel) ?? 0) + 1);
    this.requests.get(channel)?.unsubscribe();
    this.requests.delete(channel);
  }
  private run<T>(channel: Channel, observable: Observable<T>, loading: WritableSignal<boolean>, next: (data: T) => void,
    error?: () => void): void {
    const scope = this.getScope();
    if (!scope) return;
    this.cancel(channel);
    const id = this.requestIds.get(channel)!;
    const active = () => this.getScope() === scope && this.requestIds.get(channel) === id;
    loading.set(true);
    const sub = observable.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (active()) loading.set(false);
    })).subscribe({
      next: value => { if (active()) next(value); },
      error: (e: HttpErrorResponse) => {
        if (!active()) return;
        error?.();
        const message = typeof e.error?.message === 'string' ? e.error.message :
          e.status === 409 ? 'The quotation has changed. Reload the record before retrying.' :
          e.status === 403 ? 'You do not have permission to perform this action.' :
          e.status === 0 ? 'Unable to connect to the server.' : 'The request could not be completed. Try again.';
        this.notifications.error(message);
        if (channel === 'write' && (e.status === 0 || e.status >= 500))
          this.notifications.info('The result could not be confirmed. Verify the directory before retrying.');
      }
    });
    if (active()) this.requests.set(channel, sub); else sub.unsubscribe();
  }
  private cancelEditor(): void {
    for (const c of ['lookup','source'] as const) this.cancel(c);
    this.lookupLoading.set(false); this.sourceLoading.set(false); this.lookupFailed.set(false); this.sourceFailed.set(false);
    this.lookup.set(null); this.source.set(null); this.supplierOptions.set([]); this.selectedSupplier.set(null);
    this.fields.set(emptyDraft()); this.rows.set([]); this.sourceSearch.set(''); this.productSearch.set('');
    this.businessDate.set(''); this.pendingSource = null; this.sourceStep.set('rfq'); this.creationKey = '';
    this.appliedSourceSearch = ''; this.dirty.set(false); this.discardRequested.set(false);
  }
  private reset(): void {
    this.activeScope.set(null);
    for (const c of ['branches','list','detail','lookup','source','write'] as const) this.cancel(c);
    this.cancelEditor(); this.mode.set('list'); this.list.set(null); this.detail.set(null); this.detailTarget.set(null);
    this.branches.set([]); this.directoryBranch.set(0); this.filters.set(emptyFilters());
    this.query = { search: '', status: null, dateFrom: '', dateTo: '', pageNumber: 1, pageSize: 20 };
    this.listLoading.set(false); this.detailLoading.set(false); this.saving.set(false); this.branchesLoading.set(false);
    this.listFailed.set(false); this.detailFailed.set(false); this.branchesFailed.set(false); this.action.set(null);
    this.receivedOn.set(''); this.remarks.set(''); this.detailTab.set('products');
  }
  statusLabel(status: SupplierQuotationStatus | null): string { return this.statuses.find(x => x.value === status)?.label ?? '—'; }
  taxLabel(tax: SupplierQuotationTaxMode): string { return tax === this.Tax.Inclusive ? 'Inclusive' : 'Exclusive'; }
  actionLabel(action: SupplierQuotationAction | null): string {
    return action === this.Action.Receive ? 'Record received' : action === this.Action.Cancel ? 'Cancel quotation' : 'Withdraw quotation';
  }
  updateFilter<K extends keyof Filters>(key: K, value: Filters[K]): void { this.filters.update(f => ({ ...f, [key]: value })); }
  loadBranches(): void {
    const scope = this.getScope(); if (!scope || !this.companyScope) return;
    this.branchesFailed.set(false);
    this.run('branches', this.api.getBranches(scope.company), this.branchesLoading, branches => {
      this.branches.set(branches);
      if (this.directoryBranch() && !branches.some(b => b.id === this.directoryBranch())) {
        this.directoryBranch.set(0); this.query = { ...this.query, pageNumber: 1 }; this.loadList();
      }
    }, () => this.branchesFailed.set(true));
  }
  selectBranch(value: string | number): void {
    const id = Number(value);
    if (!this.getScope() || !this.companyScope || (id !== 0 && !this.branches().some(x => x.id === id))) return;
    this.directoryBranch.set(id); this.query = { ...this.query, pageNumber: 1 }; this.loadList();
  }
  applyFilters(): void {
    if (!this.getScope()) return;
    const f = this.filters();
    if (f.dateFrom && f.dateTo && f.dateFrom > f.dateTo) {
      this.notifications.warning('Date from cannot be later than date to.'); return;
    }
    const status = f.status ? Number(f.status) as SupplierQuotationStatus : null;
    if (status !== null && !this.statuses.some(s => s.value === status)) return;
    this.query = { ...this.query, ...f, status, pageNumber: 1 };
    this.loadList();
  }
  clearFilters(): void {
    if (!this.getScope()) return;
    this.filters.set(emptyFilters()); this.directoryBranch.set(0);
    this.query = { search: '', status: null, dateFrom: '', dateTo: '', pageNumber: 1, pageSize: this.query.pageSize };
    this.loadList();
  }
  loadList(): void {
    const s = this.getScope(); if (!s) return;
    const branch = this.companyScope ? this.directoryBranch() : s.branch;
    this.list.set(null); this.listFailed.set(false);
    this.run('list', this.api.getQuotations(s.company, branch, this.query, this.companyScope), this.listLoading, result => {
      if ((branch > 0 && result.items.some(x => x.branchId !== branch))) {
        this.listFailed.set(true); this.notifications.error('The quotation directory response could not be verified.'); return;
      }
      if (result.pageNumber > result.totalPages && result.totalPages > 0) {
        this.query = { ...this.query, pageNumber: result.totalPages }; this.loadList(); return;
      }
      this.list.set(result);
    }, () => this.listFailed.set(true));
  }
  page(delta: number): void {
    const list = this.list(); if (!list || this.listLoading()) return;
    const next = list.pageNumber + delta;
    if (next < 1 || next > list.totalPages) return;
    this.query = { ...this.query, pageNumber: next }; this.loadList();
  }
  changePageSize(value: string | number): void {
    const size = Number(value); if (![20,50,100].includes(size)) return;
    this.query = { ...this.query, pageNumber: 1, pageSize: size }; this.loadList();
  }
  openDetail(item: Pick<SupplierQuotationListItem,'id'|'branchId'>): void {
    const s = this.getScope();
    if (!s || this.saving() || item.id <= 0 || item.branchId <= 0 || (!this.companyScope && item.branchId !== s.branch)) return;
    this.cancelEditor(); this.cancel('list'); this.listLoading.set(false);
    this.detail.set(null); this.detailTarget.set({ id: item.id, branchId: item.branchId });
    this.mode.set('detail'); this.detailTab.set('products'); this.action.set(null);
    this.reloadDetail();
  }
  private matches(data: SupplierQuotation, branch: number, id?: number): boolean {
    return !!data?.document && data.document.branchId === branch && data.document.id > 0 &&
      (id === undefined || data.document.id === id) && data.document.currencyCode === 'BDT' && !!data.rowVersion;
  }
  reloadDetail(): void {
    const s = this.getScope(), target = this.detailTarget();
    if (!s || !target || this.saving() || this.mode() !== 'detail') return;
    this.detail.set(null); this.detailFailed.set(false);
    this.run('detail', this.api.getById(s.company, target.branchId, target.id, this.companyScope), this.detailLoading, result => {
      if (!this.matches(result, target.branchId, target.id)) {
        this.detailFailed.set(true); this.notifications.error('The quotation response could not be verified.'); return;
      }
      this.detail.set(result);
    }, () => this.detailFailed.set(true));
  }
  startCreate(): void {
    if (!this.getScope() || !this.canCreate() || this.saving()) return;
    this.cancelEditor(); this.cancel('detail'); this.cancel('list'); this.listLoading.set(false);
    this.detail.set(null); this.detailTarget.set(null); this.mode.set('create');
    this.creationKey = crypto.randomUUID(); this.searchRfqs();
  }
  searchRfqs(): void {
    if (this.mode() !== 'create' || this.sourceStep() !== 'rfq' || this.sourceLoading()) return;
    this.appliedSourceSearch = this.sourceSearch().trim(); this.loadRfqs(1);
  }
  private loadRfqs(page: number): void {
    const s = this.getScope(); if (!s || !this.canCreate()) return;
    this.lookup.set(null); this.lookupFailed.set(false);
    const branch = this.companyScope ? this.directoryBranch() : s.branch;
    this.run('lookup', this.api.getLookups(s.company, branch, this.companyScope, this.appliedSourceSearch, page), this.lookupLoading, result => {
      if (branch > 0 && result.items.some(x => x.branchId !== branch)) {
        this.lookupFailed.set(true); this.notifications.error('The RFQ lookup response could not be verified.'); return;
      }
      this.lookup.set(result); this.businessDate.set(result.businessDate);
    }, () => this.lookupFailed.set(true));
  }
  lookupPage(delta: number): void {
    const l = this.lookup(); if (!l || this.lookupLoading()) return;
    const page = l.pageNumber + delta; if (page >= 1 && page <= l.totalPages) this.loadRfqs(page);
  }
  chooseRfq(rfq: SupplierQuotationRfq): void {
    if (!this.getScope() || !this.canCreate() || this.mode() !== 'create' || this.sourceLoading() || this.saving()) return;
    if (!this.lookup()?.items.some(x => x.id === rfq.id && x.branchId === rfq.branchId)) return;
    this.pendingSource = { id: rfq.id, branchId: rfq.branchId };
    this.loadSource();
  }
  retrySource(): void { if (!this.sourceLoading() && this.pendingSource) this.loadSource(); }
  private loadSource(): void {
    const s = this.getScope(), target = this.pendingSource;
    if (!s || !target || !this.editor() || this.saving() || (!this.companyScope && target.branchId !== s.branch)) return;
    this.sourceFailed.set(false); this.source.set(null); this.supplierOptions.set([]); this.selectedSupplier.set(null);
    this.run('source', this.api.getLookups(s.company, target.branchId, this.companyScope, '', 1, target.id), this.sourceLoading, result => {
      const rfq = result.selectedRfq;
      if (!rfq || rfq.id !== target.id || rfq.branchId !== target.branchId) {
        this.sourceFailed.set(true); this.notifications.error('The RFQ details could not be verified.'); return;
      }
      this.source.set(rfq); this.businessDate.set(result.businessDate); this.supplierOptions.set(result.suppliers);
      const current = this.detail();
      const existing = new Map((current?.lines ?? []).map(x => [x.rfqLineId, x]));
      this.rows.set(result.lines.map(line => {
        const quote = existing.get(line.id);
        return { ...line, quoted: !!quote || this.mode() === 'create',
          quantity: String(quote?.offeredQuantity ?? line.requestedQuantity),
          unitPrice: quote ? String(quote.unitPrice) : '', discount: String(quote?.discountPercent ?? 0),
          vat: String(quote?.vatPercent ?? 0), taxMode: quote?.taxMode ?? this.Tax.Exclusive, notes: quote?.notes ?? '' };
      }));
      if (this.mode() === 'create') {
        const date = result.businessDate <= rfq.quotationDeadline ? result.businessDate : rfq.quotationDeadline;
        this.fields.set({ ...emptyDraft(), quotationDate: date });
        this.sourceStep.set('supplier'); this.dirty.set(false);
      } else if (current) {
        const supplier = result.suppliers.find(x => x.id === current.document.supplierId);
        if (!supplier || !supplier.eligible || current.lines.some(x => !result.lines.some(l => l.id === x.rfqLineId)) ||
            (this.mode() === 'revision' && (supplier.draftId !== null || supplier.receivedId !== current.document.id)) ||
            (this.mode() === 'edit' && supplier.draftId !== current.document.id)) {
          this.sourceFailed.set(true); this.notifications.warning('This quotation is no longer eligible for editing or revision. Return to the directory.');
          return;
        }
        this.selectedSupplier.set(supplier); this.sourceStep.set('offer');
      }
    }, () => this.sourceFailed.set(true));
  }
  chooseSupplier(item: SupplierQuotationSupplier): void {
    if (!this.getScope() || this.mode() !== 'create' || !this.canCreate() || !this.source() || this.saving()) return;
    if (!this.supplierOptions().some(x => x.id === item.id) || !item.eligible) return;
    if (item.draftId || item.receivedId) {
      this.notifications.info('A quotation already exists for this supplier. Open it to continue.'); return;
    }
    this.selectedSupplier.set(item); this.sourceStep.set('offer'); this.dirty.set(true);
  }
  openExistingSupplier(item: SupplierQuotationSupplier): void {
    const source = this.source(); const id = item.draftId ?? item.receivedId;
    if (!source || !id || this.dirty() || !this.supplierOptions().some(x => x.id === item.id)) return;
    this.openDetail({ id, branchId: source.branchId });
  }
  backToRfq(): void {
    if (this.mode() !== 'create' || this.saving() || this.dirty()) return;
    this.source.set(null); this.supplierOptions.set([]); this.selectedSupplier.set(null);
    this.sourceStep.set('rfq'); this.sourceFailed.set(false); this.pendingSource = null;
    if (!this.lookup()) this.searchRfqs();
  }
  startEdit(revision: boolean): void {
    const current = this.detail();
    if (!this.getScope() || !current || this.saving() || (revision ? !this.mayRevise() : !this.mayEdit())) return;
    this.cancelEditor();
    this.mode.set(revision ? 'revision' : 'edit'); this.sourceStep.set('offer');
    this.creationKey = revision ? crypto.randomUUID() : '';
    this.fields.set({ quotationDate: current.document.quotationDate, validUntil: current.document.validUntil,
      externalReference: current.document.externalReference, deliveryLeadDays: current.deliveryLeadDays === null ? '' : String(current.deliveryLeadDays),
      paymentTerms: current.paymentTerms ?? '', notes: current.notes ?? '',
      freightAmount: String(current.freightAmount), otherCharges: String(current.otherCharges) });
    this.pendingSource = { id: current.document.rfqId, branchId: current.document.branchId };
    this.loadSource();
  }
  changeField<K extends keyof DraftFields>(key: K, value: DraftFields[K]): void {
    if (!this.editor() || this.saving() || this.sourceLoading()) return;
    this.fields.update(x => ({ ...x, [key]: value })); this.dirty.set(true);
  }
  changeRow<K extends 'quoted'|'quantity'|'unitPrice'|'discount'|'vat'|'taxMode'|'notes'>(id: number, key: K, value: OfferRow[K]): void {
    if (!this.editor() || this.saving() || this.sourceLoading()) return;
    this.rows.update(rows => rows.map(x => x.id === id ? { ...x, [key]: value } : x));
    this.dirty.set(true);
  }
  lineEstimate(row: OfferRow): number | null {
    const result = estimate(row); return row.quoted && result ? Number(result.total)/100 : null;
  }
  private makeDraft(): SupplierQuotationDraft | null {
    const f = this.fields(), source = this.source(), total = this.totals();
    if (!source || !this.selectedSupplier() || this.sourceFailed() || this.sourceLoading()) return null;
    if (!f.externalReference.trim() || f.externalReference.trim().length > 100) {
      this.notifications.warning('Enter the supplier quotation reference (up to 100 characters).'); return null;
    }
    if (!f.quotationDate || f.quotationDate < source.businessDate || f.quotationDate > this.quotationDateMax() ||
        !f.validUntil || f.validUntil < f.quotationDate) {
      this.notifications.warning('Enter dates within the RFQ period and a valid expiry date.'); return null;
    }
    const days = f.deliveryLeadDays.trim() ? Number(f.deliveryLeadDays) : null;
    if ((days !== null && (!/^\d+$/.test(f.deliveryLeadDays.trim()) || !Number.isInteger(days) || days < 0 || days > 3650)) ||
      f.paymentTerms.trim().length > 500 || f.notes.trim().length > 1000) {
      this.notifications.warning('Check delivery lead time, payment terms and notes.'); return null;
    }
    const selected = this.rows().filter(x => x.quoted);
    if (selected.length > 500 || selected.some(x => x.notes.trim().length > 500) || !total.valid) {
      this.notifications.warning('Check quoted quantities, unit prices, discount, VAT, conversion and charges. Enter amounts within supported precision.'); return null;
    }
    const offers: SupplierQuotationOffer[] = selected.map(row => ({
      requestForQuotationLineId: row.id, offeredQuantity: Number(row.quantity), unitPrice: Number(row.unitPrice),
      discountPercent: Number(row.discount), vatPercent: Number(row.vat), taxMode: row.taxMode, notes: row.notes.trim() || null
    }));
    // Drafts may be incomplete; receipt requires products, delivery terms and payment terms.
    return { quotationDate: f.quotationDate, validUntil: f.validUntil, externalReference: f.externalReference.trim(),
      deliveryLeadDays: days, paymentTerms: f.paymentTerms.trim() || null, notes: f.notes.trim() || null,
      freightAmount: Number(f.freightAmount), otherCharges: Number(f.otherCharges), offers };
  }
  saveDraft(): void {
    const s = this.getScope(), source = this.source(), supplier = this.selectedSupplier(), mode = this.mode(), current = this.detail();
    if (!s || !source || !supplier || this.sourceStep() !== 'offer' || this.saving() || this.sourceLoading() ||
        (mode === 'create' && !this.canCreate()) || (mode === 'edit' && !this.mayEdit()) ||
        (mode === 'revision' && !this.mayRevise()) || !this.editor() ||
        (!this.companyScope && source.branchId !== s.branch)) return;
    const draft = this.makeDraft(); if (!draft) return;
    let observable: Observable<SupplierQuotation>;
    if (mode === 'create') observable = this.api.create(s.company, source.branchId,
      { creationKey: this.creationKey, requestForQuotationId: source.id, supplierId: supplier.id, draft }, this.companyScope);
    else if (!current) return;
    else if (mode === 'edit') observable = this.api.update(s.company, source.branchId, current.document.id,
      { rowVersion: current.rowVersion, draft }, this.companyScope);
    else observable = this.api.revise(s.company, source.branchId, current.document.id,
      { rowVersion: current.rowVersion, creationKey: this.creationKey, draft }, this.companyScope);
    this.run('write', observable, this.saving, result => {
      if (!this.matches(result, source.branchId, mode === 'edit' ? current?.document.id : undefined) ||
        result.document.rfqId !== source.id || result.document.supplierId !== supplier.id) {
        this.notifications.error('The save response could not be verified. Verify the directory before retrying.'); return;
      }
      this.cancelEditor(); this.detail.set(result); this.detailTarget.set({ id: result.document.id, branchId: result.document.branchId });
      this.mode.set('detail'); this.detailTab.set('products'); this.notifications.success(mode === 'revision' ? 'Revision draft created.' : 'Quotation draft saved.');
    });
  }
  actionAllowed(action: SupplierQuotationAction): boolean {
    const doc = this.detail()?.document;
    if (!doc || !this.getScope()) return false;
    if (action === this.Action.Receive) return this.ownDraft() && this.canReceive();
    if (action === this.Action.Cancel) return this.ownDraft() && this.canCancel();
    return doc.status === this.Status.Received && this.canWithdraw();
  }
  beginAction(action: SupplierQuotationAction): void {
    const current = this.detail();
    if (!current || this.saving() || this.mode() !== 'detail' || !this.actionAllowed(action)) return;
    if (action === this.Action.Receive && (!current.lines.length || current.deliveryLeadDays === null || !current.paymentTerms?.trim())) {
      this.notifications.warning('Enter at least one quoted product, delivery lead time and payment terms before recording receipt.'); return;
    }
    this.receivedOn.set(''); this.remarks.set(''); this.action.set(action);
  }
  closeAction(): void { if (!this.saving()) this.action.set(null); }
  confirmAction(): void {
    const s = this.getScope(), current = this.detail(), action = this.action();
    if (!s || !current || action === null || this.saving() || !this.actionAllowed(action)) return;
    const receivedOn = this.receivedOn(), remarks = this.remarks().trim();
    if (action === this.Action.Receive && (!receivedOn || receivedOn < current.document.quotationDate || receivedOn > current.document.validUntil)) {
      this.notifications.warning('Enter the actual received date within the quotation validity period.'); return;
    }
    if (action !== this.Action.Receive && (!remarks || remarks.length > 1000)) {
      this.notifications.warning('Enter the reason (up to 1,000 characters).'); return;
    }
    this.run('write', this.api.changeStatus(s.company, current.document.branchId, current.document.id,
      { rowVersion: current.rowVersion, action, receivedOn: action === this.Action.Receive ? receivedOn : null,
        remarks: action === this.Action.Receive ? null : remarks }, this.companyScope), this.saving, result => {
      if (!this.matches(result, current.document.branchId, current.document.id)) {
        this.notifications.error('The action response could not be verified. Reload the quotation.'); return;
      }
      this.detail.set(result); this.action.set(null); this.notifications.success('Quotation status: ' + this.statusLabel(result.document.status) + '.');
    });
  }
  back(): void {
    if (this.saving()) return;
    if (this.dirty()) { this.discardRequested.set(true); return; }
    this.leaveView();
  }
  confirmDiscard(): void { if (!this.saving()) { this.dirty.set(false); this.leaveView(); } }
  private leaveView(): void {
    const previous = this.mode(); this.cancel('detail'); this.detailLoading.set(false);
    this.cancelEditor(); this.action.set(null);
    if ((previous === 'edit' || previous === 'revision') && this.detail()) {
      this.mode.set('detail'); this.detailTab.set('products'); return;
    }
    this.detail.set(null); this.detailTarget.set(null); this.mode.set('list'); this.loadList();
  }
  canDeactivate(): boolean {
    if (!this.getScope()) return true;
    if (this.saving()) { this.notifications.warning('Wait for the current save to finish.'); return false; }
    if (this.dirty()) { this.notifications.warning('Save or discard your quotation changes before leaving.'); return false; }
    return true;
  }
}