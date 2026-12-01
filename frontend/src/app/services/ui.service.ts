import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type AuthModalInitialMode = 'otp' | 'login' | 'register';

@Injectable({
  providedIn: 'root'
})
export class UiService {
  private authModalOpenSubject = new BehaviorSubject<boolean>(false);
  public authModalOpen$ = this.authModalOpenSubject.asObservable();

  private authModalModeSubject = new BehaviorSubject<AuthModalInitialMode>('otp');
  public authModalMode$ = this.authModalModeSubject.asObservable();

  openAuthModal(mode: AuthModalInitialMode = 'otp') {
    this.authModalModeSubject.next(mode);
    this.authModalOpenSubject.next(true);
  }

  closeAuthModal() {
    this.authModalOpenSubject.next(false);
  }
}
