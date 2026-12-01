import { IsOptional, IsString } from 'class-validator';

export class GoogleLoginDto {
  @IsOptional()
  @IsString({ message: 'Google credential must be a string' })
  credential?: string;

  @IsOptional()
  @IsString({ message: 'Google accessToken must be a string' })
  accessToken?: string;
}
