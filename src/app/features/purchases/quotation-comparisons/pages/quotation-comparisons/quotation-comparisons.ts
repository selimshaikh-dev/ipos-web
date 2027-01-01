import { ChangeDetectionStrategy, Component, DestroyRef, WritableSignal, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { A11yModule } from '@angular/cdk/a11y';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';
import { AuthService } from '../../../../../core/auth/services/auth.service';
import { WorkspaceContextService } from '../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../core/authorization/effective-permission.service';
import { PermissionCode, PermissionCodes } from '../../../../../core/authorization/permission-registry';
import { NotificationService } from '../../../../../core/notifications/notification.service';
import { QuotationComparisonService } from '../../service/quotation-comparison.service';
import { QuotationAwardService } from '../../../quotation-awards/service/quotation-award.service';
import { ProcurementBranch, QuotationComparison, QuotationComparisonPage, QuotationComparisonListItem,
  QuotationComparisonProduct, QuotationComparisonLineOffer, QuotationComparisonSupplier, QuotationAllocationInput,
  QuotationAllocationPreview, QuotationResponseState, RfqComparisonStatus } from '../../models/quotation-comparison.model';
import { QuotationAward, QuotationAwardListItem, QuotationAwardPage, QuotationAwardStatus,
  QuotationAwardDecision, QuotationAwardSubmitRequest } from '../../../quotation-awards/models/quotation-award.model';

interface Scope { company: number; branch: number; generation: number; signature: string; }
type Channel = 'branches' | 'list' | 'detail' | 'active' | 'preview' | 'write';
type Mode = 'list' | 'comparison' | 'award';
type Target = { id: number; branchId: number };
const qtyScale = 10000;
// The quantity inputs are limited to values that can round-trip exactly to four decimal places.
function scaled(value: string | number): number | null {
  const raw = String(value).trim();
  if (!/^\d{1,14}(\.\d{1,4})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const n = Number(whole) * qtyScale + Number(fraction.padEnd(4, '0'));
  return Number.isSafeInteger(n) && Number(raw).toFixed(4) === (whole.replace(/^0+(?=\d)/, '') + '.' + fraction.padEnd(4,'0')) ? n : null;
}

@Component({
  selector: 'app-quotation-comparisons',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, NgTemplateOutlet, RouterLink, A11yModule],
  templateUrl: './quotation-comparisons.html',
  styleUrl: './quotation-comparisons.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QuotationComparisons {
  private readonly api = inject(QuotationComparisonService);
  private readonly awardsApi = inject(QuotationAwardService);
  private readonly auth = inject(AuthService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly permissions = inject(EffectivePermissionService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  readonly companyScope = this.route.snapshot.data['workspaceScope'] === 'company';
  readonly awardDirectory = this.route.snapshot.data['awardDirectory'] === true;
  readonly companyId = this.workspace.companyId;
  readonly companyName = this.workspace.companyName;
  readonly branchId = computed(() => this.companyScope ? 0 : this.workspace.branchId());
  readonly branchName = this.workspace.branchName;
  readonly permissionStatus = this.companyScope ? this.permissions.companyStatus : this.permissions.branchStatus;
  private readonly codes = PermissionCodes.quotationAwards;
  private has(code: PermissionCode): boolean {
    return this.companyScope ? this.permissions.hasCompanyPermission(code) : this.permissions.hasBranchPermission(code);
  }
  readonly canCompare = computed(() => this.has(PermissionCodes.quotationComparisons.view));
  readonly canViewAwards = computed(() => this.has(this.codes.view));
  readonly canView = computed(() => this.awardDirectory ? this.canViewAwards() : this.canCompare());
  readonly canSubmit = computed(() => this.canCompare() && this.canViewAwards() && this.has(this.codes.submit));
  private readonly signature = computed(() => [this.canCompare(), this.canViewAwards(), this.canSubmit(),
    this.has(this.codes.approve), this.has(this.codes.reject), this.has(this.codes.cancel)].join(':'));
  private readonly user = computed(() => {
    this.auth.sessionGenerationSignal();
    return this.auth.getCurrentUser()?.userId?.toLowerCase() ?? null;
  });
  private readonly activeScope = signal<Scope | null>(null);
  readonly ready = computed(() => this.getScope() !== null);
  readonly Status = QuotationAwardStatus;
  readonly RfqStatus = RfqComparisonStatus;
  readonly Response = QuotationResponseState;
  readonly statuses = [this.Status.PendingApproval, this.Status.Approved, this.Status.Rejected, this.Status.Cancelled];
  readonly mode = signal<Mode>('list');
  readonly branches = signal<ProcurementBranch[]>([]);
  readonly branchFilter = signal(0);
  readonly search = signal('');
  readonly statusFilter = signal<QuotationAwardStatus | null>(null);
  readonly comparisons = signal<QuotationComparisonPage | null>(null);
  readonly awards = signal<QuotationAwardPage | null>(null);
  readonly pageData = computed(() => this.awardDirectory ? this.awards() : this.comparisons());
  readonly comparison = signal<QuotationComparison | null>(null);
  readonly award = signal<QuotationAward | null>(null);
  readonly target = signal<Target | null>(null);
  readonly activeAward = signal<QuotationAwardListItem | null>(null);
  readonly activeChecked = signal(false);
  readonly quantities = signal<Record<number,string>>({});
  readonly productSearch = signal('');
  readonly productPage = signal(1);
  readonly productPageSize = 10;
  readonly selectedSupplier = signal<number | null>(null);
  readonly detailTab = signal<'products'|'suppliers'|'review'>('products');
  readonly awardTab = signal<'lines'|'history'>('lines');
  readonly awardSupplier = signal<number | null>(null);
  readonly awardProductSearch = signal('');
  readonly preview = signal<QuotationAllocationPreview | null>(null);
  readonly justification = signal('');
  readonly commercialConfirmed = signal(false);
  readonly discardDialog = signal(false);
  readonly submitDialog = signal(false);
  readonly decision = signal<QuotationAwardDecision | null>(null);
  readonly decisionRemarks = signal('');
  readonly saving = signal(false);
  readonly uncertain = signal(false);
  readonly listLoading = signal(false);
  readonly listFailed = signal(false);
  readonly detailLoading = signal(false);
  readonly detailFailed = signal(false);
  readonly branchesLoading = signal(false);
  readonly branchesFailed = signal(false);
  readonly activeLoading = signal(false);
  readonly previewLoading = signal(false);
  readonly dirty = computed(() => this.mode() === 'comparison' && (
    Object.values(this.quantities()).some(x => x.trim() !== '' && Number(x) !== 0) || !!this.justification().trim()));
  readonly supplierMap = computed(() => new Map((this.comparison()?.suppliers ?? []).map(s => [s.supplierId, s])));
  readonly filteredProducts = computed(() => {
    const term = this.productSearch().trim().toLowerCase();
    const supplier = this.selectedSupplier();
    return (this.comparison()?.products ?? []).filter(p =>
      (!term || p.productName.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term)) &&
      (supplier === null || p.offers.some(o => o.supplierId === supplier)));
  });
  readonly visibleProducts = computed(() => this.filteredProducts().slice((this.productPage()-1)*this.productPageSize, this.productPage()*this.productPageSize));
  readonly productPages = computed(() => Math.max(1, Math.ceil(this.filteredProducts().length / this.productPageSize)));
  readonly filteredAwardSuppliers = computed(() => {
    const supplier = this.awardSupplier(), term = this.awardProductSearch().trim().toLowerCase();
    return (this.award()?.suppliers ?? []).filter(s => supplier === null || s.supplierId === supplier)
      .map(s => ({ ...s, lines: s.lines.filter(l => !term || l.productName.toLowerCase().includes(term) || l.sku.toLowerCase().includes(term)) }))
      .filter(s => s.lines.length > 0);
  });
  readonly allocation = computed(() => {
    const data = this.comparison(), values = this.quantities();
    const inputs: QuotationAllocationInput[] = [];
    let valid = !!data, full = !!data && data.products.length > 0, covered = 0;
    const totals = new Map<number,number>();
    if (data) for (const p of data.products) {
      let sum = 0, rowValid = true;
      const required = scaled(p.requestedQuantity);
      for (const o of p.offers) {
        const raw = values[o.quotationLineId] ?? '';
        if (!raw.trim()) continue;
        const n = scaled(raw); if (n === 0) continue;
        const max = scaled(o.offeredQuantity), supplier = this.supplierMap().get(o.supplierId);
        if (n === null || n < 0 || max === null || n > max || !supplier?.offer ||
          !this.isEligible(supplier) || supplier.offer.id !== o.quotationId || !supplier.offer.rowVersion) {
          rowValid = false; continue;
        }
        sum += n;
        inputs.push({ quotationId: o.quotationId, quotationLineId: o.quotationLineId,
          rowVersion: supplier.offer.rowVersion, quantity: n / qtyScale });
      }
      totals.set(p.rfqLineId, sum / qtyScale);
      if (required === null || !Number.isSafeInteger(sum) || sum > required) rowValid = false;
      if (!rowValid) valid = false;
      if (rowValid && sum === required) covered++; else full = false;
    }
    return { inputs, totals, valid, full, covered };
  });
  readonly canEditAllocation = computed(() => this.canCompare() && !this.saving() && !this.uncertain() && !this.activeAward());
  readonly canPreview = computed(() => this.canEditAllocation() && this.allocation().valid && this.allocation().inputs.length > 0 && !this.previewLoading());
  readonly canSend = computed(() => {
    const p = this.preview(), c = this.comparison();
    return this.canSubmit() && !!c && c.rfq.status === this.RfqStatus.Closed && this.activeChecked() &&
      !this.activeAward() && !this.activeLoading() && !!p && p.fullCoverage && p.rfqId === c.rfq.id &&
      p.rfqRevision === c.rfq.revision && this.allocation().valid && this.allocation().full &&
      !p.suppliers.some(s => s.hasPendingRevision) && (!p.requiresCommercialConfirmation || this.commercialConfirmed()) &&
      !!this.justification().trim() && this.justification().trim().length <= 1000 && !this.saving() && !this.uncertain();
  });
  readonly awardLink = this.companyScope ? '/purchases/quotation-awards' : '/branch/purchases/quotation-awards';
  readonly comparisonLink = this.companyScope ? '/purchases/quotation-comparisons' : '/branch/purchases/quotation-comparisons';
  readonly rfqLink = this.companyScope ? '/purchases/requests-for-quotation' : '/branch/purchases/requests-for-quotation';
  readonly canViewRfq = computed(() => this.has(PermissionCodes.requestsForQuotation.view));

  private query = { search: '', pageNumber: 1, pageSize: 20, status: null as QuotationAwardStatus | null };
  private readonly requests = new Map<Channel, Subscription>();
  private readonly requestIds = new Map<Channel, number>();
  private submission: QuotationAwardSubmitRequest | null = null;

  constructor() {
    effect(() => {
      const company = this.companyId(), branch = this.branchId(), generation = this.auth.sessionGenerationSignal(),
        signature = this.signature(), allowed = this.canView(), status = this.permissionStatus(),
        initialized = this.workspace.isInitialized(), authenticated = this.auth.hasSessionIdentity();
      untracked(() => {
        if (this.activeScope() && (this.saving() || this.uncertain())) this.notifications.warning('Workspace access changed. Verify the award before retrying.');
        else if (this.activeScope() && this.dirty()) this.notifications.warning('Workspace access changed. Unsaved allocation was discarded.');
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
  private run<T>(channel: Channel, observable: Observable<T>, loading: WritableSignal<boolean>,
    next: (data: T) => void, failed?: (error: HttpErrorResponse) => void): void {
    const scope = this.getScope(); if (!scope) return;
    this.cancel(channel);
    const id = this.requestIds.get(channel)!;
    const current = () => this.getScope() === scope && this.requestIds.get(channel) === id;
    loading.set(true);
    const sub = observable.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (current()) loading.set(false);
    })).subscribe({
      next: data => { if (current()) next(data); },
      error: (e: HttpErrorResponse) => {
        if (!current()) return;
        failed?.(e);
        this.notifications.error(typeof e.error?.message === 'string' ? e.error.message :
          e.status === 409 ? 'This record has changed. Refresh before retrying.' :
          e.status === 403 ? 'You do not have permission to perform this action.' :
          e.status === 0 ? 'Unable to connect to the server.' : 'The request could not be completed. Try again.');
      }
    });
    if (current()) this.requests.set(channel, sub); else sub.unsubscribe();
  }
  private clearDetail(): void {
    for (const c of ['detail','active','preview'] as const) this.cancel(c);
    this.comparison.set(null); this.award.set(null); this.target.set(null); this.activeAward.set(null);
    this.activeChecked.set(false); this.activeLoading.set(false); this.detailLoading.set(false); this.detailFailed.set(false);
    this.previewLoading.set(false); this.quantities.set({}); this.productSearch.set(''); this.productPage.set(1);
    this.selectedSupplier.set(null); this.preview.set(null); this.justification.set(''); this.commercialConfirmed.set(false);
    this.detailTab.set('products'); this.awardTab.set('lines'); this.awardSupplier.set(null); this.awardProductSearch.set('');
    this.discardDialog.set(false); this.submitDialog.set(false); this.decision.set(null); this.decisionRemarks.set('');
    this.uncertain.set(false); this.submission = null;
  }
  private reset(): void {
    this.activeScope.set(null);
    for (const channel of ['branches','list','detail','active','preview','write'] as const) this.cancel(channel);
    this.clearDetail(); this.mode.set('list'); this.comparisons.set(null); this.awards.set(null); this.branches.set([]);
    this.branchFilter.set(0); this.search.set(''); this.statusFilter.set(null);
    this.query = { search: '', pageNumber: 1, pageSize: 20, status: null };
    this.listLoading.set(false); this.listFailed.set(false); this.branchesLoading.set(false); this.branchesFailed.set(false); this.saving.set(false);
  }
  loadBranches(): void {
    const s = this.getScope(); if (!s || !this.companyScope) return;
    this.branchesFailed.set(false);
    this.run('branches', this.api.getBranches(s.company, this.awardDirectory ? 'quotation-awards' : 'quotation-comparisons'),
      this.branchesLoading, v => this.branches.set(v), () => this.branchesFailed.set(true));
  }
  loadList(): void {
    const s = this.getScope(); if (!s || this.mode() !== 'list') return;
    this.listFailed.set(false);
    const branch = this.companyScope ? this.branchFilter() : s.branch;
    if (this.awardDirectory) {
      this.awards.set(null);
      this.run('list', this.awardsApi.getAwards(s.company, branch, this.query, this.companyScope),
        this.listLoading, v => this.awards.set(v), () => this.listFailed.set(true));
    } else {
      this.comparisons.set(null);
      this.run('list', this.api.getComparisons(s.company, branch, this.query, this.companyScope),
        this.listLoading, v => this.comparisons.set(v), () => this.listFailed.set(true));
    }
  }
  applyFilters(): void {
    this.query = { ...this.query, search: this.search().trim(), pageNumber: 1, status: this.statusFilter() };
    this.loadList();
  }
  clearFilters(): void { this.search.set(''); this.statusFilter.set(null); this.branchFilter.set(0); this.applyFilters(); }
  changeBranch(value: number): void { this.branchFilter.set(value); this.applyFilters(); }
  changePageSize(value: number): void {
    if (![20,50,100].includes(value)) return;
    this.query = { ...this.query, pageNumber: 1, pageSize: value }; this.loadList();
  }
  page(delta: number): void {
    const p = this.pageData(); if (!p || this.listLoading()) return;
    const page = p.pageNumber + delta; if (page < 1 || page > p.totalPages) return;
    this.query = { ...this.query, pageNumber: page }; this.loadList();
  }
  private validTarget(s: Scope, t: Target): boolean {
    return Number.isSafeInteger(t.id) && t.id > 0 && Number.isSafeInteger(t.branchId) && t.branchId > 0 &&
      (this.companyScope || s.branch === t.branchId);
  }
  openComparison(item: QuotationComparisonListItem): void {
    const s = this.getScope(), t = { id: item.rfqId, branchId: item.branchId };
    if (!s || !this.canCompare() || !this.validTarget(s,t) || this.saving()) return;
    this.cancel('list'); this.listLoading.set(false); this.clearDetail(); this.mode.set('comparison'); this.target.set(t); this.reloadDetail();
  }
  openAward(item: QuotationAwardListItem): void {
    const s = this.getScope(), t = { id: item.id, branchId: item.branchId };
    if (!s || !this.canViewAwards() || !this.validTarget(s,t) || this.saving() || this.dirty()) return;
    this.cancel('list'); this.listLoading.set(false); this.clearDetail(); this.mode.set('award'); this.target.set(t); this.reloadDetail();
  }
  reloadDetail(): void {
    const s = this.getScope(), t = this.target();
    if (!s || !t || !this.validTarget(s,t) || this.saving()) return;
    if (this.mode() === 'comparison' && this.dirty()) {
      this.notifications.warning('Discard the current allocation before refreshing the comparison.'); return;
    }
    this.detailFailed.set(false);
    if (this.mode() === 'comparison' && this.canCompare()) {
      this.comparison.set(null); this.activeChecked.set(false); this.activeAward.set(null); this.cancel('active'); this.activeLoading.set(false);
      this.run('detail', this.api.getByRfq(s.company,t.branchId,t.id,this.companyScope), this.detailLoading, data => {
        if (data.rfq.id !== t.id || data.rfq.branchId !== t.branchId) { this.detailFailed.set(true); this.notifications.error('Comparison response could not be verified.'); return; }
        this.comparison.set(data); this.checkExisting();
      }, () => this.detailFailed.set(true));
    } else if (this.mode() === 'award' && this.canViewAwards()) {
      this.award.set(null);
      this.run('detail', this.awardsApi.getById(s.company,t.branchId,t.id,this.companyScope), this.detailLoading, data => {
        if (data.document.id !== t.id || data.document.branchId !== t.branchId) { this.detailFailed.set(true); this.notifications.error('Award response could not be verified.'); return; }
        this.award.set(data);
      }, () => this.detailFailed.set(true));
    }
  }
  checkExisting(): void {
    const s = this.getScope(), c = this.comparison();
    if (!s || !c || !this.canViewAwards()) return;
    this.activeChecked.set(false);
    this.run('active', this.awardsApi.getAwards(s.company,c.rfq.branchId,
      { search: '', pageNumber: 1, pageSize: 1, status: null, rfqId: c.rfq.id },this.companyScope), this.activeLoading, data => {
      const active = data.items.find(x => x.rfqId === c.rfq.id && x.branchId === c.rfq.branchId &&
        (x.status === this.Status.Approved || x.status === this.Status.PendingApproval)) ?? null;
      this.activeAward.set(active); this.activeChecked.set(true);
      if (active && this.uncertain()) { this.quantities.set({}); this.justification.set(''); this.uncertain.set(false); this.openAward(active); }
    }, () => this.activeChecked.set(false));
  }
  rfqLabel(status: RfqComparisonStatus): string {
    return ({ 1:'Draft', 2:'Issued', 3:'Closed', 4:'Cancelled' } as Record<number,string>)[status] ?? 'Unknown';
  }
  awardLabel(status: QuotationAwardStatus): string {
    return ({ 1:'Pending approval', 2:'Approved', 3:'Rejected', 4:'Cancelled' } as Record<number,string>)[status] ?? 'Unknown';
  }
  responseLabel(s: QuotationComparisonSupplier): string {
    return s.hasDraft && s.state === this.Response.Received ? 'Revision pending' :
      s.state === this.Response.Received && !this.isEligible(s) ? 'Terms incomplete' :
      ({ 1:'No received offer', 2:'Eligible', 3:'Expired', 4:'Supplier unavailable' } as Record<number,string>)[s.state] ?? 'Unknown';
  }
  isEligible(s: QuotationComparisonSupplier): boolean {
    return s.state === this.Response.Received && !s.hasDraft && !!s.offer &&
      s.offer.deliveryLeadDays !== null && !!s.offer.paymentTerms?.trim();
  }
  qtyFor(o: QuotationComparisonLineOffer): string { return this.quantities()[o.quotationLineId] ?? ''; }
  allocated(p: QuotationComparisonProduct): number { return this.allocation().totals.get(p.rfqLineId) ?? 0; }
  remaining(p: QuotationComparisonProduct): number { return Math.round((p.requestedQuantity - this.allocated(p))*qtyScale)/qtyScale; }
  setProductSearch(value: string): void { this.productSearch.set(value); this.productPage.set(1); }
  setSupplierFilter(value: number | null): void { this.selectedSupplier.set(value); this.productPage.set(1); }
  setProductPage(delta: number): void { this.productPage.set(Math.max(1,Math.min(this.productPages(),this.productPage()+delta))); }
  productName(id: number): string {
    return this.comparison()?.products.find(p => p.rfqLineId === id)?.productName ?? 'Requested product';
  }
  submitHint(): string {
    const p = this.preview();
    if (!this.canSubmit()) return 'You have comparison access only.';
    if (this.activeAward()) return 'An active award already exists for this RFQ.';
    if (this.comparison()?.rfq.status !== this.RfqStatus.Closed) return 'Close the RFQ before submitting.';
    if (!this.activeChecked() || this.activeLoading()) return 'Verify the existing award status before submitting.';
    if (!p?.fullCoverage) return 'Allocate every requested quantity before submitting.';
    if (p.suppliers.some(s => s.hasPendingRevision)) return 'Resolve pending supplier quotation revisions first.';
    if (p.requiresCommercialConfirmation && !this.commercialConfirmed()) return 'Confirm the commercial terms for partial quantities.';
    if (!this.justification().trim()) return 'Enter your selection justification.';
    return 'Review the selection before submitting.';
  }
  private invalidatePreview(): void {
    this.cancel('preview'); this.previewLoading.set(false); this.preview.set(null);
    this.commercialConfirmed.set(false); this.submission = null;
  }
  setQuantity(o: QuotationComparisonLineOffer, value: string | number | null): void {
    if (!this.canEditAllocation()) return;
    const s = this.supplierMap().get(o.supplierId); if (!s || !this.isEligible(s)) return;
    this.quantities.update(q => ({ ...q, [o.quotationLineId]: String(value ?? '') }));
    this.invalidatePreview();
  }
  quantityInvalid(p: QuotationComparisonProduct, o: QuotationComparisonLineOffer): boolean {
    const raw = this.qtyFor(o);
    if (!raw.trim()) return false;
    const value = scaled(raw), limit = scaled(o.offeredQuantity);
    return value === null || limit === null || value > limit || this.remaining(p) < 0;
  }
  validateQuantity(p: QuotationComparisonProduct, o: QuotationComparisonLineOffer): void {
    if (this.quantityInvalid(p,o)) this.notifications.warning('Enter a valid quantity within the offered and remaining demand.');
  }
  fillRemaining(p: QuotationComparisonProduct, o: QuotationComparisonLineOffer): void {
    const current = scaled(this.qtyFor(o)) ?? 0;
    const wanted = Math.min(o.offeredQuantity, Math.max(0,this.remaining(p)+current/qtyScale));
    this.setQuantity(o, Math.round(wanted*qtyScale)/qtyScale);
  }
  selectFullSupplier(s: QuotationComparisonSupplier): void {
    const c = this.comparison();
    if (!c || !this.canEditAllocation() || !this.isEligible(s) || !s.offer?.coversAllRequestedLines) return;
    if (Object.values(this.quantities()).some(v => v.trim() && Number(v) !== 0)) {
      this.notifications.warning('Clear the existing allocation before selecting a supplier for every product.'); return;
    }
    const quantities: Record<number,string> = {};
    for (const p of c.products) {
      const o = p.offers.find(x => x.supplierId === s.supplierId && x.quotationId === s.offer?.id);
      if (!o || o.offeredQuantity < p.requestedQuantity || scaled(p.requestedQuantity) === null) {
        this.notifications.warning('This supplier cannot cover every product. Allocate quantities individually.'); return;
      }
      quantities[o.quotationLineId] = String(p.requestedQuantity);
    }
    this.quantities.set(quantities); this.invalidatePreview(); this.detailTab.set('products'); this.notifications.success('All requested quantities allocated to ' + s.supplierName + '.');
  }
  clearAllocation(): void {
    if (!this.canEditAllocation()) return;
    this.quantities.set({}); this.invalidatePreview(); this.justification.set(''); this.detailTab.set('products');
  }
  calculate(): void {
    const s = this.getScope(), c = this.comparison(); if (!s || !c || !this.canPreview()) return;
    this.invalidatePreview();
    this.run('preview', this.api.preview(s.company,c.rfq.branchId,c.rfq.id,
      { rfqRevision:c.rfq.revision, allocations:this.allocation().inputs },this.companyScope), this.previewLoading,
      data => {
        if (data.rfqId !== c.rfq.id || data.rfqRevision !== c.rfq.revision) { this.notifications.error('Allocation response could not be verified.'); return; }
        this.preview.set(data); this.detailTab.set('review');
      });
  }
  setJustification(value: string): void { if (!this.uncertain() && !this.saving()) { this.justification.set(value); this.submission = null; } }
  setCommercial(value: boolean): void { if (!this.uncertain() && !this.saving()) { this.commercialConfirmed.set(value); this.submission = null; } }
  beginSubmit(): void {
    if (!this.canSend()) return;
    this.submission = { creationKey: crypto.randomUUID(), rfqRevision: this.comparison()!.rfq.revision,
      justification: this.justification().trim(), commercialTermsConfirmed:this.commercialConfirmed(), allocations:this.allocation().inputs };
    this.submitDialog.set(true);
  }
  send(): void {
    const s = this.getScope(), c = this.comparison(), request = this.submission;
    if (!s || !c || !request || !this.canSubmit() || this.saving() || (!this.uncertain() && !this.canSend())) return;
    this.run('write', this.awardsApi.submit(s.company,c.rfq.branchId,c.rfq.id,request,this.companyScope), this.saving, data => {
      if (data.document.rfqId !== c.rfq.id || data.document.branchId !== c.rfq.branchId) { this.uncertain.set(true); this.notifications.error('Submission outcome could not be verified. Check the award directory.'); return; }
      this.clearDetail(); this.mode.set('award'); this.target.set({ id:data.document.id,branchId:data.document.branchId });
      this.award.set(data); this.notifications.success('Award proposal submitted for approval.');
    }, e => {
      this.submitDialog.set(false);
      if (e.status === 0 || e.status >= 500) {
        this.uncertain.set(true); this.notifications.info('Submission outcome is not confirmed. Verify the award or retry the same request.');
      } else { this.uncertain.set(false); this.submission = null; this.checkExisting(); }
    });
  }
  allowedDecision(action: QuotationAwardDecision): boolean {
    const a = this.award(), user = this.user();
    if (!a || a.document.status !== this.Status.PendingApproval || !user || !this.canViewAwards()) return false;
    const owner = a.document.submittedByUserId.toLowerCase() === user;
    return action === this.Status.Cancelled ? owner && this.has(this.codes.cancel) :
      !owner && this.has(action === this.Status.Approved ? this.codes.approve : this.codes.reject);
  }
  beginDecision(action: QuotationAwardDecision): void {
    if (!this.allowedDecision(action) || this.saving()) return;
    this.decisionRemarks.set(''); this.decision.set(action);
  }
  decisionVerb(action: QuotationAwardDecision): string {
    return action === this.Status.Approved ? 'Approve' : action === this.Status.Rejected ? 'Reject' : 'Cancel proposal';
  }
  recordDecision(): void {
    const s = this.getScope(), a = this.award(), decision = this.decision(), remarks = this.decisionRemarks().trim();
    if (!s || !a || decision === null || !this.allowedDecision(decision) || !remarks || remarks.length > 1000 || this.saving()) return;
    this.run('write', this.awardsApi.decide(s.company,a.document.branchId,a.document.id,{ rowVersion:a.rowVersion,decision,remarks },this.companyScope),
      this.saving, data => {
        this.decision.set(null);
        if (data.document.id !== a.document.id || data.document.branchId !== a.document.branchId) {
          this.award.set(null); this.detailFailed.set(true); this.notifications.error('Decision result could not be verified. Refresh the award.'); return;
        }
        this.award.set(data); this.notifications.success('Award status: ' + this.awardLabel(data.document.status) + '.');
      }, e => {
        this.decision.set(null);
        if (e.status === 0 || e.status >= 500 || e.status === 409) {
          this.award.set(null); this.detailFailed.set(true); this.notifications.info('Refresh the award to verify its current status before retrying.');
        }
      });
  }
  back(): void {
    if (this.saving()) return;
    if (this.uncertain()) { this.notifications.warning('Verify the submission outcome before leaving.'); return; }
    if (this.dirty()) { this.discardDialog.set(true); return; }
    this.returnToList();
  }
  returnToList(): void {
    if (this.saving() || this.uncertain()) return;
    this.clearDetail(); this.mode.set('list'); this.loadList();
  }
  canDeactivate(): boolean {
    if (!this.getScope()) return true;
    if (this.saving() || this.uncertain()) { this.notifications.warning('Verify the current award operation before leaving.'); return false; }
    if (this.dirty()) { this.notifications.warning('Discard or submit your allocation before leaving.'); return false; }
    return true;
  }
}