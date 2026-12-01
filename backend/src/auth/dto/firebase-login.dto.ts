import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class FirebaseLoginDto {
  @IsNotEmpty({ message: 'Firebase ID token is required' })
  @IsString({ message: 'Firebase ID token must be a string' })
  idToken: string;

  @IsOptional()
  @IsString({ message: 'Name must be a string' })
  @MaxLength(100, { message: 'Name must not exceed 100 characters' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined,
  )
  name?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.toLowerCase().trim() : undefined,
  )
  email?: string;

  @IsOptional()
  @IsString({ message: 'Phone must be a string' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined,
  )
  phone?: string;
}
