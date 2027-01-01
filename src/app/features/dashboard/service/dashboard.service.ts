import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { DashboardOverview } from '../models/dashboard.model';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  getOverview(companyId: number, branchId: number | null): Observable<DashboardOverview> {
    const companyUrl = `${this.apiUrl}/${companyId}`;
    const scopedUrl = branchId === null ? companyUrl : `${companyUrl}/branches/${branchId}`;
    return this.http.get<DashboardOverview>(`${scopedUrl}/dashboard/overview`);
  }
}