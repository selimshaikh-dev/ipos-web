export interface DesktopScannerSessionResponse {
  readonly desktopSessionId: string;
  readonly companyId: number;
  readonly createdAtUtc: string;
  readonly expiresAtUtc: string;
}

export interface ScannerPairingChallengeResponse {
  readonly token: string;
  readonly expiresAtUtc: string;
}

export interface ScannerDevicePairingRequest {
  readonly pairingToken: string;
  readonly deviceName: string;
}

export interface ScannerDeviceResponse {
  readonly deviceId: number;
  readonly companyId: number;
  readonly deviceName: string;
  readonly expiresAtUtc: string;
}