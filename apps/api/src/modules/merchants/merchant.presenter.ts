import type { Merchant } from '../../generated/prisma/client.js';

export interface MerchantResponse {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

/** The public view of a merchant. Never includes the password hash. */
export function presentMerchant(merchant: Merchant): MerchantResponse {
  return {
    id: merchant.id,
    name: merchant.name,
    email: merchant.email,
    created_at: merchant.createdAt.toISOString(),
  };
}
