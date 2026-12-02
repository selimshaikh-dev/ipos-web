import {
  HttpBackend,
  HttpClient
} from '@angular/common/http';

import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';

import {
  DesktopScannerSessionResponse,
  ScannerPairingChallengeResponse,
  ScannerDevicePairingRequest,
  ScannerDeviceResponse
} from './scanner.models';

@Injectable({
  providedIn: 'root'
})
export class ScannerApiService {

  private readonly http = inject(HttpClient);

  // Mobile scanner authentication is independent of ERP authentication.
  private readonly deviceHttp = new HttpClient(inject(HttpBackend));

  private readonly apiBaseUrl =
    environment.apiBaseUrl.replace(/\/+$/, '');

  private readonly deviceApiUrl =
    `${this.apiBaseUrl}/scanner/devices`;

  // =========================================================
  // Desktop Scanner Session
  // =========================================================

  createSession(
    companyId: number
  ): Observable<DesktopScannerSessionResponse> {
    return this.http.post<DesktopScannerSessionResponse>(
      this.sessionUrl(companyId),
      {}
    );
  }

  getSession(
    companyId: number,
    sessionId: string
  ): Observable<DesktopScannerSessionResponse> {
    return this.http.get<DesktopScannerSessionResponse>(
      `${this.sessionUrl(companyId)}/${encodeURIComponent(sessionId)}`
    );
  }

  closeSession(
    companyId: number,
    sessionId: string
  ): Observable<void> {
    return this.http.delete<void>(
      `${this.sessionUrl(companyId)}/${encodeURIComponent(sessionId)}`
    );
  }

  createPairingChallenge(
    companyId: number,
    sessionId: string
  ): Observable<ScannerPairingChallengeResponse> {
    return this.http.post<ScannerPairingChallengeResponse>(
      `${this.sessionUrl(companyId)}/${encodeURIComponent(sessionId)}/pairing-challenges`,
      {}
    );
  }

  // =========================================================
  // Mobile Scanner Device
  // =========================================================

  pairDevice(
    request: ScannerDevicePairingRequest
  ): Observable<ScannerDeviceResponse> {
    return this.deviceHttp.post<ScannerDeviceResponse>(
      `${this.deviceApiUrl}/pair`,
      request,
      {
        withCredentials: true,
        headers: {
          'X-iPOS-Scanner': '1',
          'Content-Type': 'application/json'
        }
      }
    );
  }

  getCurrentDevice(): Observable<ScannerDeviceResponse> {
    return this.deviceHttp.get<ScannerDeviceResponse>(
      `${this.deviceApiUrl}/current`,
      { withCredentials: true }
    );
  }

  private sessionUrl(companyId: number): string {
    return `${this.apiBaseUrl}/companies/${companyId}/scanner/sessions`;
  }
}