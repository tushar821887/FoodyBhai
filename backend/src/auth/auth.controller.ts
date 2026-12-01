import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { SendLoginOtpDto } from './dto/send-login-otp.dto';
import { VerifyLoginOtpDto } from './dto/verify-login-otp.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { FirebaseLoginDto } from './dto/firebase-login.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('config')
  @HttpCode(HttpStatus.OK)
  async getAuthConfig() {
    return this.authService.getAuthConfig();
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  @Post('otp/send')
  @HttpCode(HttpStatus.OK)
  async sendLoginOtp(@Body() sendLoginOtpDto: SendLoginOtpDto) {
    return this.authService.sendLoginOtp(sendLoginOtpDto);
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  async verifyLoginOtp(@Body() verifyLoginOtpDto: VerifyLoginOtpDto) {
    return this.authService.verifyLoginOtp(verifyLoginOtpDto);
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  async loginWithGoogle(@Body() googleLoginDto: GoogleLoginDto) {
    return this.authService.loginWithGoogle(googleLoginDto);
  }

  @Post('otp/check-phone')
  @HttpCode(HttpStatus.OK)
  async checkPhoneStatus(@Body() body: { phone: string }) {
    if (!body || !body.phone) {
      throw new BadRequestException('Phone number is required.');
    }
    return this.authService.checkPhoneStatus(body.phone);
  }

  @Post('firebase')
  @HttpCode(HttpStatus.OK)
  async loginWithFirebase(@Body() firebaseLoginDto: FirebaseLoginDto) {
    return this.authService.loginWithFirebase(firebaseLoginDto);
  }

  @Post('guest-set-password')
  @HttpCode(HttpStatus.OK)
  async guestSetPassword(@Body() body: { identifier: string; password: string }) {
    if (!body || !body.identifier || !body.password) {
      throw new BadRequestException('Identifier and password are required.');
    }
    return this.authService.guestSetPassword(body.identifier, body.password);
  }

  @Post('forgot-password/send-otp')
  @HttpCode(HttpStatus.OK)
  async sendForgotPasswordOtp(@Body() body: { identifier: string }) {
    if (!body || !body.identifier) {
      throw new BadRequestException('Please provide your registered Email or Phone Number.');
    }
    return this.authService.sendForgotPasswordOtp(body.identifier);
  }

  @Post('forgot-password/verify-otp')
  @HttpCode(HttpStatus.OK)
  async verifyForgotPasswordOtp(@Body() body: { identifier: string; otp: string }) {
    if (!body || !body.identifier || !body.otp) {
      throw new BadRequestException('Identifier and 6-digit OTP code are required.');
    }
    return this.authService.verifyForgotPasswordOtp(body.identifier, body.otp);
  }

  @Post('forgot-password/reset')
  @HttpCode(HttpStatus.OK)
  async resetPasswordWithToken(
    @Body() body: { identifier: string; resetToken: string; newPassword: string },
  ) {
    if (!body || !body.identifier || !body.resetToken || !body.newPassword) {
      throw new BadRequestException('Identifier, resetToken, and New Password are required.');
    }
    return this.authService.resetPasswordWithToken(
      body.identifier,
      body.resetToken,
      body.newPassword,
    );
  }
}
