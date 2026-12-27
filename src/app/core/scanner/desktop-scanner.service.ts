import { Injectable, inject, signal, effect } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  HttpTransportType,
  LogLevel
} from '@microsoft/signalr';

import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/services/auth.service';
import { TokenService } from '../auth/services/token.service';
import { ScannerApiService } from './scanner-api.service';
import { DesktopScannerSessionResponse } from './scanner.models';

interface BarcodeDelivery {
  readonly targetId: string;
  readonly deliveryId: string;
  readonly barcode: string;
}

@Injectable({ providedIn: 'root' })
export class DesktopScannerService {
  private readonly api = inject(ScannerApiService);
  private readonly auth = inject(AuthService);
  private readonly tokens = inject(TokenService);
  private connection: HubConnection | null = null;
  private session: DesktopScannerSessionResponse | null = null;
  private targetId: string | null = null;
  private generation = 0;
  private operation: Promise<void> = Promise.resolve();
  private readonly connectedState = signal(false);
  readonly connected = this.connectedState.asReadonly();

  constructor() {
    effect(() => {
      this.auth.sessionGenerationSignal();
      this.generation++;
      this.targetId = null;
      this.connectedState.set(false);
      const connection = this.connection;
      this.connection = null;
      this.session = null;
      if (connection) void connection.stop().catch(() => undefined);
    });
  }

  // =========================================================
  // Active Scanner Target
  // =========================================================

  openTarget(
    companyId: number,
    productId: number,
    productVariantId: number,
    acceptBarcode: (barcode: string) => boolean
  ): Promise<void> {
    return this.enqueue(async () => {
      await this.closeTargetInternal();
      const connection = await this.ensureConnection(companyId);
      const generation = this.generation;
      connection.off('BarcodeReceived');
      connection.on('BarcodeReceived', async (delivery: BarcodeDelivery) => {
        let accepted = false;
        if (this.connection === connection &&
            this.generation === generation &&
            this.targetId === delivery.targetId) {
          try { accepted = acceptBarcode(delivery.barcode); }
          catch { accepted = false; }
        }
        try {
          await connection.invoke<boolean>(
            'AcknowledgeBarcodeAsync', delivery.targetId,
            delivery.deliveryId, accepted
          );
        } catch { /* The mobile client handles acknowledgement timeout. */ }
      });
      const targetId = await connection.invoke<string>(
        'OpenTargetAsync', productId, productVariantId
      );
      if (this.connection !== connection || generation !== this.generation) {
        throw new Error('Scanner session changed.');
      }
      this.targetId = targetId;
    });
  }

  closeTarget(): Promise<void> {
    // Invalidate delivery immediately, even while a request is pending.
    const connection = this.connection;
    connection?.off('BarcodeReceived');
    return this.enqueue(() => this.closeTargetInternal());
  }

  private async closeTargetInternal(): Promise<void> {
    const targetId = this.targetId;
    this.targetId = null;
    const connection = this.connection;
    connection?.off('BarcodeReceived');
    if (targetId && connection?.state === HubConnectionState.Connected) {
      await connection.invoke<boolean>('CloseTargetAsync', targetId);
    }
  }

  // =========================================================
  // Secure Device Pairing
  // =========================================================

  async createPairingQr(companyId: number): Promise<{
    readonly imageUrl: string;
    readonly expiresAtUtc: string;
  }> {
    let result: { imageUrl: string; expiresAtUtc: string } | undefined;
    await this.enqueue(async () => {
      await this.ensureConnection(companyId);
      const session = this.session!;
      const generation = this.generation;
      const challenge = await firstValueFrom(this.api.createPairingChallenge(
        companyId, session.desktopSessionId
      ));
      const url = new URL('/scanner', window.location.origin);
      if (url.protocol !== 'https:') throw new Error('Scanner requires HTTPS.');
      url.hash = new URLSearchParams({ token: challenge.token }).toString();
      const { BrowserQRCodeSvgWriter } = await import('@zxing/browser');
      const writer = new BrowserQRCodeSvgWriter();
      const svg = writer.write(url.toString(), 280, 280);

      // Keep the quiet zone opaque and the QR modules sharp on any theme.
      const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      background.setAttribute('width', '100%');
      background.setAttribute('height', '100%');
      background.setAttribute('fill', '#ffffff');
      svg.insertBefore(background, svg.firstChild);
      svg.setAttribute('shape-rendering', 'crispEdges');

      const svgText = new XMLSerializer().serializeToString(svg);
      const imageUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
      if (generation !== this.generation) throw new Error('Scanner session changed.');
      result = { imageUrl, expiresAtUtc: challenge.expiresAtUtc };
    });
    return result!;
  }

  private async ensureConnection(companyId: number): Promise<HubConnection> {
    if (this.connection?.state === HubConnectionState.Connected &&
        this.session?.companyId === companyId &&
        Date.parse(this.session.expiresAtUtc) > Date.now()) {
      return this.connection;
    }
    const previous = this.connection;
    const previousSession = this.session;
    this.connection = null;
    this.session = null;
    this.targetId = null;
    this.connectedState.set(false);
    const generation = this.generation;
    if (previous) await previous.stop();
    if (previousSession) {
      await firstValueFrom(this.api.closeSession(
        previousSession.companyId, previousSession.desktopSessionId
      )).catch(() => undefined);
    }
    if (generation !== this.generation) throw new Error('Scanner session changed.');
    const session = await firstValueFrom(this.api.createSession(companyId));
    if (generation !== this.generation) throw new Error('Scanner session changed.');
    const url = new URL(`${environment.apiBaseUrl.replace(/\/+$/, '')}/scanner/desktop/hub`, window.location.origin);
    if (url.protocol !== 'https:') throw new Error('Scanner requires HTTPS.');
    url.searchParams.set('desktopSessionId', session.desktopSessionId);
    const connection = new HubConnectionBuilder()
      .withUrl(url.toString(), {
        transport: HttpTransportType.WebSockets,
        skipNegotiation: true,
        accessTokenFactory: async () => {
          if (generation !== this.generation) throw new Error('Scanner session changed.');
          if ((this.tokens.getAccessTokenExpiresAt() ?? 0) <= Date.now() + 30000) {
            await firstValueFrom(this.auth.refresh());
          }
          const token = this.tokens.getAccessToken();
          if (!token || generation !== this.generation) throw new Error('Authentication required.');
          return token;
        }
      })
      .configureLogging(LogLevel.None)
      .build();
    this.connection = connection;
    this.session = session;
    connection.onclose(() => {
      if (this.connection === connection) {
        this.targetId = null;
        this.connectedState.set(false);
      }
    });
    try {
      await connection.start();
      if (!await connection.invoke<boolean>('CheckConnectionAsync') ||
          generation !== this.generation) throw new Error('Scanner connection unavailable.');
      this.connectedState.set(true);
      return connection;
    } catch (error) {
      await connection.stop().catch(() => undefined);
      throw error;
    }
  }

  private enqueue(action: () => Promise<void>): Promise<void> {
    const next = this.operation.then(action);
    this.operation = next.catch(() => undefined);
    return next;
  }
}