import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Dashboard } from '../../../dashboard/pages/dashboard/dashboard';

@Component({
  selector: 'app-branch-dashboard',
  standalone: true,
  imports: [Dashboard],
  templateUrl: './branch-dashboard.html',
  styleUrl: './branch-dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BranchDashboard {}