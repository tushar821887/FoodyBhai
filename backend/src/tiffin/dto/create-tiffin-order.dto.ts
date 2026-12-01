import { IsEmail, IsNotEmpty, IsString, IsOptional, IsEnum, IsNumber, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class DeliveryAddressDto {
  @IsNotEmpty({ message: 'Street address is required' })
  @IsString()
  @MinLength(5, { message: 'Street address must be at least 5 characters' })
  @MaxLength(300, { message: 'Street address must not exceed 300 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  street: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : undefined))
  landmark?: string;

  @IsNotEmpty({ message: 'Area in Meerut is required' })
  @IsString()
  area: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  pincode?: string;
}

export class CreateTiffinOrderDto {
  @IsNotEmpty({ message: 'Full name is required' })
  @IsString()
  @MinLength(2, { message: 'Full name must be at least 2 characters' })
  @MaxLength(100, { message: 'Full name must not exceed 100 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  customerName: string;

  @IsNotEmpty({ message: 'Mobile number is required' })
  @IsString()
  @Matches(/^[0-9+\-\s()]{10,18}$/, { message: 'Please provide a valid 10-digit mobile number' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  customerPhone: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : undefined))
  @IsEmail({}, { message: 'Please provide a valid email address' })
  customerEmail?: string;

  @IsNotEmpty()
  @IsString()
  planId: string;

  @IsNotEmpty()
  @IsString()
  planName: string;

  @IsNotEmpty()
  @IsEnum(['trial', 'weekly', 'monthly'])
  subscriptionType: 'trial' | 'weekly' | 'monthly';

  @IsNotEmpty()
  @IsEnum(['lunch', 'dinner', 'both'])
  mealSlot: 'lunch' | 'dinner' | 'both';

  @IsNotEmpty()
  @IsString()
  startDate: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsNumber()
  totalMeals?: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  totalAmount: number;

  @ValidateNested()
  @Type(() => DeliveryAddressDto)
  deliveryAddress: DeliveryAddressDto;

  @IsOptional()
  @IsString()
  specialInstructions?: string;

  @IsOptional()
  @IsEnum(['cod', 'upi', 'online'])
  paymentMethod?: 'cod' | 'upi' | 'online';
}
