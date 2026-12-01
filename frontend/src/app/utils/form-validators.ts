export interface PasswordRuleChecks {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
}

export function cleanPhoneDigits(raw: string): string {
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function validateName(
  value: string,
  options: { required?: boolean; min?: number; max?: number; label?: string } = {},
): string {
  const { required = true, min = 2, max = 100, label = 'Full name' } = options;
  const trimmed = (value || '').trim();

  if (!trimmed) {
    return required ? `${label} is required.` : '';
  }
  if (trimmed.length < min) {
    return `${label} must be at least ${min} characters.`;
  }
  if (trimmed.length > max) {
    return `${label} must not exceed ${max} characters.`;
  }
  if (!/[a-zA-Z\u0900-\u097F]/.test(trimmed)) {
    return `${label} must contain letters.`;
  }
  if (/[^a-zA-Z\u0900-\u097F\s.'-]/.test(trimmed)) {
    return `${label} contains invalid characters.`;
  }
  return '';
}

export function validateEmail(
  value: string,
  options: { required?: boolean; label?: string } = {},
): string {
  const { required = true, label = 'Email address' } = options;
  const trimmed = (value || '').trim();

  if (!trimmed) {
    return required ? `${label} is required.` : '';
  }
  if (trimmed.length > 254) {
    return `${label} is too long.`;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return `Please enter a valid ${label.toLowerCase()} (e.g. name@example.com).`;
  }
  return '';
}

export function validatePhone(
  value: string,
  options: { required?: boolean; allowE164?: boolean; strictIndian?: boolean; label?: string } = {},
): string {
  const {
    required = true,
    allowE164 = false,
    strictIndian = true,
    label = 'Mobile number',
  } = options;
  const trimmed = (value || '').trim();

  if (!trimmed) {
    return required ? `${label} is required.` : '';
  }

  if (allowE164 && trimmed.startsWith('+')) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      return `Please enter a valid ${label.toLowerCase()} with country code (e.g. +919876543210).`;
    }
    return '';
  }

  const digits = cleanPhoneDigits(trimmed);
  if (!/^\d{10}$/.test(digits)) {
    return `Please enter a valid 10-digit ${label.toLowerCase()}.`;
  }
  if (strictIndian && !/^[6-9]\d{9}$/.test(digits)) {
    return `Please enter a valid 10-digit Indian ${label.toLowerCase()} starting with 6-9.`;
  }
  return '';
}

export function validateEmailOrPhone(value: string, label = 'Email or mobile number'): string {
  const trimmed = (value || '').trim();
  if (!trimmed) {
    return `Please enter your ${label.toLowerCase()}.`;
  }
  if (trimmed.includes('@')) {
    return validateEmail(trimmed, { required: true, label: 'Email address' });
  }
  if (!/^[0-9+\-\s()]+$/.test(trimmed)) {
    return 'Please enter a valid email address or 10-digit mobile number.';
  }
  return validatePhone(trimmed, {
    required: true,
    allowE164: true,
    strictIndian: false,
    label: 'Mobile number',
  });
}

export function getPasswordStrengthChecks(password: string): PasswordRuleChecks {
  const val = password || '';
  return {
    minLength: val.length >= 8,
    hasUpper: /[A-Z]/.test(val),
    hasLower: /[a-z]/.test(val),
    hasNumber: /\d/.test(val),
  };
}

export function validatePassword(
  value: string,
  options: {
    required?: boolean;
    minLength?: number;
    maxLength?: number;
    requireComplexity?: boolean;
    label?: string;
  } = {},
): string {
  const {
    required = true,
    minLength = 8,
    maxLength = 128,
    requireComplexity = true,
    label = 'Password',
  } = options;
  const val = value || '';

  if (!val) {
    return required ? `${label} is required.` : '';
  }
  if (val.length < minLength) {
    return `${label} must be at least ${minLength} characters.`;
  }
  if (val.length > maxLength) {
    return `${label} must not exceed ${maxLength} characters.`;
  }
  if (requireComplexity && !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(val)) {
    return `${label} must contain at least 1 uppercase letter, 1 lowercase letter, and 1 number.`;
  }
  return '';
}

export function validateConfirmPassword(password: string, confirmPassword: string): string {
  if (!confirmPassword) {
    return 'Please confirm your password.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return '';
}

export function validateOtp(value: string): string {
  const clean = (value || '').trim();
  if (!clean) {
    return 'Please enter the 6-digit OTP code.';
  }
  if (!/^\d{6}$/.test(clean)) {
    return 'OTP must be a valid 6-digit number.';
  }
  return '';
}

export function validateAddressLabel(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) {
    return 'Address label is required (e.g. Home, Work).';
  }
  if (trimmed.length < 2) {
    return 'Address label must be at least 2 characters.';
  }
  if (trimmed.length > 30) {
    return 'Address label must not exceed 30 characters.';
  }
  return '';
}

export function validateAddressText(
  value: string,
  options: { min?: number; max?: number; label?: string } = {},
): string {
  const { min = 10, max = 300, label = 'Complete address' } = options;
  const trimmed = (value || '').trim();

  if (!trimmed) {
    return `${label} is required.`;
  }
  if (trimmed.length < min) {
    return `${label} must be at least ${min} characters (include house/flat no., street & landmark).`;
  }
  if (trimmed.length > max) {
    return `${label} must not exceed ${max} characters.`;
  }
  if (!/[a-zA-Z0-9\u0900-\u097F]/.test(trimmed)) {
    return `Please enter a valid ${label.toLowerCase()}.`;
  }
  return '';
}

export function validateMessage(
  value: string,
  options: { min?: number; max?: number } = {},
): string {
  const { min = 10, max = 2000 } = options;
  const trimmed = (value || '').trim();

  if (!trimmed) {
    return 'Message is required.';
  }
  if (trimmed.length < min) {
    return `Please write at least ${min} characters so we can assist you properly.`;
  }
  if (trimmed.length > max) {
    return `Message must not exceed ${max} characters.`;
  }
  return '';
}

export function validateDateOfBirth(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return 'Please select a valid date of birth.';
  }
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  if (date > today) {
    return 'Date of birth cannot be in the future.';
  }
  const minYear = today.getFullYear() - 120;
  if (date.getFullYear() < minYear) {
    return 'Please enter a realistic date of birth.';
  }
  return '';
}

export function validateFutureOrTodayDate(value: string, label = 'Start date'): string {
  const trimmed = (value || '').trim();
  if (!trimmed) {
    return `${label} is required.`;
  }
  const selected = new Date(`${trimmed}T00:00:00`);
  if (Number.isNaN(selected.getTime())) {
    return `Please select a valid ${label.toLowerCase()}.`;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (selected < today) {
    return `${label} cannot be in the past.`;
  }
  return '';
}
