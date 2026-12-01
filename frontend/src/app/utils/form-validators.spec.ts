import {
  cleanPhoneDigits,
  getPasswordStrengthChecks,
  validateAddressLabel,
  validateAddressText,
  validateConfirmPassword,
  validateDateOfBirth,
  validateEmail,
  validateEmailOrPhone,
  validateFutureOrTodayDate,
  validateMessage,
  validateName,
  validateOtp,
  validatePassword,
  validatePhone,
} from './form-validators';

describe('form-validators', () => {
  it('cleans Indian phone numbers consistently', () => {
    expect(cleanPhoneDigits('+91 98765-43210')).toBe('9876543210');
    expect(cleanPhoneDigits('08218870579')).toBe('8218870579');
  });

  it('validates names properly', () => {
    expect(validateName('')).toContain('required');
    expect(validateName('A')).toContain('at least 2');
    expect(validateName('12345')).toContain('letters');
    expect(validateName('Rahul Sharma')).toBe('');
  });

  it('validates emails properly', () => {
    expect(validateEmail('')).toContain('required');
    expect(validateEmail('', { required: false })).toBe('');
    expect(validateEmail('bad-email')).toContain('valid');
    expect(validateEmail('rahul@example.com')).toBe('');
  });

  it('validates phone numbers properly', () => {
    expect(validatePhone('')).toContain('required');
    expect(validatePhone('', { required: false })).toBe('');
    expect(validatePhone('12345')).toContain('10-digit');
    expect(validatePhone('1234567890')).toContain('6-9');
    expect(validatePhone('+91 82188 70579', { allowE164: true })).toBe('');
  });

  it('validates email or phone identifiers', () => {
    expect(validateEmailOrPhone('')).toContain('enter your');
    expect(validateEmailOrPhone('ds')).toContain('email address or 10-digit mobile number');
    expect(validateEmailOrPhone('bad@')).toContain('valid');
    expect(validateEmailOrPhone('user@gmail.com')).toBe('');
    expect(validateEmailOrPhone('9876543210')).toBe('');
  });

  it('validates password complexity and confirmation', () => {
    expect(validatePassword('short', { minLength: 8 })).toContain('at least 8');
    expect(validatePassword('lowercase1', { minLength: 8 })).toContain('uppercase');
    expect(validatePassword('StrongPass1', { minLength: 8 })).toBe('');
    expect(getPasswordStrengthChecks('StrongPass1')).toEqual({
      minLength: true,
      hasUpper: true,
      hasLower: true,
      hasNumber: true,
    });
    expect(validateConfirmPassword('StrongPass1', 'Mismatch1')).toContain('do not match');
    expect(validateConfirmPassword('StrongPass1', 'StrongPass1')).toBe('');
  });

  it('validates OTP, addresses, messages, and dates', () => {
    expect(validateOtp('12345')).toContain('6-digit');
    expect(validateOtp('123456')).toBe('');
    expect(validateAddressLabel('A')).toContain('at least 2');
    expect(validateAddressLabel('Home')).toBe('');
    expect(validateAddressText('short')).toContain('at least 10');
    expect(validateAddressText('226 Bhatwara, Budhana Gate, Meerut')).toBe('');
    expect(validateMessage('hi')).toContain('at least 10');
    expect(validateMessage('Need catering details for 20 guests.')).toBe('');

    const futureDate = new Date(Date.now() + 86400_000 * 10).toISOString().split('T')[0];
    const pastDate = new Date(Date.now() - 86400_000 * 10).toISOString().split('T')[0];
    expect(validateDateOfBirth(futureDate)).toContain('future');
    expect(validateDateOfBirth('1998-05-10')).toBe('');
    expect(validateFutureOrTodayDate(pastDate)).toContain('past');
    expect(validateFutureOrTodayDate(futureDate)).toBe('');
  });
});
