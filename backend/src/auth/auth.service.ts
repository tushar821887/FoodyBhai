import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import axios from 'axios';
import * as nodemailer from 'nodemailer';
import { UsersService } from '../users/users.service';
import { AgentsService } from '../agents/agents.service';
import { SettingsService } from '../settings/settings.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { SendLoginOtpDto } from './dto/send-login-otp.dto';
import { VerifyLoginOtpDto } from './dto/verify-login-otp.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { FirebaseLoginDto } from './dto/firebase-login.dto';
import { JwtPayload } from './strategies/jwt.strategy';
import { OtpChallenge, OtpChallengeDocument } from './schemas/otp-challenge.schema';

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

interface VerifiedFirebaseToken {
  uid: string;
  phoneNumber: string | null;
  email: string | null;
  emailVerified: boolean;
  name: string;
  picture: string | null;
  signInProvider: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private jwksCache: Record<string, { keys: JwkKey[]; expiresAt: number }> = {};

  constructor(
    private readonly usersService: UsersService,
    private readonly agentsService: AgentsService,
    private readonly jwtService: JwtService,
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService,
    @InjectModel(OtpChallenge.name)
    private readonly otpChallengeModel: Model<OtpChallengeDocument>,
  ) {}

  generateTokenForUser(user: any): string {
    const payload: JwtPayload = {
      sub: user._id ? user._id.toString() : user.id,
      email: user.email,
      role: user.role || 'user',
    };
    return this.jwtService.sign(payload);
  }

  private formatUserPayload(user: any) {
    return {
      id: user._id ? user._id.toString() : user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || undefined,
      role: user.role || 'user',
      avatar: user.avatar || null,
      authProvider: user.authProvider || 'local',
      isVerified: Boolean(user.isVerified),
      needsPasswordSet: Boolean(user.needsPasswordSet),
      addresses: user.addresses || [],
    };
  }

  private isVerifiedNonGuestAccount(user: any): boolean {
    if (!user) return false;
    return Boolean(
      user.googleId ||
      user.firebaseUid ||
      user.isVerified ||
      user.authProvider === 'otp' ||
      user.authProvider === 'google' ||
      user.authProvider === 'firebase_phone' ||
      user.authProvider === 'firebase_google',
    );
  }

  private isSyntheticGuestEmail(email?: string | null): boolean {
    if (!email) return true;
    const trimmed = email.trim().toLowerCase();
    return /^(?:\d+|guest_\d*_\d+)@foodybhai\.in$/.test(trimmed);
  }

  private parseIdentifier(raw: string): { type: 'email' | 'phone'; normalized: string } {
    const trimmed = (raw || '').trim();
    if (!trimmed) {
      throw new BadRequestException('Please enter your Email or 10-digit Mobile Number.');
    }

    if (trimmed.includes('@')) {
      const email = trimmed.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        throw new BadRequestException('Please enter a valid email address.');
      }
      return { type: 'email', normalized: email };
    }

