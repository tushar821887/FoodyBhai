import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap, catchError, throwError, of, map } from 'rxjs';
import { environment } from '../../environments/environment';

export interface Address {
  id?: string;
  label: string;
  fullAddress: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role?: string;
  avatar?: string | null;
  authProvider?: string;
  isVerified?: boolean;
  needsPasswordSet?: boolean;
  isGuestConverted?: boolean;
  addresses?: Address[];
}

export interface AuthResponse {
  success: boolean;
  message: string;
  user: User;
  accessToken?: string;
  isNewUser?: boolean;
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
}

export interface AuthConfig {
  otpLoginEnabled: boolean;
  emailOtpEnabled: boolean;
  smsOtpEnabled: boolean;
  firebasePhoneOtpEnabled: boolean;
  firebaseConfig: FirebaseWebConfig | null;
  googleLoginEnabled: boolean;
  googleClientId: string | null;
}

export interface OtpSendResponse {
  success: boolean;
  message: string;
  isNewUser: boolean;
  identifierType: 'email' | 'phone';
  channels: string[];
  maskedEmail?: string;
  maskedPhone?: string;
  devOtp?: string;
}

export interface OtpVerifyRequest {
  identifier: string;
  otp: string;
  name?: string;
  email?: string;
  phone?: string;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  phone?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly API_URL = environment.apiUrl;
  private readonly TOKEN_KEY = 'foodybhai_token';
  private readonly USER_KEY = 'foodybhai_user';

  private currentUserSubject = new BehaviorSubject<User | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();

  private isAuthenticatedSubject = new BehaviorSubject<boolean>(false);
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();

  private googleScriptPromise: Promise<void> | null = null;
  private firebaseAuthInstance: any = null;
  private firebaseConfigKey = '';

  constructor(
    private http: HttpClient,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {
    this.loadStoredAuth();
  }

  private loadStoredAuth(): void {
    if (!isPlatformBrowser(this.platformId)) return;

    const token = localStorage.getItem(this.TOKEN_KEY);
    const userJson = localStorage.getItem(this.USER_KEY);

    if (token && userJson) {
      try {
        const user: User = JSON.parse(userJson);
        this.currentUserSubject.next(user);
        this.isAuthenticatedSubject.next(true);
      } catch {
        this.clearAuth();
      }
    }
  }

  private extractErrorMessage(error: any, fallback: string): string {
    let message = error?.error?.message || fallback;
    if (Array.isArray(message)) {
      message = message.join(' | ');
    }
    return message;
  }

  getAuthConfig(): Observable<AuthConfig> {
    const fallbackFirebase: FirebaseWebConfig | null =
      environment.firebase?.apiKey && environment.firebase?.projectId
        ? environment.firebase
        : null;

    return this.http.get<AuthConfig>(`${this.API_URL}/auth/config`).pipe(
      map((cfg) => {
        const resolvedFirebase = cfg.firebaseConfig || fallbackFirebase;
        return {
          ...cfg,
          firebaseConfig: resolvedFirebase,
          firebasePhoneOtpEnabled: Boolean(cfg.firebasePhoneOtpEnabled || resolvedFirebase),
          googleLoginEnabled: Boolean(cfg.googleLoginEnabled || cfg.googleClientId || resolvedFirebase),
        };
      }),
      catchError(() =>
        of({
          otpLoginEnabled: true,
          emailOtpEnabled: false,
          smsOtpEnabled: false,
          firebasePhoneOtpEnabled: Boolean(fallbackFirebase),
          firebaseConfig: fallbackFirebase,
          googleLoginEnabled: Boolean(fallbackFirebase),
          googleClientId: null,
        }),
      ),
    );
  }

  checkPhoneStatus(phone: string): Observable<{ success: boolean; isNewUser: boolean; maskedPhone: string }> {
    return this.http
      .post<{ success: boolean; isNewUser: boolean; maskedPhone: string }>(
        `${this.API_URL}/auth/otp/check-phone`,
        { phone },
      )
      .pipe(
        catchError(() => of({ success: true, isNewUser: false, maskedPhone: phone })),
      );
  }

  sendLoginOtp(identifier: string): Observable<OtpSendResponse> {
    return this.http
      .post<OtpSendResponse>(`${this.API_URL}/auth/otp/send`, { identifier })
      .pipe(
        catchError((error) =>
          throwError(() => new Error(this.extractErrorMessage(error, 'Failed to send OTP. Please try again.'))),
        ),
      );
  }

  verifyLoginOtp(payload: OtpVerifyRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/otp/verify`, payload)
      .pipe(
        tap((response) => {
          if (response.success && response.accessToken) {
            this.setAuth(response.accessToken, response.user);
          }
        }),
        catchError((error) =>
          throwError(() => new Error(this.extractErrorMessage(error, 'Invalid or expired OTP code.'))),
        ),
      );
  }

  loginWithGoogle(payload: { credential?: string; accessToken?: string }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/google`, payload)
      .pipe(
        tap((response) => {
          if (response.success && response.accessToken) {
            this.setAuth(response.accessToken, response.user);
          }
        }),
        catchError((error) =>
          throwError(() => new Error(this.extractErrorMessage(error, 'Google Sign-In failed. Please try again.'))),
        ),
      );
  }

