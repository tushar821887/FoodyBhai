import { Component, OnInit, OnDestroy, Inject, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { CartService, CartItem } from '../../services/cart.service';
import { OrderService } from '../../services/order.service';
import { AuthService, Address } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';
import { Subscription } from 'rxjs';
import {
  cleanPhoneDigits,
  validateAddressLabel,
  validateAddressText,
  validateEmail,
  validateName,
  validatePhone,
} from '../../utils/form-validators';

export interface UpiLauncherPlugin {
  openUpi(options: { url: string; packageName?: string }): Promise<void>;
}
const UpiLauncher = registerPlugin<UpiLauncherPlugin>('UpiLauncher');

export interface UpiAppInfo {
  id: string;
  name: string;
  packageName: string;
  badge?: string;
  color: string;
  bgColor: string;
  description: string;
}

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './cart.html',
  styleUrls: ['./cart.css']
})
export class CartComponent implements OnInit, OnDestroy {
  customerName = '';
  customerPhone = '';
  customerEmail = '';
  orderType: 'delivery' | 'pickup' = 'delivery';

  setOrderType(type: 'delivery' | 'pickup') {
    this.orderType = type;
    this.cartService.setOrderType(type);
    this.cdr.detectChanges();
  }

  // Address properties
  deliveryAddress = '';
  savedAddresses: Address[] = [];
  selectedAddressId: string | null = null;
  showNewAddressForm = false;
  addressLabelPreset: 'Home' | 'Work' | 'Other' = 'Home';
  newAddressLabel = 'Home';
  newAddressText = '';
  isAddingAddress = false;
  fieldErrors: Record<string, string> = {};
  addressErrors: Record<string, string> = {};

  couponInput = '';
  couponError = '';
  couponSuccess = '';
  isApplyingCoupon = false;
  availableCoupons: any[] = [];
  isLoadingAvailableCoupons = false;
  showOffersModal = false;
  cartOffersConfig: any = {
    enabled: true,
    title: 'Available Offers',
    subtitle: 'Tap to view coupons & deals',
    buttonText: 'View Offers',
    displayMode: 'popup',
    maxOffersToShow: 5
  };

  private authSub: Subscription;
  currentTotal = 0;

  // --- Payment Modal ---
  showPaymentModal = false;
  paymentMethod: 'online' | 'cod' = 'online';
  codConfirmed = false;
  qrImageUrl = '';
  upiId = '';
  selectedQrMode: 'dynamic' | 'uploaded' = 'dynamic';
  onlineViewMode: 'quick_pay' | 'qr_code' = 'quick_pay';
  qrLoadFailed = false;

  get isMobile(): boolean {
    if (typeof window === 'undefined') return false;
    if (Capacitor.isNativePlatform()) return true;
    return /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
  }

  get hasCustomUploadedQr(): boolean {
    return !!(this.qrImageUrl && !this.qrImageUrl.includes('wikimedia.org'));
  }
  
  get effectiveUpiId(): string {
    return (this.upiId || '8218870579@ptyes').trim();
  }

  get upiPaymentString(): string {
    const upi = this.effectiveUpiId;
    const amount = Number(this.currentTotal).toFixed(2);
    const tr = 'FB' + Date.now();
    return `upi://pay?pa=${upi}&pn=FoodyBhai&am=${amount}&cu=INR&tn=FoodyBhaiOrder&tr=${tr}`;
  }

