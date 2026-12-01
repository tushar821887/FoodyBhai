import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class VerifyLoginOtpDto {
  @IsNotEmpty({ message: 'Email or mobile number is required' })
  @IsString({ message: 'Identifier must be a string' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  identifier: string;

  @IsNotEmpty({ message: '6-digit OTP is required' })
  @IsString({ message: 'OTP must be a string' })
  @Matches(/^\d{6}$/, { message: 'OTP must be a valid 6-digit code' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  otp: string;

  @IsOptional()
  @IsString({ message: 'Name must be a string' })
  @MaxLength(100, { message: 'Name must not exceed 100 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.toLowerCase().trim() : undefined,
  )
  email?: string;

  @IsOptional()
  @IsString({ message: 'Phone must be a string' })
  @MinLength(10, { message: 'Phone must be at least 10 digits' })
  @MaxLength(15, { message: 'Phone must not exceed 15 digits' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined,
  )
  phone?: string;
}
