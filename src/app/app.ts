import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import {
  NotificationContainer
} from './shared/components/notification-container/notification-container';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NotificationContainer],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {}