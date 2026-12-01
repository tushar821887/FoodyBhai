import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthModalComponent } from '../../components/auth-modal/auth-modal';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [CommonModule, AuthModalComponent],
  template: `
    <app-auth-modal
      [isInline]="true"
      (authenticated)="onAuthenticated()">
    </app-auth-modal>
  `,
})
export class LoginPage implements OnInit {
  private returnUrl = '/profile';

  constructor(
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    const requestedReturn = this.route.snapshot.queryParamMap.get('returnUrl');
    if (requestedReturn && requestedReturn.startsWith('/')) {
      this.returnUrl = requestedReturn;
    }

    if (this.authService.isLoggedIn()) {
      this.router.navigateByUrl(this.returnUrl);
    }
  }

  onAuthenticated(): void {
    this.router.navigateByUrl(this.returnUrl);
  }
}
