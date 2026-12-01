import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type OtpChallengeDocument = HydratedDocument<OtpChallenge>;

@Schema({ timestamps: true })
export class OtpChallenge {
  @Prop({ required: true, trim: true, index: true })
  identifier: string;

  @Prop({ required: true, enum: ['email', 'phone'] })
  identifierType: string;

  @Prop({ required: true, default: 'login', enum: ['login', 'forgot_password'] })
  purpose: string;

  @Prop({ required: true })
  otpHash: string;

  @Prop({ default: 0 })
  attempts: number;

  @Prop({ default: 1 })
  sendCount: number;

  @Prop({ required: true })
  windowStartAt: Date;

  @Prop({ required: true })
  lastSentAt: Date;

  @Prop({ required: true, index: { expires: 0 } })
  expiresAt: Date;
}

export const OtpChallengeSchema = SchemaFactory.createForClass(OtpChallenge);
OtpChallengeSchema.index({ identifier: 1, purpose: 1 }, { unique: true });
