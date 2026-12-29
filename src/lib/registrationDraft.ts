export interface RegistrationDraft {
  name: string;
  businessName: string;
  mobile: string;
  email: string;
  address: string;
  state: string;
  currency: string;
  password?: string;
  confirm?: string;
  acceptedTerms?: boolean;
}

export const DEFAULT_REGISTRATION_STATE = 'Tamil Nadu';
export const DEFAULT_REGISTRATION_CURRENCY = '₹';
