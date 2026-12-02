import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  ViewChild,
  inject,
  signal
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { HubConnection, HubConnectionBuilder, HubConnectionState, HttpTransportType, LogLevel } from '@microsoft/signalr';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';

import { environment } from '../../../environments/environment';
import { ScannerApiService } from '../../core/scanner/scanner-api.service';
import { ScannerDeviceResponse } from '../../core/scanner/scanner.models';
import { NotificationService } from '../../core/notifications/notification.service';

interface ScannerTarget {
  readonly targetId: string;
  readonly productId: number;
  readonly productVariantId: number;
  readonly expiresAtUtc: string;
  readonly productName: string;
  readonly sku: string;
}

interface BarcodeAcknowledgement {
  readonly deliveryId: string;
  readonly targetId: string;
  readonly accepted: boolean;
}

@Component({
  selector: 'app-mobile-scanner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="scanner-page">
      <header class="scanner-header">
        <span class="eyebrow">iPOS · PRODUCT IDENTIFICATION</span>
        <h1>Mobile Scanner</h1>
        <p>Wireless barcode scanning</p>
      </header>
      <section class="scanner-panel" aria-label="Scanner connection">
        <div class="status-row">
          <strong>{{ device()?.deviceName || 'Mobile device' }}</strong>
          <span class="connection-status" [class.connected]="connected()">
            {{ busy() ? 'Connecting…' : connected() ? 'Connected' : 'Disconnected' }}
          </span>
        </div>
        @if (!device()) {
          <p>Pair this device using the QR code on your desktop.</p>
        }
        @if (!connected()) {
        <button type="button" class="secondary-button" [disabled]="busy() || sending() || scanning()" (click)="connect()">
          {{ busy() ? 'Connecting…' : 'Reconnect' }}
        </button>
        }
      </section>
      <section class="scanner-panel" aria-label="Scan target">
        <div class="status-row"><h2>Scan target</h2>
          <button type="button" class="secondary-button" [disabled]="!connected() || busy() || scanning() || sending()" (click)="refreshTargets()">Refresh</button>
        </div>
        @if (targets().length === 0) {
          <p>Open Scan Barcode on your desktop to select a product.</p>
        } @else if (targets().length === 1) {
          <div class="product-card"><span class="eyebrow">READY TO SCAN</span><strong>{{ activeTarget()?.productName }}</strong><span>SKU: {{ activeTarget()?.sku }}</span></div>
        } @else {
          <label for="scan-target">Product / variant</label>
          <select id="scan-target" [value]="selectedTarget()" [disabled]="scanning() || sending()" (change)="selectTarget($event)">
            <option value="">Select a target</option>
            @for (target of targets(); track target.targetId) {
              <option [value]="target.targetId">{{ target.productName }} — {{ target.sku }}</option>
            }
          </select>
        }
      </section>
      <section class="scanner-panel" aria-label="Barcode camera">
        <h2>Scan barcode</h2>
        <div class="camera-preview">
          <video #preview muted playsinline [class.visible]="scanning()"></video>
          @if (!scanning()) { <span>{{ activeTarget() ? 'Tap Start scanning to open the camera' : 'Waiting for a desktop scan target' }}</span> }
          @if (scanning()) { <div class="scan-guide" aria-hidden="true"></div> }
        </div>
        <p>Align the product barcode inside the camera frame.</p>
        @if (scanning()) {
          <button type="button" class="secondary-button full" (click)="stopCamera()">Stop camera</button>
        } @else {
          <button type="button" class="primary-button full" [disabled]="!connected() || !selectedTarget() || busy() || sending()" (click)="startCamera()">
            {{ sending() ? 'Awaiting desktop confirmation…' : 'Start scanning' }}
          </button>
        }
      </section>
      @if (lastBarcode()) {
        <section class="scanner-panel receipt" aria-live="polite"><h2>Last confirmed scan</h2><strong>{{ lastBarcode() }}</strong><p>Received on desktop. Save the barcode there.</p></section>
      }
      <p class="footer-note">Add this page to your home screen for daily scanning.</p>
    </main>
  `,
  styles: [`
    :host { display:block; min-height:100dvh; background:#f8fafc; color:#101828; }
    .scanner-page { max-width:480px; margin:0 auto; padding:24px 16px; display:grid; gap:16px; }
    .scanner-header { padding:8px 0; }
    .eyebrow { font-size:11px; font-weight:700; letter-spacing:.08em; color:#2563eb; }
    h1 { font-size:26px; margin:8px 0 4px; font-weight:700; }
    h2 { font-size:16px; margin:0; font-weight:600; }
    p { font-size:13px; line-height:1.6; color:#667085; margin:8px 0; }
    .scanner-panel { background:#fff; border:1px solid #dce4ef; border-radius:12px; padding:16px; display:grid; gap:12px; }
    .status-row { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    .connection-status { font-size:12px; color:#667085; }
    .connection-status.connected { color:#15803d; }
    label { font-size:13px; font-weight:600; }
    select, button { font:inherit; font-size:14px; min-height:44px; border-radius:8px; }
    select { width:100%; border:1px solid #dce4ef; padding:8px; background:#fff; color:#101828; }
    button { cursor:pointer; font-weight:600; padding:10px 16px; }
    button:disabled { opacity:.5; cursor:not-allowed; }
    button:focus-visible, select:focus-visible { outline:2px solid #2563eb; outline-offset:2px; }
    .primary-button { background:#2563eb; color:white; border:1px solid #2563eb; }
    .primary-button:not(:disabled):hover { background:#1d4ed8; }
    .secondary-button { background:white; color:#344054; border:1px solid #dce4ef; }
    .full { width:100%; }
    .camera-preview { position:relative; aspect-ratio:4/3; background:#101828; border-radius:8px; overflow:hidden; display:grid; place-items:center; color:#e2e8f0; font-size:13px; text-align:center; }
    video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; visibility:hidden; }
    video.visible { visibility:visible; }
    .scan-guide { position:absolute; inset:28% 10%; border:2px solid #fff; border-radius:8px; pointer-events:none; }
    .product-card { display:grid; gap:6px; padding:14px; background:#f8fafc; border:1px solid #dce4ef; border-radius:8px; overflow-wrap:anywhere; }
    .product-card strong { font-size:17px; }
    .product-card span:last-child { font-size:13px; color:#667085; }
    .receipt strong { font-size:20px; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
    .connection-status { font-weight:600; }
    .footer-note { text-align:center; }
  `]
})
export class MobileScanner {
  private readonly api = inject(ScannerApiService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reader = new BrowserMultiFormatReader();

  @ViewChild('preview') private preview?: ElementRef<HTMLVideoElement>;

  readonly device = signal<ScannerDeviceResponse | null>(null);
  readonly connected = signal(false);
  readonly busy = signal(false);
  readonly scanning = signal(false);
  readonly sending = signal(false);
  readonly targets = signal<readonly ScannerTarget[]>([]);
  readonly selectedTarget = signal('');
  readonly activeTarget = computed(() => this.targets().find(target => target.targetId === this.selectedTarget()));
  readonly lastBarcode = signal('');

  private connection: HubConnection | null = null;
  private controls: IScannerControls | null = null;
  private cameraGeneration = 0;
  private destroyed = false;
  private refreshTimer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private acknowledgement: BarcodeAcknowledgement | null = null;
  private resolveAcknowledgement?: (value: BarcodeAcknowledgement | null) => void;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearInterval(this.refreshTimer);
      this.stopCamera();
      this.resolveAcknowledgement?.(null);
      void this.connection?.stop().catch(() => undefined);
    });
    void this.initialize();
  }

  private async initialize(): Promise<void> {
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    if (token) {
      this.busy.set(true);
      try {
        if (!window.isSecureContext || location.protocol !== 'https:') throw new Error('HTTPS required');
        await firstValueFrom(this.api.pairDevice({ pairingToken: token, deviceName: 'Mobile Scanner' }).pipe(timeout(15000)));
        if (!this.destroyed) this.notifications.success('Mobile scanner paired successfully.');
      } catch {
        if (!this.destroyed) this.notifications.error('Pairing failed. Generate a new QR code on your desktop.');
      } finally { this.busy.set(false); }
    }
    if (!this.destroyed) await this.connect();
  }

  async connect(): Promise<void> {
    if (this.busy() || this.destroyed) return;
    this.busy.set(true);
    this.stopCamera();
    clearInterval(this.refreshTimer);
    this.connected.set(false);
    this.targets.set([]);
    this.selectedTarget.set('');
    try {
      await this.connection?.stop();
      this.connection = null;
      const device = await firstValueFrom(this.api.getCurrentDevice().pipe(timeout(15000)));
      if (this.destroyed) return;
      this.device.set(device);
      const url = new URL(`${environment.apiBaseUrl.replace(/\/+$/, '')}/scanner/hub`, location.origin);
      if (url.protocol !== 'https:') throw new Error('HTTPS required');
      const connection = new HubConnectionBuilder().withUrl(url.toString(), {
        transport: HttpTransportType.WebSockets, skipNegotiation: true, withCredentials: true
      }).withAutomaticReconnect([0, 2000, 5000, 10000]).configureLogging(LogLevel.None).build();
      this.connection = connection;
      connection.on('BarcodeAcknowledged', (value: BarcodeAcknowledgement) => {
        if (this.connection !== connection || !this.sending()) return;
        this.acknowledgement = value;
        this.resolveAcknowledgement?.(value);
      });
      connection.onreconnecting(() => this.disconnectState(connection));
      connection.onclose(() => this.disconnectState(connection));
      connection.onreconnected(() => {
        if (this.destroyed || this.connection !== connection) return;
        this.connected.set(true);
        void this.refreshTargets();
      });
      await connection.start();
      if (!await connection.invoke<boolean>('CheckConnectionAsync')) throw new Error('Scanner connection unavailable');
      if (this.destroyed) { await connection.stop(); return; }
      this.connected.set(true);
      await this.refreshTargets();
      this.refreshTimer = setInterval(() => { if (this.connected() && !this.scanning() && !this.sending()) void this.refreshTargets(false); }, 5000);
    } catch (error) {
      if (this.destroyed) return;
      this.connected.set(false);
      const failedConnection = this.connection;
      this.connection = null;
      await failedConnection?.stop().catch(() => undefined);
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.device.set(null);
        this.notifications.info('Pair this device using the desktop QR code.');
      } else this.notifications.error('Unable to connect to the scanner service. Check your network and HTTPS connection.');
    } finally { this.busy.set(false); }
  }

  private disconnectState(connection: HubConnection): void {
    if (this.destroyed || this.connection !== connection) return;
    this.connected.set(false);
    this.stopCamera();
    this.targets.set([]);
    this.selectedTarget.set('');
    this.resolveAcknowledgement?.(null);
  }

  async refreshTargets(notify = true): Promise<void> {
    const connection = this.connection;
    if (this.refreshing || connection?.state !== HubConnectionState.Connected) return;
    this.refreshing = true;
    try {
      const targets = await connection.invoke<ScannerTarget[]>('GetTargetsAsync');
      if (this.destroyed || this.connection !== connection || !this.connected()) return;
      const active = targets.filter(target => Date.parse(target.expiresAtUtc) > Date.now() && !!target.productName && !!target.sku);
      this.targets.set(active);
      if (!active.some(target => target.targetId === this.selectedTarget())) {
        this.selectedTarget.set(active.length === 1 ? active[0].targetId : '');
      }
    } catch {
      this.targets.set([]);
      this.selectedTarget.set('');
      if (notify && !this.destroyed) this.notifications.warning('Unable to retrieve active scan targets.');
    } finally { this.refreshing = false; }
  }

  selectTarget(event: Event): void {
    this.selectedTarget.set((event.target as HTMLSelectElement).value);
  }

  async startCamera(): Promise<void> {
    if (this.scanning() || this.sending() || !this.connected() || !this.preview) return;
    const targetId = this.selectedTarget();
    if (!this.targets().some(target => target.targetId === targetId && Date.parse(target.expiresAtUtc) > Date.now())) {
      this.notifications.warning('Select an active desktop scan target.');
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.notifications.error('Camera access requires a trusted HTTPS connection.');
      return;
    }
    const generation = ++this.cameraGeneration;
    this.scanning.set(true);
    try {
      const controls = await this.reader.decodeFromConstraints({ audio: false, video: { facingMode: { ideal: 'environment' } } }, this.preview.nativeElement, (result, _error, callbackControls) => {
        if (!result || this.destroyed || generation !== this.cameraGeneration || this.sending()) return;
        this.sending.set(true);
        callbackControls.stop();
        this.stopCamera();
        void this.submitBarcode(targetId, result.getText());
      });
      if (generation !== this.cameraGeneration || this.destroyed) controls.stop();
      else this.controls = controls;
    } catch {
      if (generation === this.cameraGeneration && !this.destroyed) {
        this.stopCamera();
        this.notifications.error('Unable to access the camera. Check camera permissions.');
      }
    }
  }

  stopCamera(): void {
    ++this.cameraGeneration;
    this.controls?.stop();
    this.controls = null;
    const video = this.preview?.nativeElement;
    if (video?.srcObject instanceof MediaStream) {
      video.srcObject.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
    this.scanning.set(false);
  }

  private async submitBarcode(targetId: string, barcode: string): Promise<void> {
    const connection = this.connection;
    this.acknowledgement = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (connection?.state !== HubConnectionState.Connected) throw new Error('Disconnected');
      const deliveryId = await connection.invoke<string>('SubmitBarcodeAsync', targetId, barcode);
      const received = this.acknowledgement as BarcodeAcknowledgement | null;
      const ack = received ?? await new Promise<BarcodeAcknowledgement | null>(resolve => {
        this.resolveAcknowledgement = resolve;
        timer = setTimeout(() => resolve(null), 15000);
      });
      if (this.destroyed) return;
      if (ack?.deliveryId === deliveryId && ack.targetId === targetId) {
        if (ack.accepted) {
          this.lastBarcode.set(barcode);
          this.notifications.success('Barcode received on desktop.');
          navigator.vibrate?.(120);
        }
        else this.notifications.warning('Desktop did not accept the barcode. Check the input field.');
      } else this.notifications.warning('Delivery not confirmed. Check the desktop before scanning again.');
    } catch {
      if (!this.destroyed) this.notifications.warning('Barcode delivery could not be confirmed. Check the desktop before retrying.');
    } finally {
      clearTimeout(timer);
      this.resolveAcknowledgement = undefined;
      this.acknowledgement = null;
      this.sending.set(false);
      if (!this.destroyed) void this.refreshTargets(false);
    }
  }
}