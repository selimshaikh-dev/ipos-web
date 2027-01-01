import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { DashboardBranchMetrics } from '../../../../../dashboard/models/dashboard.model';

@Component({
  selector: 'app-branch-dashboard-operations',
  standalone: true,
  imports: [DecimalPipe, RouterLink],
  templateUrl: './branch-dashboard-operations.html',
  styleUrl: './branch-dashboard-operations.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BranchDashboardOperations {
  readonly metrics = input.required<DashboardBranchMetrics>();
}