  loginWithFirebase(payload: {
    idToken: string;
    name?: string;
    email?: string;
    phone?: string;
  }): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/firebase`, payload)
      .pipe(
        tap((response) => {
          if (response.success && response.accessToken) {
            this.setAuth(response.accessToken, response.user);
          }
        }),
        catchError((error) =>
          throwError(() => new Error(this.extractErrorMessage(error, 'Verification failed. Please try again.'))),
        ),
      );
  }

  formatToE164Phone(rawPhone: string): string {
    const trimmed = (rawPhone || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('+')) {
      const digits = trimmed.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : '';
    }
    let digits = trimmed.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    if (digits.length === 10) {
      return `+91${digits}`;
    }
    if (digits.length === 12 && digits.startsWith('91')) {
      return `+${digits}`;
    }
    if (digits.length >= 10 && digits.length <= 15) {
      return `+${digits}`;
    }
    return '';
  }

  private mapFirebaseError(error: any, fallback: string): string {
    const code = error?.code || '';
    switch (code) {
      case 'auth/invalid-phone-number':
        return 'Please enter a valid 10-digit mobile number (or include country code like +91).';
      case 'auth/missing-phone-number':
        return 'Please enter your mobile number.';
      case 'auth/too-many-requests':
        return 'Too many OTP attempts. Please wait a few minutes and try again.';
      case 'auth/quota-exceeded':
        return 'Daily SMS quota exceeded. Please login with Email OTP or Google instead.';
      case 'auth/billing-not-enabled':
        return 'Real SMS OTP requires Firebase Blaze billing (or a test phone number in Firebase Console). Please use Email OTP or Continue with Google.';
      case 'auth/invalid-verification-code':
        return 'Invalid 6-digit OTP code. Please check and try again.';
      case 'auth/code-expired':
        return 'OTP code has expired. Please tap Resend OTP.';
      case 'auth/captcha-check-failed':
        return 'reCAPTCHA verification failed. Please refresh and try again.';
      case 'auth/unauthorized-domain':
        return 'This domain is not authorized in Firebase Authentication settings.';
      case 'auth/operation-not-allowed':
        return 'This sign-in provider is not enabled in Firebase Console yet.';
      case 'auth/popup-closed-by-user':
        return 'Google sign-in popup was closed before completion.';
      case 'auth/popup-blocked':
        return 'Browser blocked the Google sign-in popup. Please allow popups and try again.';
      case 'auth/network-request-failed':
        return 'Network error while reaching Firebase. Please check your internet connection.';
      default:
        return error?.message || fallback;
    }
  }

  private async ensureFirebaseAuth(cfg: FirebaseWebConfig): Promise<{ auth: any; authModule: any }> {
    if (!isPlatformBrowser(this.platformId)) {
      throw new Error('Firebase Auth only runs in the browser.');
    }

    const appModule = await import('firebase/app');
    const authModule = await import('firebase/auth');

    const configKey = `${cfg.apiKey}:${cfg.projectId}:${cfg.authDomain}`;
    if (!this.firebaseAuthInstance || this.firebaseConfigKey !== configKey) {
      const existingApps = appModule.getApps();
      const appName = 'foodybhai-web-auth';
      const existing = existingApps.find((a) => a.name === appName);
      const app = existing || appModule.initializeApp(cfg, appName);
      this.firebaseAuthInstance = authModule.getAuth(app);
      this.firebaseConfigKey = configKey;
    }

    return { auth: this.firebaseAuthInstance, authModule };
  }

  preloadFirebase(cfg: FirebaseWebConfig): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.ensureFirebaseAuth(cfg).catch(() => {});
  }

  async sendFirebasePhoneOtp(
    cfg: FirebaseWebConfig,
    rawPhone: string,
    recaptchaContainerId: string,
    size: 'invisible' | 'normal' = 'invisible',
  ): Promise<{ confirmationResult: any; e164Phone: string; recaptchaVerifier: any }> {
    const e164Phone = this.formatToE164Phone(rawPhone);
    if (!e164Phone) {
      throw new Error('Please enter a valid 10-digit mobile number (e.g. 9876543210).');
    }

    const { auth, authModule } = await this.ensureFirebaseAuth(cfg);

    const containerEl = document.getElementById(recaptchaContainerId);
    if (!containerEl) {
      throw new Error('Verification widget is not ready. Please reopen the login window and try again.');
    }
    containerEl.innerHTML = '';
    const mountEl = document.createElement('div');
    mountEl.id = `${recaptchaContainerId}-${Date.now()}`;
    containerEl.appendChild(mountEl);

    const recaptchaVerifier = new authModule.RecaptchaVerifier(auth, mountEl, {
      size,
    });

    try {
      const confirmationResult = await authModule.signInWithPhoneNumber(
        auth,
        e164Phone,
        recaptchaVerifier,
      );
      return { confirmationResult, e164Phone, recaptchaVerifier };
    } catch (error: any) {
      try {
        recaptchaVerifier.clear();
      } catch {}
      if (containerEl) {
        containerEl.innerHTML = '';
      }
      const mappedErr = new Error(
        this.mapFirebaseError(error, 'Failed to send SMS OTP. Please try again.'),
      );
      (mappedErr as any).code = error?.code;
      throw mappedErr;
    }
  }

  async confirmFirebasePhoneOtp(
    cfg: FirebaseWebConfig,
    confirmationResult: any,
    otpCode: string,
  ): Promise<string> {
    try {
      const credentialResult = await confirmationResult.confirm(otpCode);
      const idToken = await credentialResult.user.getIdToken();
      try {
        const { auth, authModule } = await this.ensureFirebaseAuth(cfg);
        await authModule.signOut(auth);
      } catch {}
      return idToken;
    } catch (error: any) {
      throw new Error(this.mapFirebaseError(error, 'Invalid or expired OTP code.'));
    }
  }

  async signInWithFirebaseGoogle(cfg: FirebaseWebConfig): Promise<string> {
    const { auth, authModule } = await this.ensureFirebaseAuth(cfg);
    try {
      const provider = new authModule.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await authModule.signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();
      try {
        await authModule.signOut(auth);
      } catch {}
      return idToken;
    } catch (error: any) {
      throw new Error(this.mapFirebaseError(error, 'Google Sign-In failed. Please try again.'));
    }
  }

  loadGoogleIdentityScript(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) {
      return Promise.reject(new Error('Google Identity Services only runs in the browser'));
    }

    const win = window as any;
    if (win.google?.accounts?.id) {
      return Promise.resolve();
    }

    if (this.googleScriptPromise) {
      return this.googleScriptPromise;
    }

    this.googleScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
      if (existing) {
        if (win.google?.accounts?.id) {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => {
          this.googleScriptPromise = null;
          reject(new Error('Failed to load Google Sign-In script'));
        }, { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        if ((window as any).google?.accounts?.id) {
          resolve();
        } else {
          this.googleScriptPromise = null;
          reject(new Error('Google Sign-In library unavailable'));
        }
      };
      script.onerror = () => {
        this.googleScriptPromise = null;
        reject(new Error('Could not load Google Sign-In script. Check network or ad-blocker.'));
      };
      document.head.appendChild(script);
    });

    return this.googleScriptPromise;
  }

  register(data: RegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/register`, data)
      .pipe(
        catchError((error) => {
          return throwError(() => new Error(this.extractErrorMessage(error, 'Registration failed. Please try again.')));
        }),
      );
  }

  login(data: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/login`, data)
      .pipe(
        tap((response) => {
          if (response.success && response.accessToken) {
            this.setAuth(response.accessToken, response.user);
          }
        }),
        catchError((error) => {
          if (error.error?.guestNeedsPassword) {
            const errObj = new Error(error.error.message || 'Guest account needs password');
            (errObj as any).guestNeedsPassword = true;
            (errObj as any).email = error.error.email;
            (errObj as any).phone = error.error.phone;
            (errObj as any).name = error.error.name;
            return throwError(() => errObj);
          }
          return throwError(() => new Error(this.extractErrorMessage(error, 'Login failed. Please try again.')));
        }),
      );
  }

  guestSetPassword(identifier: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.API_URL}/auth/guest-set-password`, { identifier, password })
      .pipe(
        tap((response) => {
          if (response.success && response.accessToken) {
            this.setAuth(response.accessToken, response.user);
          }
        }),
        catchError((error) => {
          return throwError(() => new Error(this.extractErrorMessage(error, 'Failed to set password. Please try again.')));
        })
      );
  }

  sendForgotPasswordOtp(identifier: string): Observable<{ success: boolean; message: string; maskedEmail?: string; maskedPhone?: string }> {
    return this.http.post<{ success: boolean; message: string; maskedEmail?: string; maskedPhone?: string }>(
      `${this.API_URL}/auth/forgot-password/send-otp`,
      { identifier }
    ).pipe(
      catchError((error) => {
        return throwError(() => new Error(this.extractErrorMessage(error, 'Failed to send verification OTP. Please try again.')));
      })
    );
  }

  verifyForgotPasswordOtp(identifier: string, otp: string): Observable<{ success: boolean; message: string; resetToken: string }> {
    return this.http.post<{ success: boolean; message: string; resetToken: string }>(
      `${this.API_URL}/auth/forgot-password/verify-otp`,
      { identifier, otp }
    ).pipe(
      catchError((error) => {
        return throwError(() => new Error(this.extractErrorMessage(error, 'Invalid or expired OTP code. Please check and try again.')));
      })
    );
  }

  resetPasswordWithToken(identifier: string, resetToken: string, newPassword: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(
      `${this.API_URL}/auth/forgot-password/reset`,
      { identifier, resetToken, newPassword }
    ).pipe(
      tap((response) => {
        if (response.success && response.accessToken) {
          this.setAuth(response.accessToken, response.user);
        }
      }),
      catchError((error) => {
        return throwError(() => new Error(this.extractErrorMessage(error, 'Failed to update password. Please try again.')));
      })
    );
  }

  logout(): void {
    this.clearAuth();
  }

  isLoggedIn(): boolean {
    return this.isAuthenticatedSubject.value;
  }

  getCurrentUser(): User | null {
    return this.currentUserSubject.value;
  }

  getToken(): string | null {
    if (!isPlatformBrowser(this.platformId)) return null;
    return localStorage.getItem(this.TOKEN_KEY);
  }

  public setAuth(token: string, user: User): void {
    if (!isPlatformBrowser(this.platformId)) return;

    localStorage.setItem(this.TOKEN_KEY, token);
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    this.currentUserSubject.next(user);
    this.isAuthenticatedSubject.next(true);
  }

  public setPassword(password: string): Observable<any> {
    return this.http.put<any>(`${this.API_URL}/users/me/set-password`, { password }).pipe(
      tap((updatedUser) => {
        const current = this.getCurrentUser();
        const merged: User = {
          ...(current || ({} as User)),
          ...(updatedUser || {}),
          needsPasswordSet: false,
        };
        this.currentUserSubject.next(merged);
        if (isPlatformBrowser(this.platformId)) {
          localStorage.setItem(this.USER_KEY, JSON.stringify(merged));
        }
      })
    );
  }

  private clearAuth(): void {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.USER_KEY);
    }
    this.currentUserSubject.next(null);
    this.isAuthenticatedSubject.next(false);
  }

  // --- Profile & Address Methods ---

  fetchProfile(): Observable<User> {
    return this.http.get<User>(`${this.API_URL}/users/me`).pipe(
      tap(user => {
        if (isPlatformBrowser(this.platformId)) {
          localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
        this.currentUserSubject.next(user);
      })
    );
  }

  addAddress(address: { label: string, fullAddress: string }): Observable<User> {
    return this.http.post<User>(`${this.API_URL}/users/addresses`, address).pipe(
      tap(user => {
        if (isPlatformBrowser(this.platformId)) {
          localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
        this.currentUserSubject.next(user);
      })
    );
  }

  deleteAddress(addressId: string): Observable<User> {
    return this.http.delete<User>(`${this.API_URL}/users/addresses/${addressId}`).pipe(
      tap(user => {
        if (isPlatformBrowser(this.platformId)) {
          localStorage.setItem(this.USER_KEY, JSON.stringify(user));
        }
        this.currentUserSubject.next(user);
      })
    );
  }
}