    const cleanPhone = this.usersService.cleanPhone(trimmed);
    if (!/^\d{10}$/.test(cleanPhone)) {
      throw new BadRequestException('Please enter a valid email address or 10-digit mobile number.');
    }
    return { type: 'phone', normalized: cleanPhone };
  }

  private hashOtp(identifier: string, otp: string): string {
    const secret = this.configService.get<string>('JWT_SECRET') || 'foodybhai-otp-secret';
    return crypto
      .createHmac('sha256', secret)
      .update(`${identifier}:${otp}`)
      .digest('hex');
  }

  private verifyOtpHash(identifier: string, otp: string, expectedHash: string): boolean {
    const actualHash = this.hashOtp(identifier, otp);
    const a = Buffer.from(actualHash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private deriveNameFromEmail(email: string): string {
    const local = (email || '').split('@')[0] || '';
    const cleaned = local.replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').trim();
    if (cleaned.length >= 2) {
      return cleaned
        .split(/\s+/)
        .slice(0, 3)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ')
        .slice(0, 100);
    }
    return 'Foody User';
  }

  private async getDeliveryAndOAuthConfig() {
    const smtpHost =
      process.env.SMTP_HOST || (await this.settingsService.getSetting('smtp_host')) || '';
    const smtpUser =
      process.env.SMTP_USER || (await this.settingsService.getSetting('smtp_user')) || '';
    const smtpPass =
      process.env.SMTP_PASS || (await this.settingsService.getSetting('smtp_pass')) || '';
    const smtpPortRaw =
      process.env.SMTP_PORT || (await this.settingsService.getSetting('smtp_port')) || '465';
    const smtpPort = Number(smtpPortRaw) || 465;
    let smtpFrom =
      process.env.SMTP_FROM || (await this.settingsService.getSetting('smtp_from')) || '';

    if (smtpUser && (!smtpFrom || !smtpFrom.includes(smtpUser))) {
      smtpFrom = `"Foody Bhai" <${smtpUser}>`;
    }

    const fast2smsKey =
      process.env.FAST2SMS_API_KEY ||
      (await this.settingsService.getSetting('fast2sms_api_key')) ||
      '';

    const googleClientId = (
      process.env.GOOGLE_CLIENT_ID ||
      (await this.settingsService.getSetting('google_client_id')) ||
      ''
    )
      .toString()
      .trim();

    const firebaseApiKey = (
      process.env.FIREBASE_API_KEY ||
      (await this.settingsService.getSetting('firebase_api_key')) ||
      ''
    )
      .toString()
      .trim();

    const firebaseProjectId = (
      process.env.FIREBASE_PROJECT_ID ||
      (await this.settingsService.getSetting('firebase_project_id')) ||
      'foody-bhai'
    )
      .toString()
      .trim();

    const firebaseAuthDomain = (
      process.env.FIREBASE_AUTH_DOMAIN ||
      (await this.settingsService.getSetting('firebase_auth_domain')) ||
      `${firebaseProjectId}.firebaseapp.com`
    )
      .toString()
      .trim();

    const firebaseAppId = (
      process.env.FIREBASE_APP_ID ||
      (await this.settingsService.getSetting('firebase_app_id')) ||
      ''
    )
      .toString()
      .trim();

    return {
      smtpHost: smtpHost.toString().trim(),
      smtpUser: smtpUser.toString().trim(),
      smtpPass: smtpPass.toString(),
      smtpPort,
      smtpFrom: smtpFrom.toString().trim(),
      fast2smsKey: fast2smsKey.toString().trim(),
      googleClientId,
      firebaseApiKey,
      firebaseProjectId,
      firebaseAuthDomain,
      firebaseAppId,
      firebaseEnabled: Boolean(firebaseApiKey && firebaseProjectId),
      emailOtpEnabled: Boolean(smtpHost && smtpUser && smtpPass),
      smsOtpEnabled: Boolean(fast2smsKey && fast2smsKey.toString().trim()),
    };
  }

  private async sendOtpEmail(
    toEmail: string,
    recipientName: string,
    otp: string,
    purpose: 'login' | 'forgot_password',
  ): Promise<boolean> {
    if (!toEmail || this.isSyntheticGuestEmail(toEmail)) {
      return false;
    }

    const cfg = await this.getDeliveryAndOAuthConfig();
    if (!cfg.emailOtpEnabled) {
      this.logger.warn(
        `SMTP settings not configured. Cannot send ${purpose} OTP email to ${this.maskEmail(toEmail)}.`,
      );
      return false;
    }

    const isLogin = purpose === 'login';
    const subject = isLogin
      ? `${otp} is your Foody Bhai Login OTP`
      : 'Your Foody Bhai Password Reset Code';
    const introText = isLogin
      ? 'Use the one-time verification code below to securely sign in to your Foody Bhai account:'
      : 'You requested to reset your account password. Use the verification code below to verify your identity:';

    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
        tls: {
          rejectUnauthorized: false,
        },
      });

      await transporter.sendMail({
        from: cfg.smtpFrom || `"Foody Bhai" <${cfg.smtpUser}>`,
        to: toEmail,
        subject,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <h2 style="color: #ea580c; text-align: center; margin-bottom: 8px;">Foody Bhai</h2>
            <p style="color: #475569; font-size: 15px; line-height: 1.5;">Hi <strong>${recipientName || 'Foody'}</strong>,</p>
            <p style="color: #475569; font-size: 14px; line-height: 1.5;">${introText}</p>
            <div style="text-align: center; margin: 25px 0;">
              <span style="display: inline-block; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #1e293b; background: #f8fafc; padding: 12px 28px; border-radius: 10px; border: 2px dashed #cbd5e1;">${otp}</span>
            </div>
            <p style="color: #64748b; font-size: 13px;">This code is valid for <strong>10 minutes</strong>. Never share this OTP with anyone.</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">
            <p style="color: #94a3b8; font-size: 12px; text-align: center;">Foody Bhai - Fresh & Authentic Taste | Meerut, India</p>
          </div>
        `,
      });
      this.logger.log(`${purpose} OTP email sent to ${this.maskEmail(toEmail)}`);
      return true;
    } catch (err: any) {
      this.logger.error(`Failed to send ${purpose} OTP email via SMTP:`, err?.message || err);
      return false;
    }
  }

  private async sendOtpSms(phone: string, otp: string): Promise<boolean> {
    const cleanPhone = this.usersService.cleanPhone(phone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return false;
    }

    const cfg = await this.getDeliveryAndOAuthConfig();
    if (!cfg.smsOtpEnabled) {
      return false;
    }

    try {
      const response = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        {
          route: 'otp',
          variables_values: otp,
          numbers: cleanPhone,
        },
        {
          headers: { authorization: cfg.fast2smsKey },
          timeout: 10000,
        },
      );
      if (response?.data && response.data.return === false) {
        this.logger.error('Fast2SMS rejected OTP SMS:', JSON.stringify(response.data));
        return false;
      }
      this.logger.log(`OTP SMS sent to ${this.maskPhone(cleanPhone)}`);
      return true;
    } catch (err: any) {
      this.logger.error('Failed to send SMS via Fast2SMS:', err?.message || err);
      return false;
    }
  }

  async getAuthConfig() {
    const cfg = await this.getDeliveryAndOAuthConfig();
    return {
      otpLoginEnabled: true,
      emailOtpEnabled: cfg.emailOtpEnabled,
      smsOtpEnabled: cfg.smsOtpEnabled,
      firebasePhoneOtpEnabled: cfg.firebaseEnabled,
      firebaseConfig: cfg.firebaseEnabled
        ? {
            apiKey: cfg.firebaseApiKey,
            authDomain: cfg.firebaseAuthDomain,
            projectId: cfg.firebaseProjectId,
            ...(cfg.firebaseAppId ? { appId: cfg.firebaseAppId } : {}),
          }
        : null,
      googleLoginEnabled: Boolean(cfg.googleClientId || cfg.firebaseEnabled),
      googleClientId: cfg.googleClientId || null,
    };
  }

  async checkPhoneStatus(phone: string) {
    const { type, normalized } = this.parseIdentifier(phone);
    if (type !== 'phone') {
      throw new BadRequestException('Please provide a valid 10-digit mobile number.');
    }
    const existing = await this.usersService.findByPhone(normalized);
    return {
      success: true,
      isNewUser: !existing,
      maskedPhone: this.maskPhone(normalized),
    };
  }

  async register(registerDto: RegisterDto) {
    const user = await this.usersService.createUser(
      registerDto.name,
      registerDto.email,
      registerDto.password,
      registerDto.phone,
    );

    this.logger.log(`User registered: ${user.email}`);

    return {
      success: true,
      message: 'Registration successful',
      user: this.formatUserPayload(user),
    };
  }

  async login(loginDto: LoginDto) {
    const identifier = (loginDto.email || '').trim();
    let user = await this.usersService.findByEmailOrPhone(identifier);
    let role = user ? user.role : null;
    let passwordHash = user ? user.passwordHash : null;
    let userId = user ? user._id.toString() : null;
    let name = user ? user.name : null;
    let phone = user ? user.phone : null;
    let email = user ? user.email : identifier.toLowerCase();
    let needsPasswordSet = user ? (user as any).needsPasswordSet : false;

    if (!user) {
      const agent = await this.agentsService.findByEmail(identifier.toLowerCase());
      if (agent) {
        role = 'agent';
        passwordHash = agent.passwordHash || '';
        userId = agent._id.toString();
        name = agent.name;
        phone = agent.phone;
        email = agent.email || identifier.toLowerCase();
        user = agent as any;
      }
    }

    if (!user) {
      throw new UnauthorizedException('Invalid email, phone number, or password');
    }

    // If account has no password set yet
    if (!passwordHash || needsPasswordSet) {
      if (this.isVerifiedNonGuestAccount(user)) {
        throw new UnauthorizedException(
          'This account uses OTP or Google Sign-In and has no password set. Please sign in with OTP or Google, or use Forgot Password to set one.',
        );
      }
      throw new UnauthorizedException({
        guestNeedsPassword: true,
        email: email,
        phone: phone,
        name: name,
        message:
          'This guest account does not have a password set yet. Please create a password to log in, or track your live order.',
      });
    }

    let isPasswordValid = false;
    if (passwordHash && !passwordHash.startsWith('$2')) {
      isPasswordValid = loginDto.password === passwordHash;
    } else {
      isPasswordValid = await bcrypt.compare(loginDto.password, passwordHash || '');
    }
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload: JwtPayload = {
      sub: userId as string,
      email: email,
      role: role as string,
    };

    const accessToken = this.jwtService.sign(payload);

    this.logger.log(`User logged in: ${email}`);

    return {
      success: true,
      message: 'Login successful',
      accessToken,
      user: {
        id: userId,
        name: name,
        email: email,
        role: role,
        phone: phone,
        avatar: (user as any).avatar || null,
        authProvider: (user as any).authProvider || 'local',
        isVerified: Boolean((user as any).isVerified),
        needsPasswordSet: false,
        addresses: (user as any).addresses || [],
      },
    };
  }

  async sendLoginOtp(dto: SendLoginOtpDto) {
    const { type, normalized } = this.parseIdentifier(dto.identifier);
    const now = new Date();

    // Rate-limit & resend cooldown check
    const existingChallenge = await this.otpChallengeModel
      .findOne({ identifier: normalized, purpose: 'login' })
      .exec();

    if (existingChallenge) {
      const msSinceLastSent = now.getTime() - new Date(existingChallenge.lastSentAt).getTime();
      if (msSinceLastSent < 30_000) {
        const waitSec = Math.max(1, Math.ceil((30_000 - msSinceLastSent) / 1000));
        throw new BadRequestException(`Please wait ${waitSec}s before requesting another OTP.`);
      }

      const windowAgeMs = now.getTime() - new Date(existingChallenge.windowStartAt).getTime();
      if (windowAgeMs < 15 * 60_000 && existingChallenge.sendCount >= 5) {
        throw new BadRequestException(
          'Too many OTP requests. Please wait 15 minutes before trying again.',
        );
      }
    }

    const existingUser = await this.usersService.findByEmailOrPhone(normalized);
    const isNewUser = !existingUser;

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = this.hashOtp(normalized, otp);
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

    const windowExpired =
      !existingChallenge ||
      now.getTime() - new Date(existingChallenge.windowStartAt).getTime() >= 15 * 60_000;

    await this.otpChallengeModel.findOneAndUpdate(
      { identifier: normalized, purpose: 'login' },
      {
        identifier: normalized,
        identifierType: type,
        purpose: 'login',
        otpHash,
        attempts: 0,
        sendCount: windowExpired ? 1 : (existingChallenge?.sendCount || 0) + 1,
        windowStartAt: windowExpired ? now : existingChallenge!.windowStartAt,
        lastSentAt: now,
        expiresAt,
      },
      { upsert: true, new: true },
    );

    let emailSent = false;
    let smsSent = false;
    const channels: string[] = [];
    const recipientName =
      existingUser?.name || (type === 'email' ? this.deriveNameFromEmail(normalized) : 'Foody');

    if (type === 'email') {
      emailSent = await this.sendOtpEmail(normalized, recipientName, otp, 'login');
      if (emailSent) channels.push('email');
    } else {
      smsSent = await this.sendOtpSms(normalized, otp);
      if (smsSent) channels.push('sms');

      if (!smsSent && existingUser?.email && !this.isSyntheticGuestEmail(existingUser.email)) {
        emailSent = await this.sendOtpEmail(existingUser.email, recipientName, otp, 'login');
        if (emailSent) channels.push('email');
      }
    }

    const devEcho = process.env.OTP_DEV_ECHO === 'true';

    if (!emailSent && !smsSent && !devEcho) {
      await this.otpChallengeModel.deleteOne({ identifier: normalized, purpose: 'login' }).exec();

      const cfg = await this.getDeliveryAndOAuthConfig();
      if (type === 'phone' && !cfg.smsOtpEnabled) {
        throw new BadRequestException(
          cfg.emailOtpEnabled
            ? 'SMS OTP is not configured on the server yet. Please enter your Email address to receive an OTP, or continue with Google.'
            : 'OTP delivery is not configured on the server yet. Please try password or Google Sign-In.',
        );
      }
      throw new BadRequestException(
        'Could not send OTP right now. Please verify your email/phone or try again shortly.',
      );
    }

    const maskedEmail =
      type === 'email'
        ? this.maskEmail(normalized)
        : emailSent && existingUser?.email
          ? this.maskEmail(existingUser.email)
          : '';
    const maskedPhone = type === 'phone' && smsSent ? this.maskPhone(normalized) : '';

    const deliveryTarget =
      channels.includes('sms') && channels.includes('email')
        ? `${maskedPhone} and ${maskedEmail}`
        : channels.includes('sms')
          ? maskedPhone
          : maskedEmail ||
            (type === 'email' ? this.maskEmail(normalized) : this.maskPhone(normalized));

    let message = `A 6-digit login code has been sent to ${deliveryTarget}.`;
    if (type === 'phone' && !smsSent && emailSent) {
      message = `SMS gateway is unavailable; your 6-digit login code was sent to your registered email ${maskedEmail}.`;
    } else if (devEcho && !emailSent && !smsSent) {
      message = `[Dev Mode] OTP generated for ${deliveryTarget}.`;
      this.logger.warn(`[OTP_DEV_ECHO] Login OTP for ${normalized}: ${otp}`);
    }

    return {
      success: true,
      message,
      isNewUser,
      identifierType: type,
      channels,
      maskedEmail: maskedEmail || undefined,
      maskedPhone: maskedPhone || undefined,
      ...(devEcho ? { devOtp: otp } : {}),
    };
  }

  async verifyLoginOtp(dto: VerifyLoginOtpDto) {
    const { type, normalized } = this.parseIdentifier(dto.identifier);
    const cleanOtp = (dto.otp || '').trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      throw new BadRequestException('Please enter a valid 6-digit OTP code.');
    }

    const challenge = await this.otpChallengeModel
      .findOne({ identifier: normalized, purpose: 'login' })
      .exec();

    if (!challenge || new Date() > new Date(challenge.expiresAt)) {
      if (challenge) {
        await this.otpChallengeModel.deleteOne({ _id: challenge._id }).exec();
      }
      throw new BadRequestException('OTP has expired or was not requested. Please request a new code.');
    }

    if (challenge.attempts >= 5) {
      await this.otpChallengeModel.deleteOne({ _id: challenge._id }).exec();
      throw new BadRequestException('Too many invalid OTP attempts. Please request a new OTP code.');
    }

    const isValid = this.verifyOtpHash(normalized, cleanOtp, challenge.otpHash);
    if (!isValid) {
      const nextAttempts = challenge.attempts + 1;
      if (nextAttempts >= 5) {
        await this.otpChallengeModel.deleteOne({ _id: challenge._id }).exec();
        throw new BadRequestException('Too many invalid OTP attempts. Please request a new OTP code.');
      }
      await this.otpChallengeModel
        .updateOne({ _id: challenge._id }, { $inc: { attempts: 1 } })
        .exec();
      throw new BadRequestException('Invalid OTP code. Please check and try again.');
    }

    await this.otpChallengeModel.deleteOne({ _id: challenge._id }).exec();

    let user = await this.usersService.findByEmailOrPhone(normalized);
    let isNewUser = false;

    if (user) {
      user.isVerified = true;
      user.lastLoginAt = new Date();
      if (user.isGuestConverted) {
        user.needsPasswordSet = false;
      }
      if (dto.name && dto.name.trim().length >= 2 && (!user.name || user.name === 'Foody Guest')) {
        user.name = dto.name.trim().slice(0, 100);
      }
      if (type === 'email' && dto.phone && !user.phone) {
        const cleanP = this.usersService.cleanPhone(dto.phone);
        if (cleanP.length === 10) {
          user.phone = cleanP;
        }
      }
      await user.save();
    } else {
      isNewUser = true;
      let email = '';
      let phone: string | undefined;

      if (type === 'email') {
        email = normalized;
        if (dto.phone) {
          const cleanP = this.usersService.cleanPhone(dto.phone);
          if (cleanP.length === 10) {
            phone = cleanP;
          }
        }
      } else {
        phone = normalized;
        if (dto.email) {
          const requestedEmail = dto.email.toLowerCase().trim();
          const emailTaken = await this.usersService.findByEmail(requestedEmail);
          if (emailTaken) {
            throw new ConflictException(
              'This email address is already registered to another account. Please login with that email instead.',
            );
          }
          email = requestedEmail;
        } else {
          email = `${phone}@foodybhai.in`;
        }
      }

      const providedName = (dto.name || '').trim();
      const resolvedName =
        providedName.length >= 2
          ? providedName
          : type === 'email'
            ? this.deriveNameFromEmail(email)
            : 'Foody User';

      user = await this.usersService.createOtpUser({
        name: resolvedName,
        email,
        phone,
      });
    }

    const accessToken = this.generateTokenForUser(user);
    this.logger.log(`OTP login successful (${isNewUser ? 'new user' : 'existing user'}): ${user.email}`);

    return {
      success: true,
      message: isNewUser
        ? 'Account created & logged in successfully!'
        : 'Logged in successfully!',
      isNewUser,
      accessToken,
      user: this.formatUserPayload(user),
    };
  }

  private async getJwksKeys(jwksUrl: string, forceRefresh = false): Promise<JwkKey[]> {
    const now = Date.now();
    const cached = this.jwksCache[jwksUrl];
    if (!forceRefresh && cached && cached.expiresAt > now) {
      return cached.keys;
    }

    const response = await axios.get(jwksUrl, { timeout: 8000 });
    const keys: JwkKey[] = Array.isArray(response?.data?.keys) ? response.data.keys : [];
    if (keys.length === 0) {
      throw new UnauthorizedException('Unable to load verification public keys.');
    }

    let maxAgeSec = 3600;
    const cacheControl = response.headers?.['cache-control'];
    if (typeof cacheControl === 'string') {
      const match = cacheControl.match(/max-age=(\d+)/i);
      if (match) {
        maxAgeSec = Math.max(60, parseInt(match[1], 10));
      }
    }

    this.jwksCache[jwksUrl] = {
      keys,
      expiresAt: now + maxAgeSec * 1000,
    };
    return keys;
  }

  private async verifyRs256JwtWithJwks(token: string, jwksUrl: string, label: string): Promise<any> {
    const parts = (token || '').split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException(`Invalid ${label} token format.`);
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    let header: any;
    let payload: any;
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException(`Malformed ${label} token.`);
    }

    if (header?.alg !== 'RS256' || !header?.kid) {
      throw new UnauthorizedException(`Unsupported ${label} token algorithm.`);
    }

    let keys = await this.getJwksKeys(jwksUrl, false);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await this.getJwksKeys(jwksUrl, true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) {
      throw new UnauthorizedException(`${label} signing key could not be verified.`);
    }

    const publicKey = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
    const signatureValid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${headerB64}.${payloadB64}`),
      publicKey,
      Buffer.from(signatureB64, 'base64url'),
    );

    if (!signatureValid) {
      throw new UnauthorizedException(`Invalid ${label} token signature.`);
    }

    return payload;
  }

  private async verifyGoogleIdToken(
    credential: string,
    expectedClientId: string,
  ): Promise<VerifiedGoogleProfile> {
    const payload = await this.verifyRs256JwtWithJwks(
      credential,
      'https://www.googleapis.com/oauth2/v3/certs',
      'Google',
    );

    const validIssuers = ['https://accounts.google.com', 'accounts.google.com'];
    if (!validIssuers.includes(payload?.iss)) {
      throw new UnauthorizedException('Invalid Google token issuer.');
    }

    if (payload?.aud !== expectedClientId) {
      throw new UnauthorizedException('Google token audience mismatch.');
    }

    if (typeof payload?.exp !== 'number' || payload.exp * 1000 < Date.now() - 60_000) {
      throw new UnauthorizedException('Google sign-in session has expired. Please try again.');
    }

    const emailVerified = payload?.email_verified === true || payload?.email_verified === 'true';
    if (!emailVerified || !payload?.email || !payload?.sub) {
      throw new UnauthorizedException('Google account email is not verified.');
    }

    return {
      sub: String(payload.sub),
      email: String(payload.email).toLowerCase().trim(),
      name: String(payload.name || '').trim(),
      picture: typeof payload.picture === 'string' ? payload.picture : null,
    };
  }

  private async verifyFirebaseIdToken(
    idToken: string,
    expectedProjectId: string,
  ): Promise<VerifiedFirebaseToken> {
    const payload = await this.verifyRs256JwtWithJwks(
      idToken,
      'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
      'Firebase',
    );

    const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
    if (payload?.iss !== expectedIssuer) {
      throw new UnauthorizedException('Invalid Firebase token issuer.');
    }

    if (payload?.aud !== expectedProjectId) {
      throw new UnauthorizedException('Firebase token project mismatch.');
    }

    const nowMs = Date.now();
    if (typeof payload?.exp !== 'number' || payload.exp * 1000 < nowMs - 60_000) {
      throw new UnauthorizedException('Firebase session has expired. Please try again.');
    }

    if (typeof payload?.iat !== 'number' || payload.iat * 1000 > nowMs + 60_000) {
      throw new UnauthorizedException('Invalid Firebase token issue timestamp.');
    }

    if (typeof payload?.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
      throw new UnauthorizedException('Invalid Firebase user subject.');
    }

    return {
      uid: payload.sub,
      phoneNumber: typeof payload.phone_number === 'string' ? payload.phone_number : null,
      email:
        typeof payload.email === 'string' && payload.email.includes('@')
          ? payload.email.toLowerCase().trim()
          : null,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      picture: typeof payload.picture === 'string' ? payload.picture : null,
      signInProvider: payload?.firebase?.sign_in_provider || 'firebase',
    };
  }

  private async verifyGoogleAccessToken(
    accessToken: string,
    expectedClientId: string,
  ): Promise<VerifiedGoogleProfile> {
    try {
      const tokenInfoRes = await axios.get('https://oauth2.googleapis.com/tokeninfo', {
        params: { access_token: accessToken },
        timeout: 8000,
      });
      const info = tokenInfoRes.data || {};
      if (info.aud !== expectedClientId && info.azp !== expectedClientId) {
        throw new UnauthorizedException('Google token client mismatch.');
      }

      const userInfoRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 8000,
      });
      const profile = userInfoRes.data || {};
      const emailVerified = profile.email_verified === true || profile.email_verified === 'true';
      if (!emailVerified || !profile.email || !profile.sub) {
        throw new UnauthorizedException('Google account email is not verified.');
      }

      return {
        sub: String(profile.sub),
        email: String(profile.email).toLowerCase().trim(),
        name: String(profile.name || '').trim(),
        picture: typeof profile.picture === 'string' ? profile.picture : null,
      };
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
      throw new UnauthorizedException('Failed to verify Google access token.');
    }
  }

  async loginWithGoogle(dto: GoogleLoginDto) {
    const cfg = await this.getDeliveryAndOAuthConfig();
    if (!cfg.googleClientId) {
      throw new BadRequestException(
        'Google Sign-In is not configured on the server yet. Please set GOOGLE_CLIENT_ID.',
      );
    }

    let profile: VerifiedGoogleProfile;
    if (dto.credential && dto.credential.trim()) {
      profile = await this.verifyGoogleIdToken(dto.credential.trim(), cfg.googleClientId);
    } else if (dto.accessToken && dto.accessToken.trim()) {
      profile = await this.verifyGoogleAccessToken(dto.accessToken.trim(), cfg.googleClientId);
    } else {
      throw new BadRequestException('Google credential or access token is required.');
    }

    let user = await this.usersService.findByGoogleId(profile.sub);
    let isNewUser = false;

    if (!user) {
      user = await this.usersService.findByEmail(profile.email);
    }

    if (user) {
      user.googleId = profile.sub;
      user.isVerified = true;
      user.lastLoginAt = new Date();
      if (profile.picture) {
        user.avatar = profile.picture;
      }
      if (user.isGuestConverted) {
        user.needsPasswordSet = false;
      }
      if ((!user.name || user.name === 'Foody Guest') && profile.name.length >= 2) {
        user.name = profile.name.slice(0, 100);
      }
      await user.save();
    } else {
      isNewUser = true;
      const fallbackName =
        profile.name.length >= 2 ? profile.name : this.deriveNameFromEmail(profile.email);
      user = await this.usersService.createGoogleUser({
        name: fallbackName,
        email: profile.email,
        googleId: profile.sub,
        avatar: profile.picture || undefined,
      });
    }

    const accessToken = this.generateTokenForUser(user);
    this.logger.log(`Google login successful (${isNewUser ? 'new user' : 'existing user'}): ${user.email}`);

    return {
      success: true,
      message: isNewUser
        ? 'Account created & signed in with Google!'
        : 'Signed in with Google successfully!',
      isNewUser,
      accessToken,
      user: this.formatUserPayload(user),
    };
  }

  async loginWithFirebase(dto: FirebaseLoginDto) {
    const cfg = await this.getDeliveryAndOAuthConfig();
    const projectId = cfg.firebaseProjectId || 'foody-bhai';

    const verified = await this.verifyFirebaseIdToken(dto.idToken.trim(), projectId);
    const cleanPhone = verified.phoneNumber
      ? this.usersService.cleanPhone(verified.phoneNumber)
      : '';

    const hasVerifiedEmail = Boolean(verified.email && verified.emailVerified);
    if (!cleanPhone && !hasVerifiedEmail) {
      throw new UnauthorizedException(
        'Firebase account must have a verified phone number or verified email address.',
      );
    }

    let user = await this.usersService.findByFirebaseUid(verified.uid);
    let isNewUser = false;

    if (!user && cleanPhone) {
      user = await this.usersService.findByPhone(cleanPhone);
    }
    if (!user && hasVerifiedEmail && verified.email) {
      user = await this.usersService.findByEmail(verified.email);
    }

    if (user) {
      user.firebaseUid = verified.uid;
      user.isVerified = true;
      user.lastLoginAt = new Date();
      if (user.isGuestConverted) {
        user.needsPasswordSet = false;
      }
      if (cleanPhone && !user.phone) {
        user.phone = cleanPhone;
      }
      if (verified.picture && !user.avatar) {
        user.avatar = verified.picture;
      }
      const preferredName = (dto.name || verified.name || '').trim();
      if ((!user.name || user.name === 'Foody Guest') && preferredName.length >= 2) {
        user.name = preferredName.slice(0, 100);
      }
      await user.save();
    } else {
      isNewUser = true;
      let resolvedEmail = '';
      if (hasVerifiedEmail && verified.email) {
        resolvedEmail = verified.email;
      } else if (dto.email) {
        const requestedEmail = dto.email.toLowerCase().trim();
        const emailTaken = await this.usersService.findByEmail(requestedEmail);
        if (emailTaken) {
          throw new ConflictException(
            'This email address is already registered to another account. Please login with that email instead.',
          );
        }
        resolvedEmail = requestedEmail;
      } else {
        resolvedEmail = `${cleanPhone || verified.uid}@foodybhai.in`;
      }

      const preferredName = (dto.name || verified.name || '').trim();
      const resolvedName =
        preferredName.length >= 2
          ? preferredName
          : !this.isSyntheticGuestEmail(resolvedEmail)
            ? this.deriveNameFromEmail(resolvedEmail)
            : 'Foody User';

      const providerLabel = cleanPhone ? 'firebase_phone' : 'firebase_google';
      user = await this.usersService.createFirebaseUser({
        name: resolvedName,
        email: resolvedEmail,
        phone: cleanPhone || undefined,
        firebaseUid: verified.uid,
        avatar: verified.picture || undefined,
        authProvider: providerLabel,
      });
    }

    const accessToken = this.generateTokenForUser(user);
    this.logger.log(
      `Firebase login (${verified.signInProvider}, ${isNewUser ? 'new user' : 'existing user'}): ${user.email}`,
    );

    return {
      success: true,
      message: isNewUser
        ? 'Account created & logged in successfully!'
        : 'Logged in successfully!',
      isNewUser,
      accessToken,
      user: this.formatUserPayload(user),
    };
  }

  async guestSetPassword(identifier: string, newPassword: string) {
    if (!newPassword || newPassword.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters long.');
    }
    const cleanId = (identifier || '').trim();
    const user = await this.usersService.findByEmailOrPhone(cleanId);
    if (!user) {
      throw new NotFoundException('Account not found with this email or phone number.');
    }

    if (user.passwordHash || !user.needsPasswordSet || this.isVerifiedNonGuestAccount(user)) {
      throw new BadRequestException(
        'This account is already verified or password-protected. Please login using OTP, Google, or Forgot Password.',
      );
    }

    const updatedUser = await this.usersService.setPassword(user._id.toString(), newPassword);
    if (!updatedUser) {
      throw new BadRequestException('Could not set password. Please try again.');
    }

    const payload: JwtPayload = {
      sub: user._id.toString(),
      email: user.email,
      role: user.role || 'user',
    };

    const accessToken = this.jwtService.sign(payload);

    this.logger.log(`Guest password created and logged in: ${user.email}`);

    return {
      success: true,
      message: 'Password created successfully! You are now logged in.',
      accessToken,
      user: this.formatUserPayload(updatedUser),
    };
  }

  private maskEmail(email: string): string {
    if (!email || !email.includes('@')) return email || '';
    const [user, domain] = email.split('@');
    if (user.length <= 2) return `${user[0]}*@${domain}`;
    return `${user.substring(0, 2)}***${user.substring(user.length - 1)}@${domain}`;
  }

  private maskPhone(phone: string): string {
    if (!phone) return '';
    const digits = phone.replace(/[^0-9]/g, '');
    if (digits.length >= 10) {
      const last4 = digits.substring(digits.length - 4);
      return `+91 ******${last4}`;
    }
    return phone;
  }

  async sendForgotPasswordOtp(identifier: string) {
    const cleanId = (identifier || '').trim();
    const user = await this.usersService.findByEmailOrPhone(cleanId);
    if (!user) {
      throw new NotFoundException('No account found with this email or phone number.');
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    user.resetOtp = otp;
    user.resetOtpExpires = new Date(Date.now() + 10 * 60 * 1000);
    user.resetToken = null;
    user.resetTokenExpires = null;
    await user.save();

    this.logger.log(`[PASSWORD RESET OTP] Generated for user ${this.maskEmail(user.email)}`);

    const emailSent = await this.sendOtpEmail(user.email, user.name, otp, 'forgot_password');
    const smsSent = user.phone ? await this.sendOtpSms(user.phone, otp) : false;

    if (!emailSent && !smsSent && process.env.OTP_DEV_ECHO !== 'true') {
      throw new BadRequestException(
        'Could not send verification code. Email/SMS delivery is not configured on the server.',
      );
    }

    const maskedEmail = !this.isSyntheticGuestEmail(user.email) ? this.maskEmail(user.email) : '';
    const maskedPhone = user.phone ? this.maskPhone(user.phone) : '';

    return {
      success: true,
      message: `A 6-digit verification code has been sent${maskedEmail ? ` to ${maskedEmail}` : ''}${maskedPhone ? ` and ${maskedPhone}` : ''}.`,
      maskedEmail,
      maskedPhone,
    };
  }

  async verifyForgotPasswordOtp(identifier: string, otp: string) {
    if (!otp || !otp.trim()) {
      throw new BadRequestException('Please enter the 6-digit OTP verification code.');
    }

    const cleanId = (identifier || '').trim();
    const user = await this.usersService.findByEmailOrPhone(cleanId);
    if (!user) {
      throw new NotFoundException('Account not found with this email or phone number.');
    }

    if (!user.resetOtp || !user.resetOtpExpires) {
      throw new BadRequestException(
        'No password reset was requested for this account, or the OTP has expired. Please request a new code.',
      );
    }

    if (new Date() > new Date(user.resetOtpExpires)) {
      throw new BadRequestException('OTP code has expired. Please request a new code.');
    }

    if (user.resetOtp.trim() !== otp.trim()) {
      throw new BadRequestException('Invalid OTP code. Please check the code and try again.');
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken = resetToken;
    user.resetTokenExpires = new Date(Date.now() + 15 * 60 * 1000);
    user.resetOtp = null;
    user.resetOtpExpires = null;
    await user.save();

    this.logger.log(`OTP verified successfully for user: ${user.email}`);

    return {
      success: true,
      message: 'OTP verified successfully! You can now set your new password.',
      resetToken,
    };
  }

  async resetPasswordWithToken(identifier: string, resetToken: string, newPassword: string) {
    if (!newPassword || newPassword.length < 6) {
      throw new BadRequestException('New password must be at least 6 characters long.');
    }
    if (!resetToken || !resetToken.trim()) {
      throw new BadRequestException('Reset token is missing. Please verify your OTP code again.');
    }

    const cleanId = (identifier || '').trim();
    const user = await this.usersService.findByEmailOrPhone(cleanId);
    if (!user) {
      throw new NotFoundException('Account not found with this email or phone number.');
    }

    if (!user.resetToken || !user.resetTokenExpires) {
      throw new BadRequestException(
        'Password reset session has expired. Please request a new OTP code.',
      );
    }

    if (new Date() > new Date(user.resetTokenExpires)) {
      throw new BadRequestException(
        'Password reset session has expired. Please request a new OTP code.',
      );
    }

    if (user.resetToken !== resetToken.trim()) {
      throw new BadRequestException(
        'Invalid reset session token. Please verify your OTP code again.',
      );
    }

    const updated = await this.usersService.setPassword(user._id.toString(), newPassword);
    if (!updated) {
      throw new BadRequestException('Failed to update password. Please try again.');
    }

    user.resetToken = null;
    user.resetTokenExpires = null;
    user.needsPasswordSet = false;
    user.isVerified = true;
    await user.save();

    const payload: JwtPayload = {
      sub: user._id.toString(),
      email: user.email,
      role: user.role || 'user',
    };
    const accessToken = this.jwtService.sign(payload);

    this.logger.log(`Password successfully reset for user: ${user.email}`);

    return {
      success: true,
      message: 'Password reset successfully! You are now logged in.',
      accessToken,
      user: this.formatUserPayload(user),
    };
  }
}
