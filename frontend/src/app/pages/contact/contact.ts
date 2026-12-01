import { environment } from '../../../environments/environment';
import { Component, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import {
  cleanPhoneDigits,
  validateEmail,
  validateMessage,
  validateName,
  validatePhone,
} from '../../utils/form-validators';

@Component({
  selector: 'app-contact',
  imports: [FormsModule, CommonModule, HttpClientModule],
  templateUrl: './contact.html',
  styleUrl: './contact.css',
})
export class Contact {
  contactData = {
    name: '',
    email: '',
    phone: '',
    message: '',
  };

  fieldErrors: Record<string, string> = {};
  isSubmitting = false;
  submitSuccess = false;
  submitError = false;
  submitErrorMessage = '';

  constructor(private http: HttpClient, private cdr: ChangeDetectorRef) {}

  validateField(field: 'name' | 'email' | 'phone' | 'message'): string {
    let err = '';
    if (field === 'name') {
      err = validateName(this.contactData.name, { required: true, min: 2, max: 100, label: 'Your name' });
    } else if (field === 'email') {
      err = validateEmail(this.contactData.email, { required: false, label: 'Email address' });
    } else if (field === 'phone') {
      err = validatePhone(this.contactData.phone, { required: false, allowE164: true, label: 'Phone number' });
    } else if (field === 'message') {
      err = validateMessage(this.contactData.message, { min: 10, max: 2000 });
    }

    if (err) {
      this.fieldErrors[field] = err;
    } else {
      delete this.fieldErrors[field];
    }
    return err;
  }

  clearFieldError(field: string) {
    if (this.fieldErrors[field]) {
      delete this.fieldErrors[field];
    }
    if (this.submitError) {
      this.submitError = false;
      this.submitErrorMessage = '';
    }
  }

  private validateAll(): boolean {
    this.validateField('name');
    this.validateField('email');
    this.validateField('phone');
    this.validateField('message');
    return Object.keys(this.fieldErrors).length === 0;
  }

  sendMessage() {
    this.submitSuccess = false;
    this.submitError = false;
    this.submitErrorMessage = '';

    if (!this.validateAll()) {
      this.cdr.detectChanges();
      return;
    }

    this.isSubmitting = true;
    const cleanPhone = this.contactData.phone.trim()
      ? cleanPhoneDigits(this.contactData.phone) || this.contactData.phone.trim()
      : undefined;

    this.http
      .post(`${environment.apiUrl}/contact`, {
        name: this.contactData.name.trim(),
        email: this.contactData.email.trim() || undefined,
        phone: cleanPhone,
        message: this.contactData.message.trim(),
      })
      .subscribe({
        next: () => {
          this.isSubmitting = false;
          this.submitSuccess = true;
          this.contactData = { name: '', email: '', phone: '', message: '' };
          this.fieldErrors = {};
          this.cdr.detectChanges();

          setTimeout(() => {
            this.submitSuccess = false;
            this.cdr.detectChanges();
          }, 5000);
        },
        error: (error) => {
          this.isSubmitting = false;
          this.submitError = true;
          const msg = error?.error?.message;
          this.submitErrorMessage = Array.isArray(msg)
            ? msg.join(' | ')
            : msg || 'Oops! Something went wrong. Please check your details and try again.';
          this.cdr.detectChanges();
        },
      });
  }
}