  get dynamicQrUrl(): string {
    return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(this.upiPaymentString)}`;
  }

  get currentQrDisplayUrl(): string {
    if (this.selectedQrMode === 'uploaded' && this.qrImageUrl) {
      return this.qrImageUrl;
    }
    if (this.qrLoadFailed) {
      return `https://quickchart.io/qr?text=${encodeURIComponent(this.upiPaymentString)}&size=300`;
    }
    return this.dynamicQrUrl;
  }

  onQrError() {
    if (!this.qrLoadFailed) {
      this.qrLoadFailed = true;
      this.cdr.detectChanges();
    }
  }

  // --- UPI Apps Selector ---
  showUpiAppsModal = false;
  selectedUpiApp: UpiAppInfo | null = null;

  readonly upiApps: UpiAppInfo[] = [
    {
      id: 'gpay',
      name: 'Google Pay',
      packageName: 'com.google.android.apps.nbu.paisa.user',
      badge: 'Popular',
      color: '#1a73e8',
      bgColor: '#e8f0fe',
      description: 'Fast UPI payments with Google Pay'
    },
    {
      id: 'phonepe',
      name: 'PhonePe',
      packageName: 'com.phonepe.app',
      badge: 'Popular',
      color: '#5f259f',
      bgColor: '#f3e8ff',
      description: 'UPI, Wallet & instant bank transfers'
    },
    {
      id: 'paytm',
      name: 'Paytm UPI',
      packageName: 'net.one97.paytm',
      badge: 'Fast',
      color: '#002970',
      bgColor: '#e0f2fe',
      description: 'Instant payment via Paytm app'
    },
    {
      id: 'bhim',
      name: 'BHIM UPI',
      packageName: 'in.org.npci.upiapp',
      badge: 'NPCI',
      color: '#00843d',
      bgColor: '#dcfce7',
      description: 'Govt. of India official UPI app'
    },
    {
      id: 'cred',
      name: 'CRED UPI',
      packageName: 'com.dreamplug.androidapp',
      badge: 'Rewards',
      color: '#111827',
      bgColor: '#f3f4f6',
      description: 'Pay using CRED UPI & earn rewards'
    },
    {
      id: 'amazonpay',
      name: 'Amazon Pay',
      packageName: 'in.amazon.mShop.android.shopping',
      color: '#ea580c',
      bgColor: '#ffedd5',
      description: 'Amazon Pay UPI balance & bank'
    },
    {
      id: 'any',
      name: 'Other UPI Apps',
      packageName: '',
      badge: 'All Apps',
      color: '#e11d48',
      bgColor: '#ffe4e6',
      description: 'Open Android system chooser for all installed UPI apps'
    }
  ];

  get topUpiApps(): UpiAppInfo[] {
    return this.upiApps.filter(app => ['gpay', 'phonepe', 'paytm', 'bhim'].includes(app.id));
  }

  openUpiAppsModal() {
    this.showUpiAppsModal = true;
    this.cdr.detectChanges();
  }

  closeUpiAppsModal() {
    this.showUpiAppsModal = false;
    this.cdr.detectChanges();
  }

  getUpiQueryString(): string {
    const upi = this.effectiveUpiId;
    const amount = Number(this.currentTotal).toFixed(2);
    const tr = 'FB' + Date.now();
    // Do NOT percent-encode '@' in UPI ID as it breaks PhonePe and Paytm VPA parser!
    return `pa=${upi}&pn=FoodyBhai&am=${amount}&cu=INR&tn=FoodyBhaiOrder&tr=${tr}`;
  }

  getAppUpiLink(appId: string): string {
    const query = this.getUpiQueryString();
    const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

    switch (appId) {
      case 'gpay':
        return isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`
          : `tez://upi/pay?${query}`;
      case 'phonepe':
        return isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=com.phonepe.app;end`
          : `phonepe://pay?${query}`;
      case 'paytm':
        return isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=net.one97.paytm;end`
          : `paytmmp://pay?${query}`;
      case 'bhim':
        return isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=in.org.npci.upiapp;end`
          : `upi://pay?${query}`;
      case 'cred':
        return isAndroid
          ? `intent://pay?${query}#Intent;scheme=upi;package=com.dreamplug.androidapp;end`
          : `credpay://pay?${query}`;
      case 'amazonpay':
        return `intent://pay?${query}#Intent;scheme=upi;package=in.amazon.mShop.android.shopping;end`;
      case 'any':
      default:
        return `upi://pay?${query}`;
    }
  }

  async launchUpi(url: string, packageName?: string) {
    if (Capacitor.isNativePlatform()) {
      try {
        await UpiLauncher.openUpi({ url, packageName });
        return;
      } catch (err) {
        console.warn('Native UpiLauncher error, falling back to web navigation:', err);
      }
    }

    if (typeof window !== 'undefined') {
      try {
        const isAndroid = /android/i.test(navigator.userAgent);
        if (isAndroid && url.startsWith('intent://')) {
          // On Android mobile browser (Chrome/Samsung), intent:// URLs directly launch the targeted app!
          window.location.href = url;
          return;
        }

        const cleanUpi = url.startsWith('intent://') 
          ? url.replace(/^intent:\/\//, 'upi://').replace(/#Intent;.*$/, '') 
          : url;

        window.location.href = cleanUpi;
      } catch (e) {
        window.location.href = url;
      }
    }
  }

  onAppSelected(app: UpiAppInfo, event?: Event) {
    this.selectedUpiApp = app;
    this.showUpiAppsModal = false;
    this.showToast(`Opening ${app.name}... Please complete payment and tap "I've Paid".`, 'info');
    this.cdr.detectChanges();

    if (Capacitor.isNativePlatform() && event) {
      event.preventDefault();
      event.stopPropagation();
    }

    const link = this.getAppUpiLink(app.id);
    this.launchUpi(link, app.packageName);
  }

  onQrCodeClick() {
    this.showToast(`Opening UPI apps to pay ₹${this.currentTotal}...`, 'info');
    this.launchUpi(this.upiPaymentString);
  }

  downloadQrCode() {
    const url = this.currentQrDisplayUrl;
    if (!url) {
      this.showToast('QR code is not available.', 'error');
      return;
    }

    const filename = `foodybhai-qr-₹${this.currentTotal}.png`;
    fetch(url)
      .then(res => res.blob())
      .then(blob => {
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
        this.showToast('✅ QR code saved! In your UPI app, tap "Scan QR" → "Upload from Gallery".', 'success');
      })
      .catch(() => {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        this.showToast('✅ QR opened! In your UPI app, use Scan from Gallery.', 'success');
      });
  }

  copyUpiId() {
    const upi = this.effectiveUpiId;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(upi).then(() => {
        this.showToast('UPI ID copied: ' + upi, 'success');
      }).catch(() => {
        this.showToast('UPI ID: ' + upi, 'info');
      });
    } else {
      this.showToast('UPI ID: ' + upi, 'info');
    }
  }

  restaurantOpen = true;
  restaurantClosedReason = '';
  isPlacingOrder = false;

  // --- Toast Notification ---
  toastMessage = '';
  toastType: 'success' | 'error' | 'info' = 'success';
  toastVisible = false;
  private toastTimer: any;

  constructor(
    public cartService: CartService,
    private orderService: OrderService,
    public authService: AuthService, private cdr: ChangeDetectorRef,
    public uiService: UiService,
    private router: Router,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    if (this.authService.isLoggedIn()) {
      this.authService.fetchProfile().subscribe();
    }

    this.authSub = this.authService.currentUser$.subscribe(user => {
      if (user) {
        this.customerName = user.name;
        this.customerPhone = user.phone || '';
        this.customerEmail = user.email || '';
        this.savedAddresses = user.addresses || [];
        if (this.savedAddresses.length > 0 && !this.selectedAddressId) {
          this.selectedAddressId = this.savedAddresses[0].id || null;
        } else if (this.savedAddresses.length === 0) {
          this.selectedAddressId = null;
        }
      } else {
        this.customerName = '';
        this.customerPhone = '';
        this.customerEmail = '';
        this.savedAddresses = [];
        this.selectedAddressId = null;
      }
    });

    this.cartService.finalPrice$.subscribe(total => this.currentTotal = total);
    this.cartService.cartOffersConfig$.subscribe(cfg => {
      if (cfg) {
        this.cartOffersConfig = cfg;
        this.cdr.detectChanges();
      }
    });

    // Load QR & UPI from localStorage (set by admin)
    if (isPlatformBrowser(this.platformId)) {
      this.orderService.getSetting('foodybhai_qr').subscribe(res => { if (res && res.value !== undefined) { this.qrImageUrl = res.value; this.cdr.detectChanges(); } });
      this.orderService.getSetting('restaurant_open').subscribe(res => { if (res && res.value !== undefined) { this.restaurantOpen = res.value === 'true' || res.value === true; this.cdr.detectChanges(); } });
      this.orderService.getSetting('restaurant_closed_reason').subscribe(res => { if (res && res.value !== undefined) { this.restaurantClosedReason = res.value; this.cdr.detectChanges(); } });
      this.orderService.getSetting('foodybhai_upi').subscribe(res => { if (res && res.value !== undefined) { this.upiId = res.value; this.cdr.detectChanges(); } });
      
      
    }
  }

  ngOnInit() {
    this.cartService.setOrderType(this.orderType);
    this.loadAvailableCoupons();
    const currentCoupon = this.cartService.getCouponCode();
    if (currentCoupon) {
      this.couponInput = currentCoupon;
    }
  }

  loadAvailableCoupons() {
    this.isLoadingAvailableCoupons = true;
    this.cartService.getActivePublicCoupons().subscribe({
      next: (coupons) => {
        this.availableCoupons = coupons || [];
        this.isLoadingAvailableCoupons = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.availableCoupons = [];
        this.isLoadingAvailableCoupons = false;
        this.cdr.detectChanges();
      }
    });
  }

  ngOnDestroy() {
    if (this.authSub) this.authSub.unsubscribe();
    clearTimeout(this.toastTimer);
  }

  // --- Toast ---
  showToast(message: string, type: 'success' | 'error' | 'info' = 'success') {
    this.toastMessage = message;
    this.toastType = type;
    this.toastVisible = true;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { this.toastVisible = false; }, 4000);
  }

  // --- Coupon ---
  applyCoupon(codeToApply?: string) {
    this.couponError = '';
    this.couponSuccess = '';

    const code = (codeToApply || this.couponInput || '').trim().toUpperCase();
    if (!code) {
      this.couponError = 'Please enter a coupon code.';
      return;
    }

    const currentTotal = this.cartService.getCurrentTotal();
    if (currentTotal <= 0) {
      this.couponError = 'Your cart is empty. Add items first.';
      return;
    }

    this.isApplyingCoupon = true;
    const currentUser = this.authService.getCurrentUser();
    const userId = currentUser?.id;

    this.cartService.validateAndApplyCoupon(code, currentTotal, userId).subscribe({
      next: (res: any) => {
        this.isApplyingCoupon = false;
        if (res && res.valid) {
          this.couponInput = code;
          this.couponSuccess = res.message || `Coupon "${code}" applied successfully!`;
          this.couponError = '';
          this.showToast(this.couponSuccess, 'success');
        } else {
          this.couponError = res?.message || `Coupon "${code}" is invalid.`;
          this.couponSuccess = '';
        }
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.isApplyingCoupon = false;
        this.couponError = err?.error?.message || 'Unable to apply coupon. Please check and try again.';
        this.couponSuccess = '';
        this.cdr.detectChanges();
      }
    });
  }

  selectQuickCoupon(code: string) {
    this.couponInput = code;
    this.applyCoupon(code);
  }

  openOffersModal() {
    this.showOffersModal = true;
    this.cdr.detectChanges();
  }

  closeOffersModal() {
    this.showOffersModal = false;
    this.cdr.detectChanges();
  }

  applyCouponFromModal(code: string) {
    this.showOffersModal = false;
    this.applyCoupon(code);
  }

  copyCouponCode(code: string, event?: MouseEvent) {
    if (event) event.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      this.showToast(`Coupon code "${code}" copied to clipboard!`, 'info');
    }
  }

  removeCoupon() {
    this.cartService.removeCoupon();
    this.couponInput = '';
    this.couponSuccess = '';
    this.couponError = '';
    this.showToast('Coupon removed', 'info');
    this.cdr.detectChanges();
  }

  // --- Remove Item Confirmation Modal ---
  showRemoveConfirmModal = false;
  itemToRemove: CartItem | null = null;

  confirmRemoveItem(item: CartItem) {
    this.itemToRemove = item;
    this.showRemoveConfirmModal = true;
    this.cdr.detectChanges();
  }

  cancelRemoveItem() {
    this.itemToRemove = null;
    this.showRemoveConfirmModal = false;
    this.cdr.detectChanges();
  }

  executeRemoveItem() {
    if (this.itemToRemove && this.itemToRemove.recipe) {
      const title = this.itemToRemove.recipe.title;
      this.cartService.removeFromCart(this.itemToRemove.recipe.id);
      this.showToast(`"${title}" removed from cart`, 'info');
    }
    this.cancelRemoveItem();
  }

  // --- Cart Quantity ---
  increaseQuantity(item: CartItem) {
    this.cartService.updateQuantity(item.recipe.id, item.quantity + 1);
  }

  decreaseQuantity(item: CartItem) {
    this.cartService.updateQuantity(item.recipe.id, item.quantity - 1);
  }

  handleDecreaseQuantity(item: CartItem) {
    if (item.quantity <= 1) {
      this.confirmRemoveItem(item);
    } else {
      this.decreaseQuantity(item);
    }
  }

  removeItem(item: CartItem) {
    this.confirmRemoveItem(item);
  }

  // --- Stepper & Form Validation ---
  currentStep = 1;

  clearCheckoutError(field: string) {
    if (this.fieldErrors[field]) {
      delete this.fieldErrors[field];
    }
  }

  validateCheckoutField(field: 'customerName' | 'customerPhone' | 'customerEmail' | 'deliveryAddress'): string {
    let err = '';
    if (field === 'customerName') {
      err = validateName(this.customerName, { required: true });
    } else if (field === 'customerPhone') {
      err = validatePhone(this.customerPhone, { required: true, allowE164: true });
    } else if (field === 'customerEmail') {
      err = validateEmail(this.customerEmail, { required: false });
    } else if (field === 'deliveryAddress') {
      err = validateAddressText(this.deliveryAddress, { min: 10, max: 300, label: 'Complete address' });
    }

    if (err) {
      this.fieldErrors[field] = err;
    } else {
      delete this.fieldErrors[field];
    }
    return err;
  }

  private validateCheckoutDetails(): string {
    const nameErr = this.validateCheckoutField('customerName');
    const phoneErr = this.validateCheckoutField('customerPhone');
    const emailErr = this.validateCheckoutField('customerEmail');
    let addrErr = '';

    if (this.orderType === 'delivery') {
      if (this.authService.isLoggedIn()) {
        if (!this.selectedAddressId) {
          addrErr = 'Please choose or add a delivery address.';
          this.fieldErrors['selectedAddress'] = addrErr;
        } else {
          delete this.fieldErrors['selectedAddress'];
        }
      } else {
        addrErr = this.validateCheckoutField('deliveryAddress');
      }
    } else {
      delete this.fieldErrors['deliveryAddress'];
      delete this.fieldErrors['selectedAddress'];
    }

    return nameErr || phoneErr || emailErr || addrErr || '';
  }

  setStep(step: number) {
    if (step > 1) {
      const outOfStockItem = this.cartService.getItems().find(i => i.recipe?.inStock === false);
      if (outOfStockItem) {
        this.showToast(`"${outOfStockItem.recipe.title}" is currently out of stock. Please remove it from your cart to proceed.`, 'error');
        return;
      }
    }
    if (step === 2 && this.cartService.getCurrentTotal() < 100) {
      this.showToast('Minimum order of ₹100 required.', 'error');
      return;
    }
    if (step === 3) {
      const firstErr = this.validateCheckoutDetails();
      if (firstErr) {
        this.cdr.detectChanges();
        return;
      }
    }
    if (step < this.currentStep || step === this.currentStep + 1) {
      this.currentStep = step;
    }
  }

  nextStep() { this.setStep(this.currentStep + 1); }
  prevStep() { this.setStep(this.currentStep - 1); }

  // --- Address Modal ---
  isAddressModalOpen = false;
  activeModalTab: 'saved' | 'new' = 'saved';

  get selectedAddress() {
    return this.savedAddresses.find(a => a.id === this.selectedAddressId) || null;
  }

  openAddressModal() {
    this.isAddressModalOpen = true;
    this.addressErrors = {};
    this.addressLabelPreset = 'Home';
    this.newAddressLabel = 'Home';
    this.activeModalTab = this.savedAddresses.length > 0 ? 'saved' : 'new';
  }

  closeAddressModal() {
    this.isAddressModalOpen = false;
    this.addressErrors = {};
  }

  switchModalTab(tab: 'saved' | 'new') {
    this.activeModalTab = tab;
    this.addressErrors = {};
  }

  selectAddressLabelPreset(preset: 'Home' | 'Work' | 'Other') {
    this.addressLabelPreset = preset;
    this.newAddressLabel = preset === 'Other' ? '' : preset;
    delete this.addressErrors['label'];
  }

  clearAddressModalError(field: string) {
    if (this.addressErrors[field]) {
      delete this.addressErrors[field];
    }
  }

  validateAddressModalField(field: 'label' | 'fullAddress'): string {
    const err =
      field === 'label'
        ? validateAddressLabel(this.newAddressLabel)
        : validateAddressText(this.newAddressText, { min: 10, max: 300, label: 'Complete address' });
    if (err) {
      this.addressErrors[field] = err;
    } else {
      delete this.addressErrors[field];
    }
    return err;
  }

  selectAddress(id: string | undefined) {
    if (id) {
      this.selectedAddressId = id;
      delete this.fieldErrors['selectedAddress'];
      this.closeAddressModal();
    }
  }

  saveNewAddress() {
    const labelErr = this.validateAddressModalField('label');
    const addrErr = this.validateAddressModalField('fullAddress');
    if (labelErr || addrErr) {
      this.cdr.detectChanges();
      return;
    }

    let addressToSave = this.newAddressText.trim();
    if (!addressToSave.toLowerCase().includes('meerut')) {
      addressToSave += ', Meerut, Uttar Pradesh';
    }

    this.isAddingAddress = true;
    this.authService.addAddress({ label: this.newAddressLabel.trim(), fullAddress: addressToSave }).subscribe({
      next: (user) => {
        this.isAddingAddress = false;
        this.newAddressText = '';
        this.addressLabelPreset = 'Home';
        this.newAddressLabel = 'Home';
        this.addressErrors = {};
        delete this.fieldErrors['selectedAddress'];
        if (user.addresses && user.addresses.length > 0) {
          const added = user.addresses[user.addresses.length - 1];
          this.selectedAddressId = added.id || null;
          this.closeAddressModal();
        }
      },
      error: (err) => {
        this.isAddingAddress = false;
        const msg = err?.error?.message;
        this.showToast(Array.isArray(msg) ? msg.join(' | ') : msg || 'Failed to save address. Please try again.', 'error');
      }
    });
  }

  deleteAddress(id: string | undefined, event: Event) {
    event.stopPropagation();
    if (!id || !confirm('Are you sure you want to delete this address?')) return;
    this.authService.deleteAddress(id).subscribe();
  }

  // --- Checkout: open Payment Modal ---
  checkout() {
    const firstErr = this.validateCheckoutDetails();
    if (firstErr) {
      this.cdr.detectChanges();
      return;
    }
    // Open payment modal
    this.paymentMethod = 'online';
    this.selectedQrMode = 'dynamic';
    this.codConfirmed = false;
    this.onlineViewMode = this.isMobile ? 'quick_pay' : 'qr_code';
    this.qrLoadFailed = false;
    this.showPaymentModal = true;
    this.cdr.detectChanges();
  }

  closePaymentModal() {
    this.showPaymentModal = false;
    this.showUpiAppsModal = false;
    this.cdr.detectChanges();
  }

  confirmPaymentAndPlaceOrder() {
    if (this.paymentMethod === 'cod' && !this.codConfirmed) {
      this.showToast('Please confirm you will pay cash on delivery.', 'error');
      return;
    }

    let finalAddress = this.deliveryAddress;
    if (this.orderType === 'delivery') {
      const selected = this.savedAddresses.find(a => a.id === this.selectedAddressId);
      if (selected) {
        finalAddress = selected.fullAddress;
      } else if (!finalAddress.toLowerCase().includes('meerut')) {
        finalAddress += ', Meerut, Uttar Pradesh';
      }
    } else {
      finalAddress = 'Self Pickup — 226 Bhatwara, Budhana Gate, Meerut';
    }

    let items: CartItem[] = [];
    this.cartService.items$.subscribe(i => items = i).unsubscribe();

    this.isPlacingOrder = true;
    let itemTotal = 0, discount = 0, gst = 0, platformFee = 0, deliveryFee = 0;
    this.cartService.totalPrice$.subscribe(v => itemTotal = v).unsubscribe();
    this.cartService.discount$.subscribe(v => discount = v).unsubscribe();
    this.cartService.gst$.subscribe(v => gst = v).unsubscribe();
    this.cartService.platformFee$.subscribe(v => platformFee = v).unsubscribe();
    if (this.orderType === 'delivery') {
      this.cartService.deliveryFee$.subscribe(v => deliveryFee = v).unsubscribe();
    } else {
      deliveryFee = 0;
    }

    const effectiveTotal = Math.max(0, itemTotal - discount + platformFee + gst + (this.orderType === 'pickup' ? 0 : deliveryFee));
    this.currentTotal = effectiveTotal;

    if (this.cartService.isOffline$.value) {
      this.showToast("We are currently offline and not accepting orders.", 'error');
      return;
    }

    const outOfStock = items.find(i => i.recipe?.inStock === false);
    if (outOfStock) {
      this.isPlacingOrder = false;
      this.showToast(`"${outOfStock.recipe.title}" is out of stock. Please remove it from your cart.`, 'error');
      return;
    }

    this.orderService.placeOrder({
      items,
      itemTotal,
      discount,
      couponCode: this.cartService.getCouponCode() || undefined,
      couponDiscount: discount,
      gst,
      platformFee,
      deliveryFee: this.orderType === 'pickup' ? 0 : deliveryFee,
      deliveryCharge: this.orderType === 'pickup' ? 0 : deliveryFee,
      totalAmount: effectiveTotal,
      orderType: this.orderType,
      paymentMethod: this.paymentMethod,
      deliveryDetails: {
        name: this.customerName.trim(),
        phone: cleanPhoneDigits(this.customerPhone) || this.customerPhone.trim(),
        address: finalAddress.trim(),
        email: this.customerEmail.trim() || undefined
      }
    }).subscribe({
      next: (orderRes: any) => {
        if (orderRes?.guestAuth?.accessToken && orderRes?.guestAuth?.user) {
          this.authService.setAuth(orderRes.guestAuth.accessToken, orderRes.guestAuth.user);
        }
        this.isPlacingOrder = false;
        this.showPaymentModal = false;
        this.cartService.clearCart();
        this.deliveryAddress = '';
        this.showToast('🎉 Order placed successfully! We\'ll start preparing your food.', 'success');
        const trackId = orderRes?._id || orderRes?.id;
        const targetUrl = trackId ? `/orders?track=${trackId}` : '/orders';
        setTimeout(() => this.router.navigateByUrl(targetUrl), 1500);
      },
      error: (err) => {
        if (err.error && err.error.message && err.error.message.includes('offline')) {
           this.showToast(err.error.message, 'error');
        }
        this.isPlacingOrder = false;
        console.error(err);
        this.showToast('Failed to place order. Please try again.', 'error');
      }
    });
  }
}
