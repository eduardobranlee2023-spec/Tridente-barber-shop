export type DeliveryMethod = "pilot" | "pickup" | "branch" | "home";

export interface ProductVariant {
  id: string;
  label: string;
  price: number;
  stock: number;
}

export interface Product {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  category: string | null;
  image_url: string | null;
  product_variants: ProductVariant[];
}

export interface ShippingOption {
  id: string;
  label: string;
  method: DeliveryMethod;
  price: number;
  zone_id: string | null;
  zone_name: string | null;
  instructions: string | null;
}

export interface ShippingZone {
  id: string;
  name: string;
  locality: string | null;
  municipality: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface PaymentMethod {
  id: string;
  label: string;
  instructions: string | null;
  alias_mp: string | null;
  cbu_cvu: string | null;
  account_holder: string | null;
}

export interface StoreSettings {
  store_name: string;
  support_contact: string | null;
  payment_methods: PaymentMethod[];
}

export interface CatalogResponse {
  products: Product[];
  shippingOptions: ShippingOption[];
  shippingZones: ShippingZone[];
  settings: StoreSettings | null;
}
