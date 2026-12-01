import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService, Address } from '../../services/auth.service';
import { Subscription } from 'rxjs';
import { validateAddressLabel, validateAddressText } from '../../utils/form-validators';

@Component({
  selector: 'app-addresses',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './addresses.html',
  styleUrl: './addresses.css',
})
export class AddressesComponent implements OnInit, OnDestroy {
  errorMessage = '';
  successMessage = '';
  savedAddresses: Address[] = [];

  showNewAddressForm = false;
  labelPreset: 'Home' | 'Work' | 'Other' = 'Home';
  newAddressLabel = 'Home';
  newAddressText = '';
  fieldErrors: Record<string, string> = {};
  isAddingAddress = false;

  private authSub!: Subscription;

  constructor(public authService: AuthService, private cdr: ChangeDetectorRef) {}

  ngOnInit() {
    if (this.authService.isLoggedIn()) {
      this.authService.fetchProfile().subscribe();
    }
    this.authSub = this.authService.currentUser$.subscribe((user) => {
      if (user) {
        this.savedAddresses = user.addresses || [];
      } else {
        this.savedAddresses = [];
      }
      this.cdr.detectChanges();
    });
  }

  ngOnDestroy() {
    if (this.authSub) this.authSub.unsubscribe();
  }

  toggleNewAddressForm() {
    this.showNewAddressForm = !this.showNewAddressForm;
    this.errorMessage = '';
    this.fieldErrors = {};
    if (this.showNewAddressForm) {
      this.labelPreset = 'Home';
      this.newAddressLabel = 'Home';
      this.newAddressText = '';
    }
  }

  selectLabelPreset(preset: 'Home' | 'Work' | 'Other') {
    this.labelPreset = preset;
    this.newAddressLabel = preset === 'Other' ? '' : preset;
    delete this.fieldErrors['label'];
  }

  validateField(field: 'label' | 'fullAddress'): string {
    let err = '';
    if (field === 'label') {
      err = validateAddressLabel(this.newAddressLabel);
    } else {
      err = validateAddressText(this.newAddressText, {
        min: 10,
        max: 300,
        label: 'Complete address',
      });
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
    this.errorMessage = '';
  }

  saveNewAddress() {
    this.errorMessage = '';
    this.successMessage = '';
    this.validateField('label');
    this.validateField('fullAddress');

    if (Object.keys(this.fieldErrors).length > 0) {
      this.cdr.detectChanges();
      return;
    }

    this.isAddingAddress = true;
    this.authService
      .addAddress({
        label: this.newAddressLabel.trim(),
        fullAddress: this.newAddressText.trim(),
      })
      .subscribe({
        next: () => {
          this.isAddingAddress = false;
          this.showNewAddressForm = false;
          this.newAddressText = '';
          this.labelPreset = 'Home';
          this.newAddressLabel = 'Home';
          this.fieldErrors = {};
          this.successMessage = 'Address saved successfully!';
          this.cdr.detectChanges();
          setTimeout(() => {
            this.successMessage = '';
            this.cdr.detectChanges();
          }, 4000);
        },
        error: (err) => {
          this.isAddingAddress = false;
          const msg = err?.error?.message;
          this.errorMessage = Array.isArray(msg)
            ? msg.join(' | ')
            : msg || 'Failed to save address. Please try again.';
          this.cdr.detectChanges();
        },
      });
  }

  deleteAddress(id: string | undefined) {
    if (!id || !confirm('Are you sure you want to delete this address?')) return;
    this.authService.deleteAddress(id).subscribe();
  }
}
