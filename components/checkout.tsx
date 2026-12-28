"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { CatalogResponse, Product, ProductVariant, ShippingOption, ShippingZone } from "@/lib/types";

type Cart = Record<string, number>;
type Customer = {
  name: string;
  dni: string;
  phone: string;
  email: string;
  street: string;
  streetNumber: string;
  floor: string;
  postalCode: string;
};
type CheckoutOrder = {
  id: string;
  status: "PENDING_VERIFICATION";
  subtotal: number;
  shipping_cost: number;
  total: number;
};

const emptyCatalog: CatalogResponse = {
  products: [],
  shippingOptions: [],
  shippingZones: [],
  settings: null,
};

const emptyCustomer: Customer = {
  name: "",
  dni: "",
  phone: "",
  email: "",
  street: "",
  streetNumber: "",
  floor: "",
  postalCode: "",
};

const ShippingZonesMap = dynamic(() => import("@/components/shipping-zones-map"), {
  ssr: false,
  loading: () => <div className="checkout-map-loading" role="status">Cargando mapa…</div>,
});

const formatPrice = (amount: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(amount);

function zoneLabel(zone: ShippingZone) {
  return zone.municipality ? `${zone.locality || zone.name} · ${zone.municipality}` : zone.name;
}

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .trim();
}

function readCart(): Cart {
  const saved = window.localStorage.getItem("tridente-shop-cart");
  if (!saved) return {};
  try {
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([id, quantity]) =>
          /^[0-9a-f-]{36}$/i.test(id)
          && typeof quantity === "number"
          && Number.isInteger(quantity)
          && quantity > 0
          && quantity <= 20,
      ),
    ) as Cart;
  } catch {
    window.localStorage.removeItem("tridente-shop-cart");
    return {};
  }
}

