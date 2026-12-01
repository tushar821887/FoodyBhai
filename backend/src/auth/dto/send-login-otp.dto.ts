import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Transform } from 'class-transformer';

export class SendLoginOtpDto {
  @IsNotEmpty({ message: 'Email or 10-digit mobile number is required' })
  @IsString({ message: 'Identifier must be a string' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  identifier: string;

  @IsOptional()
  @IsIn(['auto', 'email', 'sms'], { message: 'Channel must be auto, email, or sms' })
  channel?: 'auto' | 'email' | 'sms';
}
