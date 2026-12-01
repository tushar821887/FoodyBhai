import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateAddressDto {
  @IsNotEmpty({ message: 'Address label is required' })
  @IsString({ message: 'Address label must be a string' })
  @MinLength(2, { message: 'Address label must be at least 2 characters' })
  @MaxLength(30, { message: 'Address label must not exceed 30 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  label: string;

  @IsNotEmpty({ message: 'Complete address is required' })
  @IsString({ message: 'Complete address must be a string' })
  @MinLength(10, { message: 'Complete address must be at least 10 characters' })
  @MaxLength(300, { message: 'Complete address must not exceed 300 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  fullAddress: string;
}