export default function Checkout() {
  const [catalog, setCatalog] = useState<CatalogResponse>(emptyCatalog);
  const [catalogState, setCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [catalogError, setCatalogError] = useState("");
  const [cart, setCart] = useState<Cart>({});
  const [cartLoaded, setCartLoaded] = useState(false);
  const [customer, setCustomer] = useState<Customer>(emptyCustomer);
  const [step, setStep] = useState<1 | 2>(1);
  const [shippingZoneId, setShippingZoneId] = useState("");
  const [zoneSearch, setZoneSearch] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"pilot" | "pickup">("pilot");
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [copyMessage, setCopyMessage] = useState("");

  useEffect(() => {
    setCart(readCart());
    setCartLoaded(true);
    void (async () => {
      try {
        const response = await fetch("/api/catalog", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(typeof data.error === "string" ? data.error : "No se pudo cargar la configuración de la tienda.");
        }
        setCatalog(data as CatalogResponse);
        const defaultZone = (data.shippingZones as ShippingZone[]).find((zone) =>
          (data.shippingOptions as ShippingOption[]).some(
            (option) => option.method === "pilot" && option.zone_id === zone.id,
          ),
        );
        setShippingZoneId(defaultZone?.id ?? data.shippingZones?.[0]?.id ?? "");
        setDeliveryMethod(defaultZone ? "pilot" : "pickup");
        setCatalogState("ready");
      } catch (error) {
        setCatalogError(error instanceof Error ? error.message : "No se pudo cargar la configuración de la tienda.");
        setCatalogState("error");
      }
    })();
  }, []);

  useEffect(() => {
    if (cartLoaded) window.localStorage.setItem("tridente-shop-cart", JSON.stringify(cart));
  }, [cart, cartLoaded]);

  const variantById = useMemo(() => {
    const variants = new Map<string, { product: Product; variant: ProductVariant }>();
    for (const product of catalog.products) {
      for (const variant of product.product_variants) variants.set(variant.id, { product, variant });
    }
    return variants;
  }, [catalog.products]);

  const cartEntries = Object.entries(cart);
  const cartLines = cartEntries.flatMap(([variantId, quantity]) => {
    const entry = variantById.get(variantId);
    return entry ? [{ ...entry, quantity }] : [];
  });
  const cartHasUnavailableItems = cartLines.length !== cartEntries.length
    || cartLines.some(({ variant, quantity }) => variant.stock < quantity);
  const pilotZones = useMemo(() => {
    const zonesWithPilot = new Set(
      catalog.shippingOptions
        .filter((option) => option.method === "pilot" && option.zone_id)
        .map((option) => option.zone_id),
    );
    return catalog.shippingZones.filter((zone) => zonesWithPilot.has(zone.id));
  }, [catalog.shippingOptions, catalog.shippingZones]);
  const visibleShippingZones = useMemo(() => {
    const query = normalizeSearch(zoneSearch);
    const zones = deliveryMethod === "pilot" ? pilotZones : catalog.shippingZones;
    if (!query) return zones;
    return zones.filter((zone) =>
      [zone.name, zone.locality, zone.municipality]
        .filter((value): value is string => Boolean(value))
        .some((value) => normalizeSearch(value).includes(query)),
    );
  }, [catalog.shippingZones, deliveryMethod, pilotZones, zoneSearch]);
  const subtotal = cartLines.reduce((sum, line) => sum + line.variant.price * line.quantity, 0);
  const selectedZone = catalog.shippingZones.find((zone) => zone.id === shippingZoneId);
  const pilotOption = catalog.shippingOptions.find(
    (option) => option.method === "pilot" && option.zone_id === shippingZoneId,
  );
  const pickupOption = catalog.shippingOptions.find(
    (option) => option.method === "pickup" && option.zone_id === null,
  );
  const selectedDelivery = deliveryMethod === "pilot" ? pilotOption : pickupOption;
  const paymentMethod = catalog.settings?.payment_methods[0];
  const hasTransferDetails = Boolean(paymentMethod?.alias_mp || paymentMethod?.cbu_cvu);
  const total = subtotal + (selectedDelivery?.price ?? 0);

  function chooseZone(zoneId: string) {
    setShippingZoneId(zoneId);
    setZoneSearch("");
  }

  function chooseDeliveryMethod(method: "pilot" | "pickup") {
    setDeliveryMethod(method);
    setZoneSearch("");
    if (method === "pilot" && !pilotZones.some((zone) => zone.id === shippingZoneId)) {
      setShippingZoneId("");
    }
  }

  function continueToPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setCustomer({
      name: String(form.get("name") ?? ""),
      dni: String(form.get("dni") ?? ""),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      street: String(form.get("street") ?? ""),
      streetNumber: String(form.get("streetNumber") ?? ""),
      floor: String(form.get("floor") ?? ""),
      postalCode: String(form.get("postalCode") ?? ""),
    });
    setCheckoutError("");
    setStep(2);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function copyValue(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(`${label} copiado.`);
    } catch {
      setCopyMessage(`No se pudo copiar ${label.toLocaleLowerCase("es-AR")}. Seleccionalo y copialo manualmente.`);
    }
  }

  async function confirmOrder() {
    if (!selectedDelivery || !paymentMethod || cartHasUnavailableItems) return;
    setSubmitting(true);
    setCheckoutError("");
    const province = selectedZone?.municipality?.toLocaleLowerCase("es-AR").includes("caba")
      ? "Ciudad Autónoma de Buenos Aires"
      : "Buenos Aires";
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: {
            name: customer.name,
            dni: customer.dni,
            phone: customer.phone,
            email: customer.email,
          },
          delivery: {
            optionId: selectedDelivery.id,
            address: {
              line1: `${customer.street} ${customer.streetNumber}`.trim(),
              line2: customer.floor,
              city: selectedZone?.locality || selectedZone?.name || "Monte Grande",
              province,
              postalCode: customer.postalCode,
            },
          },
          paymentMethod: paymentMethod.id,
          items: cartLines.map(({ variant, quantity }) => ({ variantId: variant.id, quantity })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(typeof result.error === "string" ? result.error : "No se pudo crear el pedido.");
      }
      setOrder(result.order as CheckoutOrder);
      setCart({});
      window.localStorage.removeItem("tridente-shop-cart");
      setCheckoutError("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : "No se pudo crear el pedido.");
    } finally {
      setSubmitting(false);
    }
  }

  if (order) {
    return (
      <main className="checkout-page">
        <div className="checkout-top"><Link className="brand" href="/"><strong>TRIDENTE SHOP</strong></Link></div>
        <section className="checkout-success">
          <span className="eyebrow">PEDIDO RECIBIDO</span>
          <h1>¡GRACIAS POR TU COMPRA!</h1>
          <p>Tu pedido quedó pendiente de verificación del pago. Te contactaremos para coordinar la entrega.</p>
          <div className="checkout-order-number">Número de pedido <strong>{order.id}</strong></div>
          <div className="price-row"><span>Total del pedido</span><strong>{formatPrice(order.total)}</strong></div>
          <Link className="button button-gold" href="/">Volver a la tienda</Link>
        </section>
      </main>
    );
  }

  if (catalogState === "loading") {
    return <main className="checkout-page"><p className="notice" role="status">Cargando checkout…</p></main>;
  }

  if (catalogState === "error") {
    return (
      <main className="checkout-page">
        <p className="notice error" role="alert">{catalogError}</p>
        <Link className="button button-outline" href="/">Volver a la tienda</Link>
      </main>
    );
  }

  if (cartLoaded && cartEntries.length === 0) {
    return (
      <main className="checkout-page">
        <section className="checkout-empty">
          <h1>Tu carrito está vacío</h1>
          <p>Agregá productos al carrito para continuar con la compra.</p>
          <Link className="button button-gold" href="/">Volver al catálogo</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="checkout-page">
      <div className="checkout-top">
        <Link className="brand" href="/"><strong>TRIDENTE SHOP</strong></Link>
        <Link className="checkout-back" href="/">Volver a la tienda</Link>
      </div>
      <header className="checkout-heading">
        <span className="eyebrow">COMPRA SEGURA</span>
        <h1>FINALIZAR COMPRA</h1>
        <div className="checkout-steps" aria-label={`Paso ${step} de 2`}>
          <span className={step === 1 ? "active" : "complete"}>1. Entrega y datos</span>
          <span className={step === 2 ? "active" : ""}>2. Transferencia</span>
        </div>
      </header>

      {cartHasUnavailableItems && (
        <div className="notice error" role="alert">
          Algún producto del carrito ya no está disponible o no tiene stock suficiente. Volvé al catálogo y actualizá el carrito.
        </div>
      )}

      <div className="checkout-layout">
        <section className="checkout-main">
          {step === 1 ? (
            <form className="checkout-form checkout-step-form" onSubmit={continueToPayment}>
              <h2>Datos para la entrega</h2>
              <label>Nombre y apellido<input name="name" autoComplete="name" required maxLength={120} /></label>
              <div className="form-row">
                <label>Teléfono<input name="phone" type="tel" autoComplete="tel" required maxLength={40} /></label>
                <label>DNI<input name="dni" inputMode="numeric" required maxLength={30} /></label>
              </div>
              <label>Correo electrónico<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>

              <fieldset className="checkout-delivery-options">
                <legend>Elegí cómo recibir tu pedido</legend>
                <button
                  type="button"
                  className={deliveryMethod === "pilot" ? "delivery-choice active" : "delivery-choice"}
                  onClick={() => chooseDeliveryMethod("pilot")}
                  disabled={pilotZones.length === 0}
                >
                  <strong>Envío por piloto</strong>
                  <span>
                    {pilotOption
                      ? formatPrice(pilotOption.price)
                      : pilotZones.length > 0
                        ? "Elegí una zona con envío"
                        : "No disponible"}
                  </span>
                </button>
                <button
                  type="button"
                  className={deliveryMethod === "pickup" ? "delivery-choice active" : "delivery-choice"}
                  onClick={() => chooseDeliveryMethod("pickup")}
                  disabled={!pickupOption}
                >
                  <strong>Retiro en el local</strong>
                  <span>{pickupOption ? "Sin cargo · Monte Grande" : "No disponible"}</span>
                </button>
              </fieldset>

              <div className="checkout-zone-fields">
                <label htmlFor="zone-search">Buscar ciudad o partido</label>
                <input
                  id="zone-search"
                  type="search"
                  value={zoneSearch}
                  onChange={(event) => setZoneSearch(event.target.value)}
                  placeholder="Ej.: Adrogué, Lomas de Zamora…"
                  autoComplete="off"
                />
                <label htmlFor="shipping-zone">Zona / localidad</label>
                  <select
                    id="shipping-zone"
                    value={visibleShippingZones.some((zone) => zone.id === shippingZoneId) ? shippingZoneId : ""}
                    onChange={(event) => chooseZone(event.target.value)}
                    required={deliveryMethod === "pilot"}
                  >
                    <option value="" disabled>
                      {zoneSearch ? "Elegí una coincidencia" : "Seleccioná tu zona"}
                    </option>
                    {visibleShippingZones.map((zone) => (
                      <option key={zone.id} value={zone.id}>{zoneLabel(zone)}</option>
                    ))}
                  </select>
                {visibleShippingZones.length === 0 && (
                  <p className="field-hint" role="status">No encontramos zonas con esa búsqueda. Probá con otra ciudad o partido.</p>
                )}
                <p className="field-hint">
                  {deliveryMethod === "pickup"
                    ? "El retiro se coordina en el mismo local de Monte Grande."
                    : "La tarifa del piloto corresponde a la zona seleccionada."}
                </p>
              </div>
              <ShippingZonesMap
                zones={deliveryMethod === "pilot" ? pilotZones : catalog.shippingZones}
                selectedZoneId={shippingZoneId}
                onSelect={chooseZone}
              />
              {!(deliveryMethod === "pilot" ? pilotZones : catalog.shippingZones).some(
                (zone) => zone.latitude !== null && zone.longitude !== null,
              ) && (
                <p className="field-hint">El mapa se habilitará al sincronizar las coordenadas de las zonas desde el panel de Arabian.</p>
              )}

              <fieldset className="address-fields">
                <legend>Dirección</legend>
                <div className="form-row">
                  <label>Calle<input name="street" autoComplete="address-line1" required maxLength={140} /></label>
                  <label>Número<input name="streetNumber" required maxLength={20} /></label>
                </div>
                <label>Piso / departamento (opcional)<input name="floor" autoComplete="address-line2" maxLength={100} /></label>
                <label>Código postal (opcional)<input name="postalCode" autoComplete="postal-code" maxLength={20} /></label>
              </fieldset>
              <button
                className="button button-gold checkout-submit"
                type="submit"
                disabled={!selectedDelivery || !paymentMethod || !hasTransferDetails || cartHasUnavailableItems}
              >
                Continuar al pago
              </button>
              {(!paymentMethod || !hasTransferDetails) && (
                <p className="checkout-result error" role="alert">Faltan los datos de transferencia. Revisá la configuración compartida desde el panel de Arabian.</p>
              )}
            </form>
          ) : (
            <section className="checkout-payment">
              <h2>Transferencia bancaria</h2>
              <p>Transferí el total exacto a los datos del titular. El pedido queda pendiente hasta verificar el pago.</p>
              <div className="transfer-card">
                <span className="eyebrow">ALIAS MERCADO PAGO</span>
                <strong className="transfer-alias">{paymentMethod?.alias_mp || "Alias no configurado"}</strong>
                {paymentMethod?.alias_mp && (
                  <button type="button" className="copy-button" onClick={() => void copyValue("Alias", paymentMethod.alias_mp!)}>
                    Copiar alias
                  </button>
                )}
                {paymentMethod?.account_holder && (
                  <div className="transfer-detail"><span>Titular</span><strong>{paymentMethod.account_holder}</strong></div>
                )}
                {paymentMethod?.cbu_cvu && (
                  <div className="transfer-detail">
                    <span>CBU / CVU</span><strong>{paymentMethod.cbu_cvu}</strong>
                    <button type="button" className="copy-button" onClick={() => void copyValue("CBU/CVU", paymentMethod.cbu_cvu!)}>
                      Copiar CBU/CVU
                    </button>
                  </div>
                )}
              </div>
              <div className="checkout-summary">
                <div className="price-row"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
                <div className="price-row"><span>{selectedDelivery?.label || "Entrega"}</span><strong>{formatPrice(selectedDelivery?.price ?? 0)}</strong></div>
                <div className="price-row total-row"><span>Total a transferir</span><strong>{formatPrice(total)}</strong></div>
                <button type="button" className="copy-button" onClick={() => void copyValue("Total", String(total))}>
                  Copiar monto
                </button>
              </div>
              {copyMessage && <p className="field-hint" role="status">{copyMessage}</p>}
              <div className="checkout-review">
                <h3>Datos del pedido</h3>
                <p><strong>{customer.name}</strong> · {customer.phone} · {customer.email}</p>
                <p>{customer.street} {customer.streetNumber}{customer.floor ? `, ${customer.floor}` : ""}, {selectedZone ? zoneLabel(selectedZone) : ""}</p>
                <p>{deliveryMethod === "pilot" ? "Envío por piloto" : "Retiro en el local de Monte Grande"}</p>
              </div>
              {checkoutError && <p className="checkout-result error" role="alert">{checkoutError}</p>}
              <div className="checkout-actions">
                <button type="button" className="button button-outline" onClick={() => { setStep(1); setCheckoutError(""); }}>Volver a los datos</button>
                <button
                  type="button"
                  className="button button-gold checkout-submit"
                  disabled={!selectedDelivery || !paymentMethod || !hasTransferDetails || cartHasUnavailableItems || submitting}
                  onClick={() => void confirmOrder()}
                >
                  {submitting ? "Creando pedido…" : "Ya transferí · Confirmar pedido"}
                </button>
              </div>
            </section>
          )}
        </section>

        <aside className="checkout-cart">
          <h2>Tu pedido</h2>
          <ul className="checkout-cart-lines">
            {cartLines.map(({ product, variant, quantity }) => (
              <li key={variant.id}>
                <span>{quantity} × {product.name}<small>{variant.label}</small></span>
                <strong>{formatPrice(variant.price * quantity)}</strong>
              </li>
            ))}
          </ul>
          <div className="price-row"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
          {selectedDelivery && <div className="price-row"><span>Entrega</span><strong>{formatPrice(selectedDelivery.price)}</strong></div>}
          <div className="price-row total-row"><span>Total estimado</span><strong>{formatPrice(total)}</strong></div>
          <p className="field-hint">El precio, stock y tarifa se verifican nuevamente en el servidor al crear el pedido.</p>
        </aside>
      </div>
    </main>
  );
}
