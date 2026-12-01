import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthModalComponent } from './auth-modal';
import { AuthService, AuthConfig } from '../../services/auth.service';
import { UiService, AuthModalInitialMode } from '../../services/ui.service';

describe('AuthModalComponent', () => {
  let component: AuthModalComponent;
  let fixture: ComponentFixture<AuthModalComponent>;
  let authServiceSpy: any;
  let authModalMode$: BehaviorSubject<AuthModalInitialMode>;

  const defaultConfig: AuthConfig = {
    otpLoginEnabled: true,
    emailOtpEnabled: true,
    smsOtpEnabled: false,
    firebasePhoneOtpEnabled: false,
    firebaseConfig: null,
    googleLoginEnabled: false,
    googleClientId: null,
  };

  beforeEach(async () => {
    authModalMode$ = new BehaviorSubject<AuthModalInitialMode>('otp');

    authServiceSpy = {
      getAuthConfig: vi.fn(() => of(defaultConfig)),
      preloadFirebase: vi.fn(),
      checkPhoneStatus: vi.fn(() => of({ success: true, isNewUser: true, maskedPhone: '+91 ******3210' })),
      sendLoginOtp: vi.fn(),
      verifyLoginOtp: vi.fn(),
      sendFirebasePhoneOtp: vi.fn(),
      confirmFirebasePhoneOtp: vi.fn(),
      signInWithFirebaseGoogle: vi.fn(),
      loginWithFirebase: vi.fn(),
      loginWithGoogle: vi.fn(),
      loadGoogleIdentityScript: vi.fn(() => Promise.resolve()),
      login: vi.fn(),
      register: vi.fn(),
      guestSetPassword: vi.fn(),
      sendForgotPasswordOtp: vi.fn(),
      verifyForgotPasswordOtp: vi.fn(),
      resetPasswordWithToken: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authServiceSpy },
        {
          provide: UiService,
          useValue: {
            authModalMode$: authModalMode$.asObservable(),
            openAuthModal: vi.fn(),
            closeAuthModal: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AuthModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('defaults to OTP login mode and loads auth config', () => {
    expect(component.authMode).toBe('otp');
    expect(authServiceSpy.getAuthConfig).toHaveBeenCalled();
    expect(component.authConfig?.otpLoginEnabled).toBe(true);
  });

  it('validates empty identifier inline without duplicate banner before calling sendLoginOtp', async () => {
    component.otpIdentifier = '   ';
    await component.onSendLoginOtp();
    expect(component.errorMessage).toBe('');
    expect(component.fieldErrors['otpIdentifier']).toContain('mobile number or email');
    expect(authServiceSpy.sendLoginOtp).not.toHaveBeenCalled();
  });

  it('moves to verify step and handles new-user Email OTP verification', async () => {
    authServiceSpy.sendLoginOtp.mockReturnValue(
      of({
        success: true,
        message: 'A 6-digit login code has been sent to te***t@example.com.',
        isNewUser: true,
        identifierType: 'email',
        channels: ['email'],
        maskedEmail: 'te***t@example.com',
      }),
    );

    authServiceSpy.verifyLoginOtp.mockReturnValue(
      of({
        success: true,
        message: 'Account created & logged in successfully!',
        accessToken: 'jwt-token-123',
        user: {
          id: 'u1',
          name: 'Test Foody',
          email: 'test@example.com',
          role: 'user',
        },
      }),
    );

    const closeSpy = vi.spyOn(component.close, 'emit');
    const authSpy = vi.spyOn(component.authenticated, 'emit');

    component.otpIdentifier = 'test@example.com';
    await component.onSendLoginOtp();

    expect(component.otpStep).toBe('verify');
    expect(component.otpIsNewUser).toBe(true);
    expect(component.otpMaskedEmail).toBe('te***t@example.com');

    component.otpName = 'Test Foody';
    component.otpCode = '123456';
    await component.onVerifyLoginOtp();

    expect(authServiceSpy.verifyLoginOtp).toHaveBeenCalledWith({
      identifier: 'test@example.com',
      otp: '123456',
      name: 'Test Foody',
      phone: undefined,
      email: undefined,
    });
    expect(authSpy).toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalled();
  });

  it('sends and confirms Firebase Phone OTP when Firebase is enabled', async () => {
    const firebaseCfg = {
      apiKey: 'mock-firebase-key',
      authDomain: 'foody-bhai.firebaseapp.com',
      projectId: 'foody-bhai',
    };
    component.authConfig = {
      ...defaultConfig,
      firebasePhoneOtpEnabled: true,
      firebaseConfig: firebaseCfg,
    };

    const mockConfirmation = { confirm: vi.fn() };
    authServiceSpy.sendFirebasePhoneOtp.mockResolvedValue({
      confirmationResult: mockConfirmation,
      e164Phone: '+919876543210',
      recaptchaVerifier: { clear: vi.fn() },
    });
    authServiceSpy.confirmFirebasePhoneOtp.mockResolvedValue('firebase-id-token-xyz');
    authServiceSpy.loginWithFirebase.mockReturnValue(
      of({
        success: true,
        message: 'Logged in successfully!',
        accessToken: 'backend-jwt-token',
        user: {
          id: 'u-fb-1',
          name: 'Phone User',
          email: '9876543210@foodybhai.in',
          phone: '9876543210',
          role: 'user',
        },
      }),
    );

    const closeSpy = vi.spyOn(component.close, 'emit');
    component.otpIdentifier = '9876543210';
    await component.onSendLoginOtp();

    expect(authServiceSpy.sendFirebasePhoneOtp).toHaveBeenCalledWith(
      firebaseCfg,
      '9876543210',
      'recaptcha-container',
      'invisible',
    );
    expect(component.otpStep).toBe('verify');
    expect(component.otpIdentifierType).toBe('phone');

    component.otpName = 'Phone User';
    component.otpCode = '654321';
    await component.onVerifyLoginOtp();

    expect(authServiceSpy.confirmFirebasePhoneOtp).toHaveBeenCalledWith(
      firebaseCfg,
      mockConfirmation,
      '654321',
    );
    expect(authServiceSpy.loginWithFirebase).toHaveBeenCalledWith({
      idToken: 'firebase-id-token-xyz',
      name: 'Phone User',
      email: undefined,
      phone: '9876543210',
    });
    expect(closeSpy).toHaveBeenCalled();
  });

  it('falls back to backend OTP when Firebase throws auth/billing-not-enabled', async () => {
    const firebaseCfg = {
      apiKey: 'mock-firebase-key',
      authDomain: 'foody-bhai.firebaseapp.com',
      projectId: 'foody-bhai',
    };
    component.authConfig = {
      ...defaultConfig,
      firebasePhoneOtpEnabled: true,
      firebaseConfig: firebaseCfg,
    };

    const billingErr: any = new Error(
      'Real SMS OTP requires Firebase Blaze billing (or a test phone number in Firebase Console).',
    );
    billingErr.code = 'auth/billing-not-enabled';
    authServiceSpy.sendFirebasePhoneOtp.mockRejectedValue(billingErr);
    authServiceSpy.sendLoginOtp.mockReturnValue(
      of({
        success: true,
        message: 'SMS gateway is unavailable; your 6-digit login code was sent to your registered email pu***a@gmail.com.',
        isNewUser: false,
        identifierType: 'phone',
        channels: ['email'],
        maskedEmail: 'pu***a@gmail.com',
      }),
    );

    component.otpIdentifier = '8218870579';
    await component.onSendLoginOtp();

    expect(authServiceSpy.sendLoginOtp).toHaveBeenCalledWith('8218870579');
    expect(component.otpStep).toBe('verify');
    expect(component.otpMaskedEmail).toBe('pu***a@gmail.com');
  });

  it('surfaces backend error on invalid OTP', async () => {
    component.otpIdentifier = 'test@example.com';
    component.otpStep = 'verify';
    component.otpCode = '999999';
    authServiceSpy.verifyLoginOtp.mockReturnValue(
      throwError(() => new Error('Invalid OTP code. Please check and try again.')),
    );

    await component.onVerifyLoginOtp();
    expect(component.errorMessage).toBe('Invalid OTP code. Please check and try again.');
  });

  it('shows setup guidance when Google Sign-In is clicked before client ID or Firebase is configured', async () => {
    await component.onGoogleButtonClick();
    expect(component.infoMessage).toContain('GOOGLE_CLIENT_ID');
  });

  it('authenticates via backend when Google credential callback fires', () => {
    authServiceSpy.loginWithGoogle.mockReturnValue(
      of({
        success: true,
        message: 'Signed in with Google successfully!',
        accessToken: 'google-jwt',
        user: {
          id: 'g1',
          name: 'Google User',
          email: 'g@gmail.com',
          role: 'user',
        },
      }),
    );

    const closeSpy = vi.spyOn(component.close, 'emit');
    (component as any).handleGoogleCredentialResponse({ credential: 'mock.id.token' });

    expect(authServiceSpy.loginWithGoogle).toHaveBeenCalledWith({ credential: 'mock.id.token' });
    expect(closeSpy).toHaveBeenCalled();
  });

  it('validates registration password strength, mismatch, and terms checkbox inline without duplicate banner before API call', () => {
    component.switchToMode('register');
    component.formData = {
      name: 'Rahul Sharma',
      email: 'rahul@example.com',
      phone: '9876543210',
      password: 'weak',
      confirmPassword: 'weak',
      acceptTerms: false,
    };

    component.onSubmit();
    expect(component.errorMessage).toBe('');
    expect(component.fieldErrors['registerPassword']).toContain('at least 8');
    expect(authServiceSpy.register).not.toHaveBeenCalled();

    component.formData.password = 'StrongPass1';
    component.formData.confirmPassword = 'DifferentPass1';
    component.onSubmit();
    expect(component.errorMessage).toBe('');
    expect(component.fieldErrors['registerConfirmPassword']).toContain('do not match');
    expect(authServiceSpy.register).not.toHaveBeenCalled();

    component.formData.confirmPassword = 'StrongPass1';
    component.onSubmit();
    expect(component.errorMessage).toBe('');
    expect(component.fieldErrors['registerTerms']).toContain('Terms of Use');
    expect(authServiceSpy.register).not.toHaveBeenCalled();
  });
});
