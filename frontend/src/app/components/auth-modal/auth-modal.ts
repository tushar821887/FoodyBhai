import {
  Component,
  EventEmitter,
  Input,
  Output,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ViewChild,
  ElementRef,
  ChangeDetectorRef,
  NgZone,
  Inject,
  PLATFORM_ID,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService, AuthConfig } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  PasswordRuleChecks,
  cleanPhoneDigits,
  getPasswordStrengthChecks,
  validateConfirmPassword,
  validateEmail,
  validateEmailOrPhone,
  validateName,
  validateOtp,
  validatePassword,
  validatePhone,
} from '../../utils/form-validators';

type AuthMode = 'otp' | 'login' | 'register' | 'guest-lookup' | 'guest-set-password' | 'forgot-password';

@Component({
  selector: 'app-auth-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auth-modal.html',
  styleUrl: './auth-modal.css',
})
export class AuthModalComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() isInline = false;
  @Output() close = new EventEmitter<void>();
  @Output() authenticated = new EventEmitter<void>();

  @ViewChild('googleBtnHost') googleBtnHost?: ElementRef<HTMLDivElement>;

  authMode: AuthMode = 'otp';
  isLoading = false;
  isGoogleLoading = false;
  errorMessage = '';
  infoMessage = '';
  fieldErrors: Record<string, string> = {};

  // Server auth capabilities
  authConfig: AuthConfig | null = null;
  googleScriptReady = false;
  googleScriptFailed = false;
  private googleInitializedForClientId = '';
  private modeSub?: Subscription;

  // Password Login / Register state
  formData = {
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    acceptTerms: false,
  };
  showLoginPassword = false;
  showRegisterPassword = false;
  showRegisterConfirmPassword = false;

  // OTP Login state (Email OTP + Firebase Phone OTP / Fast2SMS)
  otpIdentifier = '';
  otpCode = '';
  otpName = '';
  otpExtraPhone = '';
  otpExtraEmail = '';
  otpStep: 'identifier' | 'verify' = 'identifier';
  otpIsNewUser = false;
  otpIdentifierType: 'email' | 'phone' = 'email';
  otpMaskedEmail = '';
  otpMaskedPhone = '';
  otpSuccessMessage = '';
  otpResendCountdown = 0;
  private otpResendInterval: any = null;

  // Firebase Phone Auth state
  private isFirebasePhoneFlow = false;
  private firebaseConfirmationResult: any = null;
  private firebaseRecaptchaVerifier: any = null;
  readonly recaptchaContainerId = 'recaptcha-container';

  // Guest Account state
  guestIdentifier = '';
  guestNewPassword = '';
  guestConfirmPassword = '';
  guestMessage = '';

  // Forgot Password / OTP State (Standard 3-Step Process)
  forgotIdentifier = '';
  forgotOtp = '';
  forgotResetToken = '';
  forgotNewPassword = '';
  forgotConfirmPassword = '';
  forgotStep: 'identifier' | 'verify' | 'new-password' = 'identifier';
  forgotSuccessMessage = '';
  forgotMaskedEmail = '';
  forgotMaskedPhone = '';
  showNewPassword = false;
  showConfirmPassword = false;
  resendCountdown = 0;
  private resendInterval: any = null;

  constructor(
    private authService: AuthService,
    private uiService: UiService,
    private router: Router,
    public cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  ngOnInit() {
    this.modeSub = this.uiService.authModalMode$.subscribe((initialMode) => {
      if (initialMode && ['otp', 'login', 'register'].includes(initialMode)) {
        this.authMode = initialMode;
      }
    });

    if (isPlatformBrowser(this.platformId)) {
      this.authService.getAuthConfig().subscribe((cfg) => {
        this.ngZone.run(() => {
          this.authConfig = cfg;
          if (cfg.firebaseConfig) {
            this.authService.preloadFirebase(cfg.firebaseConfig);
          }
          this.cdr.detectChanges();
          if (cfg.googleClientId) {
            this.initGoogleSignIn(cfg.googleClientId);
          }
        });
      });
    }
  }

  ngAfterViewInit() {
    if (isPlatformBrowser(this.platformId) && this.authConfig?.googleClientId) {
      this.renderGoogleButton();
    }
  }

  ngOnDestroy() {
    if (this.resendInterval) {
      clearInterval(this.resendInterval);
      this.resendInterval = null;
    }
    if (this.otpResendInterval) {
      clearInterval(this.otpResendInterval);
      this.otpResendInterval = null;
    }
    this.clearFirebaseRecaptcha();
    this.modeSub?.unsubscribe();
  }

  get showPrimaryAuthTabs(): boolean {
    return this.authMode === 'otp' || this.authMode === 'login' || this.authMode === 'register';
  }

  get showGoogleSection(): boolean {
    return this.showPrimaryAuthTabs;
  }

  get hasPhoneOtpChannel(): boolean {
    return Boolean(this.authConfig?.firebasePhoneOtpEnabled || this.authConfig?.smsOtpEnabled);
  }

  get otpIdentifierPlaceholder(): string {
    if (this.hasPhoneOtpChannel) {
      return '10-digit Mobile Number or Email *';
    }
    return 'Enter Email (or registered Phone) *';
  }

  get isLoginMode(): boolean {
    return this.authMode === 'login';
  }

  get registerPasswordChecks(): PasswordRuleChecks {
    return getPasswordStrengthChecks(this.formData.password);
  }

  clearFieldError(field: string) {
    if (this.fieldErrors[field]) {
      delete this.fieldErrors[field];
    }
    if (this.errorMessage) {
      this.errorMessage = '';
    }
  }

  private setFieldError(field: string, msg: string): string {
    if (msg) {
      this.fieldErrors[field] = msg;
    } else {
      delete this.fieldErrors[field];
    }
    return msg;
  }

  validateAuthField(field: string): string {
    switch (field) {
      case 'otpIdentifier':
        return this.setFieldError('otpIdentifier', validateEmailOrPhone(this.otpIdentifier, 'Mobile number or email'));
      case 'otpCode':
        return this.setFieldError('otpCode', validateOtp(this.otpCode));
      case 'otpName':
        return this.setFieldError(
          'otpName',
          this.otpIsNewUser ? validateName(this.otpName, { required: true, label: 'Full name' }) : '',
        );
      case 'otpExtraPhone':
        return this.setFieldError(
          'otpExtraPhone',
          validatePhone(this.otpExtraPhone, { required: false, allowE164: true }),
        );
      case 'otpExtraEmail':
        return this.setFieldError(
          'otpExtraEmail',
          validateEmail(this.otpExtraEmail, { required: false }),
        );
      case 'loginIdentifier':
        return this.setFieldError('loginIdentifier', validateEmailOrPhone(this.formData.email, 'Email or mobile number'));
      case 'loginPassword':
        return this.setFieldError(
          'loginPassword',
          validatePassword(this.formData.password, { required: true, minLength: 1, requireComplexity: false }),
        );
      case 'registerName':
        return this.setFieldError('registerName', validateName(this.formData.name, { required: true }));
      case 'registerPhone':
        return this.setFieldError(
          'registerPhone',
          validatePhone(this.formData.phone, { required: false, allowE164: true }),
        );
      case 'registerEmail':
        return this.setFieldError('registerEmail', validateEmail(this.formData.email, { required: true }));
      case 'registerPassword':
        return this.setFieldError(
          'registerPassword',
          validatePassword(this.formData.password, {
            required: true,
            minLength: 8,
            maxLength: 128,
            requireComplexity: true,
          }),
        );
      case 'registerConfirmPassword':
        return this.setFieldError(
          'registerConfirmPassword',
          validateConfirmPassword(this.formData.password, this.formData.confirmPassword),
        );
      case 'registerTerms':
        return this.setFieldError(
          'registerTerms',
          this.formData.acceptTerms ? '' : 'Please accept the Terms of Use & Privacy Policy.',
        );
      case 'forgotIdentifier':
        return this.setFieldError('forgotIdentifier', validateEmailOrPhone(this.forgotIdentifier));
      case 'forgotOtp':
        return this.setFieldError('forgotOtp', validateOtp(this.forgotOtp));
      case 'forgotNewPassword':
        return this.setFieldError(
          'forgotNewPassword',
          validatePassword(this.forgotNewPassword, {
            required: true,
            minLength: 6,
            maxLength: 128,
            requireComplexity: false,
            label: 'New password',
          }),
        );
      case 'forgotConfirmPassword':
        return this.setFieldError(
          'forgotConfirmPassword',
          validateConfirmPassword(this.forgotNewPassword, this.forgotConfirmPassword),
        );
      case 'guestLookupIdentifier':
        return this.setFieldError(
          'guestLookupIdentifier',
          (this.guestIdentifier || '').trim().length >= 3
            ? ''
            : 'Please enter a valid Phone Number, Email, or Order ID.',
        );
      case 'guestIdentifier':
        return this.setFieldError('guestIdentifier', validateEmailOrPhone(this.guestIdentifier));
      case 'guestNewPassword':
        return this.setFieldError(
          'guestNewPassword',
          validatePassword(this.guestNewPassword, {
            required: true,
            minLength: 6,
            maxLength: 128,
            requireComplexity: false,
            label: 'New password',
          }),
        );
      case 'guestConfirmPassword':
        return this.setFieldError(
          'guestConfirmPassword',
          validateConfirmPassword(this.guestNewPassword, this.guestConfirmPassword),
        );
      default:
        return '';
    }
  }

  switchToMode(mode: AuthMode) {
    if (mode !== 'otp') {
      this.clearFirebaseRecaptcha();
    }
    this.authMode = mode;
    this.errorMessage = '';
    this.infoMessage = '';
    this.guestMessage = '';
    this.fieldErrors = {};

    if (mode === 'otp') {
      if (this.formData.email && !this.otpIdentifier) {
        this.otpIdentifier = this.formData.email;
      }
    }
    if (mode === 'guest-lookup' && (this.formData.email || this.otpIdentifier)) {
      this.guestIdentifier = this.formData.email || this.otpIdentifier;
    }
    if (mode === 'forgot-password') {
      this.forgotStep = 'identifier';
      this.forgotOtp = '';
      this.forgotResetToken = '';
      this.forgotNewPassword = '';
      this.forgotConfirmPassword = '';
      this.forgotSuccessMessage = '';
      if (this.formData.email || this.otpIdentifier) {
        this.forgotIdentifier = this.formData.email || this.otpIdentifier;
      }
    }
    this.cdr.detectChanges();

    if (this.showGoogleSection && this.authConfig?.googleClientId) {
      setTimeout(() => this.renderGoogleButton(), 0);
    }
  }

  toggleMode() {
    this.switchToMode(this.authMode === 'register' ? 'otp' : 'register');
  }

  closeModal() {
    this.clearFirebaseRecaptcha();
    this.close.emit();
  }

  private completeAuthentication() {
    this.authenticated.emit();
    this.closeModal();
  }

  private clearFirebaseRecaptcha() {
    if (this.firebaseRecaptchaVerifier) {
      try {
        this.firebaseRecaptchaVerifier.clear();
      } catch {}
      this.firebaseRecaptchaVerifier = null;
    }
    if (isPlatformBrowser(this.platformId)) {
      const el = document.getElementById(this.recaptchaContainerId);
      if (el) {
        el.innerHTML = '';
      }
    }
  }

  // =====================================================================
  // GOOGLE SIGN-IN (GIS ID Token OR Firebase Google Popup)
  // =====================================================================

  private initGoogleSignIn(clientId: string) {
    this.authService
      .loadGoogleIdentityScript()
      .then(() => {
        this.ngZone.run(() => {
          this.googleScriptReady = true;
          this.googleScriptFailed = false;
          const google = (window as any).google;
          if (!google?.accounts?.id) return;

          if (this.googleInitializedForClientId !== clientId) {
            google.accounts.id.initialize({
              client_id: clientId,
              callback: (response: { credential?: string }) => {
                this.ngZone.run(() => this.handleGoogleCredentialResponse(response));
              },
              auto_select: false,
              cancel_on_tap_outside: true,
            });
            this.googleInitializedForClientId = clientId;
          }

          this.cdr.detectChanges();
          setTimeout(() => this.renderGoogleButton(), 0);
        });
      })
      .catch(() => {
        this.ngZone.run(() => {
          this.googleScriptReady = false;
          this.googleScriptFailed = true;
          this.cdr.detectChanges();
        });
      });
  }

  private renderGoogleButton() {
    if (!isPlatformBrowser(this.platformId)) return;
    if (!this.googleScriptReady || !this.googleBtnHost?.nativeElement) return;

    const google = (window as any).google;
    if (!google?.accounts?.id) return;

    const host = this.googleBtnHost.nativeElement;
    host.innerHTML = '';

    const containerWidth = Math.min(Math.max(host.clientWidth || 360, 220), 400);
    google.accounts.id.renderButton(host, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'rectangular',
      logo_alignment: 'left',
      width: containerWidth,
    });
  }

  private handleGoogleCredentialResponse(response: { credential?: string }) {
    this.errorMessage = '';
    this.infoMessage = '';

    if (!response?.credential) {
      this.errorMessage = 'Google Sign-In did not return a credential. Please try again.';
      this.cdr.detectChanges();
      return;
    }

    this.isGoogleLoading = true;
    this.cdr.detectChanges();

    this.authService.loginWithGoogle({ credential: response.credential }).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.isGoogleLoading = false;
          if (res.success) {
            this.completeAuthentication();
          }
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.isGoogleLoading = false;
          this.errorMessage = err.message || 'Google Sign-In failed. Please try again.';
          this.cdr.detectChanges();
        });
      },
    });
  }

  async onGoogleButtonClick() {
    this.errorMessage = '';
    this.infoMessage = '';

    if (this.authConfig?.googleClientId) {
      if (this.googleScriptFailed) {
        this.googleScriptFailed = false;
        this.initGoogleSignIn(this.authConfig.googleClientId);
        return;
      }
      const google = (window as any).google;
      if (google?.accounts?.id) {
        google.accounts.id.prompt();
      }
      return;
    }

    if (this.authConfig?.firebaseConfig) {
      this.isGoogleLoading = true;
      this.cdr.detectChanges();
      try {
        const idToken = await this.authService.signInWithFirebaseGoogle(this.authConfig.firebaseConfig);
        this.authService.loginWithFirebase({ idToken }).subscribe({
          next: (res) => {
            this.ngZone.run(() => {
              this.isGoogleLoading = false;
              if (res.success) {
                this.completeAuthentication();
              }
              this.cdr.detectChanges();
            });
          },
          error: (err) => {
            this.ngZone.run(() => {
              this.isGoogleLoading = false;
              this.errorMessage = err.message || 'Google Sign-In failed. Please try again.';
              this.cdr.detectChanges();
            });
          },
        });
      } catch (err: any) {
        this.ngZone.run(() => {
          this.isGoogleLoading = false;
          this.errorMessage = err?.message || 'Google Sign-In failed. Please try again.';
          this.cdr.detectChanges();
        });
      }
      return;
    }

    this.infoMessage =
      'Google Sign-In is not configured yet. Admin can add GOOGLE_CLIENT_ID or FIREBASE_API_KEY in Admin Settings or backend/.env.';
    this.cdr.detectChanges();
  }

  // =====================================================================
  // LOGIN WITH OTP (Firebase Phone Auth for Mobile + SMTP for Email)
  // =====================================================================

  async onSendLoginOtp() {
    this.errorMessage = '';
    this.infoMessage = '';
    this.otpSuccessMessage = '';

    const idErr = this.validateAuthField('otpIdentifier');
    if (idErr) {
      this.cdr.detectChanges();
      return;
    }

    const cleanId = (this.otpIdentifier || '').trim();
    const isEmail = cleanId.includes('@');

    if (!isEmail && this.authConfig?.firebasePhoneOtpEnabled && this.authConfig?.firebaseConfig) {
      this.isLoading = true;
      this.isFirebasePhoneFlow = true;
      this.cdr.detectChanges();

      try {
        this.clearFirebaseRecaptcha();

        this.authService.checkPhoneStatus(cleanId).subscribe((status) => {
          this.ngZone.run(() => {
            this.otpIsNewUser = status.isNewUser;
            if (status.maskedPhone) {
              this.otpMaskedPhone = status.maskedPhone;
            }
            this.cdr.detectChanges();
          });
        });

        const { confirmationResult, e164Phone, recaptchaVerifier } =
          await this.authService.sendFirebasePhoneOtp(
            this.authConfig.firebaseConfig,
            cleanId,
            this.recaptchaContainerId,
            'invisible',
          );

        this.ngZone.run(() => {
          this.firebaseConfirmationResult = confirmationResult;
          this.firebaseRecaptchaVerifier = recaptchaVerifier;
          this.isLoading = false;
          this.otpStep = 'verify';
          this.otpCode = '';
          this.fieldErrors = {};
          this.otpIdentifierType = 'phone';
          this.otpMaskedPhone = this.otpMaskedPhone || e164Phone;
          this.otpMaskedEmail = '';
          this.otpSuccessMessage = `A 6-digit SMS verification code has been sent to ${e164Phone}.`;
          this.startOtpResendTimer();
          this.cdr.detectChanges();
        });
      } catch (err: any) {
        const code = err?.code || '';
        if (code === 'auth/billing-not-enabled' || code === 'auth/quota-exceeded') {
          this.ngZone.run(() => {
            this.isFirebasePhoneFlow = false;
            this.firebaseConfirmationResult = null;
            this.authService.sendLoginOtp(cleanId).subscribe({
              next: (res) => {
                this.ngZone.run(() => {
                  this.isLoading = false;
                  this.otpStep = 'verify';
                  this.otpCode = '';
                  this.fieldErrors = {};
                  this.otpIsNewUser = Boolean(res.isNewUser);
                  this.otpIdentifierType = res.identifierType || 'email';
                  this.otpMaskedEmail = res.maskedEmail || '';
                  this.otpMaskedPhone = res.maskedPhone || '';
                  this.otpSuccessMessage = res.message || 'Verification code sent successfully.';
                  if (res.devOtp) {
                    this.infoMessage = `Dev Mode OTP: ${res.devOtp}`;
                  }
                  this.startOtpResendTimer();
                  this.cdr.detectChanges();
                });
              },
              error: () => {
                this.ngZone.run(() => {
                  this.isLoading = false;
                  this.errorMessage =
                    err?.message ||
                    'Real SMS OTP requires Firebase Blaze billing (or Fast2SMS). Please enter your Email address or Continue with Google.';
                  this.cdr.detectChanges();
                });
              },
            });
          });
          return;
        }

        this.ngZone.run(() => {
          this.isLoading = false;
          this.isFirebasePhoneFlow = false;
          this.firebaseConfirmationResult = null;
          this.errorMessage = err?.message || 'Failed to send SMS OTP. Please try again.';
          this.cdr.detectChanges();
        });
      }
      return;
    }

    this.isFirebasePhoneFlow = false;
    this.firebaseConfirmationResult = null;
    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService.sendLoginOtp(cleanId).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.otpStep = 'verify';
          this.otpCode = '';
          this.fieldErrors = {};
          this.otpIsNewUser = Boolean(res.isNewUser);
          this.otpIdentifierType = res.identifierType || 'email';
          this.otpMaskedEmail = res.maskedEmail || '';
          this.otpMaskedPhone = res.maskedPhone || '';
          this.otpSuccessMessage = res.message || 'Verification code sent successfully.';
          if (res.devOtp) {
            this.infoMessage = `Dev Mode OTP: ${res.devOtp}`;
          }
          this.startOtpResendTimer();
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.errorMessage =
            err.message || 'Failed to send OTP. Please check your email/mobile number.';
          this.cdr.detectChanges();
        });
      },
    });
  }

  async onVerifyLoginOtp() {
    this.errorMessage = '';
    this.infoMessage = '';

    const cleanOtp = (this.otpCode || '').replace(/\D/g, '').trim();
    this.otpCode = cleanOtp;

    const otpErr = this.validateAuthField('otpCode');
    const nameErr = this.validateAuthField('otpName');
    const extraPhoneErr =
      this.otpIsNewUser && this.otpIdentifierType === 'email'
        ? this.validateAuthField('otpExtraPhone')
        : '';
    const extraEmailErr =
      this.otpIsNewUser && this.otpIdentifierType === 'phone'
        ? this.validateAuthField('otpExtraEmail')
        : '';

    const firstError = nameErr || extraPhoneErr || extraEmailErr || otpErr;
    if (firstError) {
      this.cdr.detectChanges();
      return;
    }

    if (this.isFirebasePhoneFlow && this.firebaseConfirmationResult && this.authConfig?.firebaseConfig) {
      this.isLoading = true;
      this.cdr.detectChanges();

      try {
        const idToken = await this.authService.confirmFirebasePhoneOtp(
          this.authConfig.firebaseConfig,
          this.firebaseConfirmationResult,
          cleanOtp,
        );

        this.authService
          .loginWithFirebase({
            idToken,
            name: this.otpName.trim() || undefined,
            email: this.otpExtraEmail.trim() || undefined,
            phone: this.otpIdentifier.trim(),
          })
          .subscribe({
            next: (res) => {
              this.ngZone.run(() => {
                this.isLoading = false;
                if (res.success) {
                  this.completeAuthentication();
                }
                this.cdr.detectChanges();
              });
            },
            error: (err) => {
              this.ngZone.run(() => {
                this.isLoading = false;
                this.errorMessage =
                  err.message || 'Could not complete login after OTP verification.';
                this.cdr.detectChanges();
              });
            },
          });
      } catch (err: any) {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.errorMessage = err?.message || 'Invalid or expired OTP code. Please try again.';
          this.cdr.detectChanges();
        });
      }
      return;
    }

    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService
      .verifyLoginOtp({
        identifier: this.otpIdentifier.trim(),
        otp: cleanOtp,
        name: this.otpName.trim() || undefined,
        phone: this.otpIdentifierType === 'email' ? this.otpExtraPhone.trim() || undefined : undefined,
        email: this.otpIdentifierType === 'phone' ? this.otpExtraEmail.trim() || undefined : undefined,
      })
      .subscribe({
        next: (res) => {
          this.ngZone.run(() => {
            this.isLoading = false;
            if (res.success) {
              this.completeAuthentication();
            }
            this.cdr.detectChanges();
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            this.isLoading = false;
            this.errorMessage =
              err.message || 'Invalid or expired OTP code. Please check and try again.';
            this.cdr.detectChanges();
          });
        },
      });
  }

  backToOtpIdentifier() {
    this.otpStep = 'identifier';
    this.otpCode = '';
    this.fieldErrors = {};
    this.isFirebasePhoneFlow = false;
    this.firebaseConfirmationResult = null;
    this.clearFirebaseRecaptcha();
    this.errorMessage = '';
    this.infoMessage = '';
    this.cdr.detectChanges();
  }

  private startOtpResendTimer() {
    this.otpResendCountdown = 30;
    if (this.otpResendInterval) {
      clearInterval(this.otpResendInterval);
      this.otpResendInterval = null;
    }
    this.cdr.detectChanges();

    this.otpResendInterval = setInterval(() => {
      this.ngZone.run(() => {
        this.otpResendCountdown--;
        if (this.otpResendCountdown <= 0) {
          clearInterval(this.otpResendInterval);
          this.otpResendInterval = null;
        }
        this.cdr.detectChanges();
      });
    }, 1000);
  }

  // =====================================================================
  // FORGOT PASSWORD (3-Step Process)
  // =====================================================================

  backToIdentifier() {
    this.forgotStep = 'identifier';
    this.errorMessage = '';
    this.fieldErrors = {};
    this.cdr.detectChanges();
  }

  toggleShowNewPassword() {
    this.showNewPassword = !this.showNewPassword;
    this.cdr.detectChanges();
  }

  toggleShowConfirmPassword() {
    this.showConfirmPassword = !this.showConfirmPassword;
    this.cdr.detectChanges();
  }

  onSendForgotOtp() {
    this.errorMessage = '';
    this.forgotSuccessMessage = '';
    const err = this.validateAuthField('forgotIdentifier');
    if (err) {
      this.cdr.detectChanges();
      return;
    }

    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService.sendForgotPasswordOtp(this.forgotIdentifier.trim()).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.forgotStep = 'verify';
          this.fieldErrors = {};
          this.forgotSuccessMessage = res.message || 'Verification code sent successfully.';
          this.forgotMaskedEmail = res.maskedEmail || '';
          this.forgotMaskedPhone = res.maskedPhone || '';
          this.startResendTimer();
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.errorMessage =
            err.message || 'Failed to send verification code. Please check your email/phone.';
          this.cdr.detectChanges();
        });
      },
    });
  }

  startResendTimer() {
    this.resendCountdown = 30;
    if (this.resendInterval) {
      clearInterval(this.resendInterval);
      this.resendInterval = null;
    }
    this.cdr.detectChanges();

    this.resendInterval = setInterval(() => {
      this.ngZone.run(() => {
        this.resendCountdown--;
        if (this.resendCountdown <= 0) {
          clearInterval(this.resendInterval);
          this.resendInterval = null;
        }
        this.cdr.detectChanges();
      });
    }, 1000);
  }

  onVerifyOtpSubmit() {
    this.errorMessage = '';
    this.forgotOtp = (this.forgotOtp || '').replace(/\D/g, '').trim();
    const err = this.validateAuthField('forgotOtp');
    if (err) {
      this.cdr.detectChanges();
      return;
    }

    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService.verifyForgotPasswordOtp(this.forgotIdentifier.trim(), this.forgotOtp).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.forgotResetToken = res.resetToken;
          this.forgotStep = 'new-password';
          this.fieldErrors = {};
          this.forgotSuccessMessage =
            res.message || 'Verification successful. Please create your new password below.';
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.errorMessage =
            err.message || 'Invalid or expired OTP code. Please check and try again.';
          this.cdr.detectChanges();
        });
      },
    });
  }

  onSetNewPasswordSubmit() {
    this.errorMessage = '';
    const pwErr = this.validateAuthField('forgotNewPassword');
    const confirmErr = this.validateAuthField('forgotConfirmPassword');
    if (pwErr || confirmErr) {
      this.cdr.detectChanges();
      return;
    }
    if (!this.forgotResetToken) {
      this.errorMessage = 'Password reset session has expired. Please verify OTP code again.';
      this.forgotStep = 'verify';
      this.cdr.detectChanges();
      return;
    }

    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService
      .resetPasswordWithToken(
        this.forgotIdentifier.trim(),
        this.forgotResetToken,
        this.forgotNewPassword,
      )
      .subscribe({
        next: (res) => {
          this.ngZone.run(() => {
            this.isLoading = false;
            if (res.success) {
              this.completeAuthentication();
              this.router.navigate(['/profile']);
            }
            this.cdr.detectChanges();
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            this.isLoading = false;
            this.errorMessage = err.message || 'Failed to update password. Please try again.';
            this.cdr.detectChanges();
          });
        },
      });
  }

  // =====================================================================
  // GUEST ORDER TRACKING / PASSWORD SETUP
  // =====================================================================

  onGuestLookupTrack() {
    this.errorMessage = '';
    const err = this.validateAuthField('guestLookupIdentifier');
    if (err) {
      this.cdr.detectChanges();
      return;
    }
    const id = this.guestIdentifier.trim();
    this.closeModal();
    this.router.navigate(['/orders'], { queryParams: { track: id } });
  }

  onGuestSetPasswordSubmit() {
    this.errorMessage = '';
    const idErr = this.validateAuthField('guestIdentifier');
    const pwErr = this.validateAuthField('guestNewPassword');
    const confirmErr = this.validateAuthField('guestConfirmPassword');
    if (idErr || pwErr || confirmErr) {
      this.cdr.detectChanges();
      return;
    }

    this.isLoading = true;
    this.cdr.detectChanges();

    this.authService.guestSetPassword(this.guestIdentifier.trim(), this.guestNewPassword).subscribe({
      next: (res) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          if (res.success) {
            this.completeAuthentication();
            this.router.navigate(['/orders']);
          }
          this.cdr.detectChanges();
        });
      },
      error: (err) => {
        this.ngZone.run(() => {
          this.isLoading = false;
          this.errorMessage =
            err.message || 'Failed to set password. Please check your details.';
          this.cdr.detectChanges();
        });
      },
    });
  }

  // =====================================================================
  // PASSWORD LOGIN & CLASSIC REGISTER
  // =====================================================================

  onSubmit() {
    this.errorMessage = '';
    this.infoMessage = '';

    if (this.authMode === 'login') {
      const idErr = this.validateAuthField('loginIdentifier');
      const pwErr = this.validateAuthField('loginPassword');
      if (idErr || pwErr) {
        this.cdr.detectChanges();
        return;
      }

      this.isLoading = true;
      this.cdr.detectChanges();

      this.authService
        .login({ email: this.formData.email.trim(), password: this.formData.password })
        .subscribe({
          next: (res) => {
            this.ngZone.run(() => {
              this.isLoading = false;
              if (res.success) {
                this.completeAuthentication();
              }
              this.cdr.detectChanges();
            });
          },
          error: (err: any) => {
            this.ngZone.run(() => {
              this.isLoading = false;
              if (err.guestNeedsPassword) {
                this.guestIdentifier = err.email || err.phone || this.formData.email;
                this.authMode = 'guest-set-password';
                this.fieldErrors = {};
                this.guestMessage = `Guest account found for ${this.guestIdentifier}! You haven't set a password yet. Create your password below to log in, or track your live order directly.`;
                this.cdr.detectChanges();
                return;
              }
              this.errorMessage = err.message || 'Login failed. Please check your credentials.';
              this.cdr.detectChanges();
            });
          },
        });
    } else if (this.authMode === 'register') {
      const nameErr = this.validateAuthField('registerName');
      const phoneErr = this.validateAuthField('registerPhone');
      const emailErr = this.validateAuthField('registerEmail');
      const pwErr = this.validateAuthField('registerPassword');
      const confirmErr = this.validateAuthField('registerConfirmPassword');
      const termsErr = this.validateAuthField('registerTerms');

      const firstError = nameErr || phoneErr || emailErr || pwErr || confirmErr || termsErr;
      if (firstError) {
        this.cdr.detectChanges();
        return;
      }

      this.isLoading = true;
      this.cdr.detectChanges();

      const cleanedPhone = this.formData.phone.trim()
        ? cleanPhoneDigits(this.formData.phone) || this.formData.phone.trim()
        : undefined;

      this.authService
        .register({
          name: this.formData.name.trim(),
          email: this.formData.email.trim().toLowerCase(),
          password: this.formData.password,
          phone: cleanedPhone,
        })
        .subscribe({
          next: (res) => {
            this.ngZone.run(() => {
              if (res.success) {
                this.authService
                  .login({ email: this.formData.email.trim().toLowerCase(), password: this.formData.password })
                  .subscribe({
                    next: () => {
                      this.ngZone.run(() => {
                        this.isLoading = false;
                        this.completeAuthentication();
                        this.cdr.detectChanges();
                      });
                    },
                    error: () => {
                      this.ngZone.run(() => {
                        this.isLoading = false;
                        this.switchToMode('login');
                        this.cdr.detectChanges();
                      });
                    },
                  });
              } else {
                this.isLoading = false;
                this.cdr.detectChanges();
              }
            });
          },
          error: (err) => {
            this.ngZone.run(() => {
              this.isLoading = false;
              this.errorMessage = err.message || 'Registration failed. Please try again.';
              this.cdr.detectChanges();
            });
          },
        });
    }
  }
}
