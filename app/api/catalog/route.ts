import { NextResponse } from "next/server";
import { createPublicSupabaseClient } from "@/lib/supabase/server";
import type { CatalogResponse, Product, ShippingOption, StoreSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

function catalogError(error: { code?: string; message?: string }) {
  if (error.message?.toLowerCase().includes("legacy api keys are disabled")) {
    return NextResponse.json(
      { error: "Supabase rechazó la clave antigua. Configurá la clave pública sb_publishable_ en Vercel Tridente." },
      { status: 503 },
    );
  }
  if (error.code === "PGRST205" || error.code === "42P01") {
    return NextResponse.json(
      { error: "No se encontró el esquema de Tridente. Aplicá la migración de la tienda al proyecto Supabase conectado." },
      { status: 503 },
    );
  }
  console.error("Catalog query failed:", error.code || "unknown");
  return NextResponse.json(
    { error: "No se pudo cargar el catálogo. Revisá la conexión de Supabase e intentá nuevamente." },
    { status: 500 },
  );
}

export async function GET() {
  const supabase = createPublicSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "La conexión de la tienda todavía no está configurada." },
      { status: 503 },
    );
  }

  const [productsResult, variantsResult, optionsResult, zonesResult, settingsResult] = await Promise.all([
    supabase
      .from("products")
      .select("id,name,brand,description,category,image_url")
      .eq("active", true)
      .order("created_at", { ascending: false }),
    supabase
      .from("product_variants")
      .select("id,product_id,label,price,stock")
      .eq("active", true),
    supabase
      .from("shipping_options")
      .select("id,label,method,price,zone_id,instructions")
      .eq("enabled", true)
      .order("label"),
    supabase
      .from("shipping_zones")
      .select("id,name")
      .eq("enabled", true),
    supabase
      .from("store_settings")
      .select("store_name,support_contact,payment_methods")
      .eq("id", 1)
      .maybeSingle(),
  ]);

  const failedQuery =
    productsResult.error
    ?? variantsResult.error
    ?? optionsResult.error
    ?? zonesResult.error
    ?? settingsResult.error;
  if (failedQuery) {
    return catalogError(failedQuery);
  }

  const variantsByProduct = new Map<string, NonNullable<typeof variantsResult.data>>();
  for (const variant of variantsResult.data ?? []) {
    const current = variantsByProduct.get(variant.product_id) ?? [];
    current.push(variant);
    variantsByProduct.set(variant.product_id, current);
  }
  const products = (productsResult.data ?? []).map((product) => ({
    ...product,
    product_variants: (variantsByProduct.get(product.id) ?? []).map((variant) => ({
      ...variant,
      price: Number(variant.price),
      stock: Number(variant.stock),
    })),
  })) as Product[];

  if (products.some((product) => product.product_variants.some(
    (variant) => !Number.isSafeInteger(variant.price)
      || variant.price < 0
      || !Number.isSafeInteger(variant.stock)
      || variant.stock < 0,
  ))) {
    console.error("Catalog contains an invalid price or stock value.");
    return NextResponse.json(
      { error: "La configuración del catálogo contiene un valor inválido." },
      { status: 500 },
    );
  }

  const shippingOptions = (optionsResult.data ?? []).map((option) => {
    const zone = (zonesResult.data ?? []).find((item) => item.id === option.zone_id);
    return {
      id: option.id,
      label: option.label,
      method: option.method,
      price: Number(option.price),
      zone_id: option.zone_id,
      zone_name: zone?.name ?? null,
      instructions: option.instructions,
    };
  }) as ShippingOption[];

  if (shippingOptions.some((option) => !Number.isSafeInteger(option.price) || option.price < 0)) {
    console.error("Catalog contains an invalid shipping price.");
    return NextResponse.json(
      { error: "La configuración de entregas contiene un valor inválido." },
      { status: 500 },
    );
  }

  const rawSettings = settingsResult.data;
  const settings: StoreSettings | null = rawSettings
    ? {
        store_name: rawSettings.store_name,
        support_contact: rawSettings.support_contact,
        payment_methods: Array.isArray(rawSettings.payment_methods)
          ? rawSettings.payment_methods
              .filter((method) => method
                && method.active === true
                && typeof method.id === "string"
                && typeof method.label === "string")
              .map((method) => ({
                id: method.id,
                label: method.label,
                instructions: typeof method.instructions === "string" ? method.instructions : null,
              }))
          : [],
      }
    : null;

  return NextResponse.json({
    products,
    shippingOptions,
    settings,
  } satisfies CatalogResponse);
}
