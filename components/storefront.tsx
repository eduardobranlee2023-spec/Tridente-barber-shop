"use client";

/* eslint-disable @next/next/no-img-element -- Store-provided image URLs must not pass through Next's image optimizer. */
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CatalogResponse, Product, ProductVariant } from "@/lib/types";

type Cart = Record<string, number>;
type CheckoutState = "idle" | "submitting" | "success" | "error";

const formatPrice = (amount: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(amount);

const emptyCatalog: CatalogResponse = {
  products: [],
  shippingOptions: [],
  settings: null,
};

export default function Storefront() {
  const [catalog, setCatalog] = useState<CatalogResponse>(emptyCatalog);
  const [catalogState, setCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [cartLoaded, setCartLoaded] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todas");
  const [cart, setCart] = useState<Cart>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutState, setCheckoutState] = useState<CheckoutState>("idle");
  const [checkoutMessage, setCheckoutMessage] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [deliveryOptionId, setDeliveryOptionId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const cartDialogRef = useRef<HTMLElement>(null);
  const cartCloseRef = useRef<HTMLButtonElement>(null);

  const loadCatalog = useCallback(async () => {
    setCatalogState("loading");
    try {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "No se pudo cargar la tienda.");
      }
      setCatalog(data as CatalogResponse);
      setDeliveryOptionId((current) => data.shippingOptions.some((option: { id: string }) => option.id === current)
        ? current
        : data.shippingOptions[0]?.id || "");
      setPaymentMethodId((current) => data.settings?.payment_methods.some((method: { id: string }) => method.id === current)
        ? current
        : data.settings?.payment_methods[0]?.id || "");
      setCatalogState("ready");
      setCatalogError("");
    } catch (error) {
      setCatalogState("error");
      setCatalogError(error instanceof Error ? error.message : "No se pudo cargar la tienda.");
    }
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem("tridente-shop-cart");
    if (saved) {
      try {
        const parsed: unknown = JSON.parse(saved);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const clean = Object.fromEntries(
            Object.entries(parsed).filter(
              ([id, quantity]) => /^[0-9a-f-]{36}$/i.test(id)
                && typeof quantity === "number"
                && Number.isInteger(quantity)
                && quantity > 0
                && quantity <= 20,
            ),
          ) as Cart;
          setCart(clean);
        }
      } catch {
        window.localStorage.removeItem("tridente-shop-cart");
      }
    }

    setCartLoaded(true);
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!cartLoaded) {
      return;
    }
    window.localStorage.setItem("tridente-shop-cart", JSON.stringify(cart));
  }, [cart, cartLoaded]);

  useEffect(() => {
    if (!cartOpen) {
      return;
    }

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cartCloseRef.current?.focus();
    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setCartOpen(false);
        return;
      }
      if (event.key !== "Tab") {
        return;
      }

      const focusable = cartDialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)',
      );
      if (!focusable?.length) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown);
      previousFocus?.focus();
    };
  }, [cartOpen]);

  const categories = useMemo(
    () => ["Todas", ...new Set(catalog.products.map((product) => product.category).filter((value): value is string => Boolean(value)))],
    [catalog.products],
  );

  const visibleProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("es-AR");
    return catalog.products.filter((product) => {
      const matchesCategory = category === "Todas" || product.category === category;
      const text = [product.name, product.brand, product.description, product.category]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("es-AR");
      return matchesCategory && (!normalizedQuery || text.includes(normalizedQuery));
    });
  }, [catalog.products, category, query]);

  const variantById = useMemo(() => {
    const variants = new Map<string, { product: Product; variant: ProductVariant }>();
    for (const product of catalog.products) {
      for (const variant of product.product_variants) {
        variants.set(variant.id, { product, variant });
      }
    }
    return variants;
  }, [catalog.products]);

  const cartLines = Object.entries(cart).flatMap(([variantId, quantity]) => {
    const entry = variantById.get(variantId);
    return entry ? [{ ...entry, quantity }] : [];
  });
  const cartCount = cartLines.reduce((count, line) => count + line.quantity, 0);
  const subtotal = cartLines.reduce((sum, line) => sum + line.variant.price * line.quantity, 0);
  const selectedDelivery = catalog.shippingOptions.find((option) => option.id === deliveryOptionId);
  const total = subtotal + (selectedDelivery?.price ?? 0);
  const requiresAddress = Boolean(selectedDelivery);
  const canCheckout = cartLines.length > 0
    && Boolean(selectedDelivery)
    && Boolean(paymentMethodId)
    && catalogState === "ready";

  function changeQuantity(variant: ProductVariant, amount: number) {
    setCart((current) => {
      const next = { ...current };
      const quantity = (next[variant.id] ?? 0) + amount;
      if (quantity <= 0) {
        delete next[variant.id];
      } else if (quantity <= variant.stock && quantity <= 20) {
        next[variant.id] = quantity;
      }
      return next;
    });
    setCheckoutState("idle");
    setCheckoutMessage("");
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCheckout || !selectedDelivery) {
      return;
    }
    setCheckoutState("submitting");
    setCheckoutMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const address = {
      line1: String(form.get("line1") ?? ""),
      line2: String(form.get("line2") ?? ""),
      city: String(form.get("city") ?? ""),
      province: String(form.get("province") ?? ""),
      postalCode: String(form.get("postalCode") ?? ""),
    };

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: {
            name: String(form.get("name") ?? ""),
            dni: String(form.get("dni") ?? ""),
            phone: String(form.get("phone") ?? ""),
            email: String(form.get("email") ?? ""),
          },
          delivery: {
            optionId: selectedDelivery.id,
            ...(requiresAddress ? { address } : {}),
          },
          paymentMethod: paymentMethodId,
          items: cartLines.map(({ variant, quantity }) => ({
            variantId: variant.id,
            quantity,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(typeof result.error === "string" ? result.error : "No se pudo crear el pedido.");
      }
      setOrderNumber(result.order.id);
      setCheckoutState("success");
      setCheckoutMessage("Pedido creado. Quedó pendiente de verificación del pago.");
      setCart({});
      formElement.reset();
    } catch (error) {
      setCheckoutState("error");
      setCheckoutMessage(error instanceof Error ? error.message : "No se pudo crear el pedido.");
    }
  }

  return (
    <main>
      <div className="topline" aria-hidden="true" />
      <header className="site-header">
        <a className="brand" href="#inicio" aria-label="Tridente Shop, inicio">
          <img src="https://i.ibb.co/TxQs0znW/image.png" alt="" />
          <span><strong>TRIDENTE</strong><small>SHOP · MONTE GRANDE</small></span>
        </a>
        <nav className="desktop-nav" aria-label="Navegación principal">
          <a href="#catalogo">Catálogo</a>
          <a href="#entregas">Entrega y pago</a>
          <a href="/Tridente-barber.html">La barbería</a>
        </nav>
        <button className="cart-toggle" type="button" onClick={() => setCartOpen(true)} aria-label={`Abrir carrito, ${cartCount} artículos`}>
          Carrito <span>{cartCount}</span>
        </button>
      </header>

      <section className="hero" id="inicio">
        <div className="hero-copy">
          <span className="eyebrow"><span className="status-dot" /> TIENDA INDEPENDIENTE DE TRIDENTE</span>
          <h1>TRIDENTE<br /><em>SHOP</em></h1>
          <p>Explorá el catálogo y encontrá los productos disponibles. La disponibilidad y el total se verifican al confirmar el pedido.</p>
          <a className="button button-gold" href="#catalogo">Ver catálogo <span aria-hidden="true">↓</span></a>
          <p className="hero-footnote">Monte Grande · Buenos Aires</p>
        </div>
        <div className="hero-image" role="img" aria-label="Interior de Tridente Barber">
          <img src="https://i.ibb.co/PZj5SYCs/image.png" alt="" fetchPriority="high" />
          <div className="image-stamp">TRIDENTE<br /><small>DESDE MONTE GRANDE</small></div>
        </div>
      </section>

      <div className="gold-strip" aria-hidden="true">
        <span>TRIDENTE SHOP</span><b>✦</b><span>MONTE GRANDE</span><b>✦</b><span>TRIDENTE SHOP</span><b>✦</b><span>MONTE GRANDE</span>
      </div>

      <section className="catalog-section" id="catalogo">
        <div className="section-heading">
          <div>
            <span className="eyebrow">CATÁLOGO</span>
            <h2>PRODUCTOS DISPONIBLES</h2>
          </div>
          <button className="cart-inline" type="button" onClick={() => setCartOpen(true)}>Ver carrito ({cartCount})</button>
        </div>

        <div className="catalog-controls">
          <label className="search-box">
            <span className="sr-only">Buscar productos</span>
            <span aria-hidden="true">⌕</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar en el catálogo" />
          </label>
          <div className="category-list" aria-label="Filtrar por categoría">
            {categories.map((value) => (
              <button className={category === value ? "category active" : "category"} type="button" key={value} onClick={() => setCategory(value)}>
                {value}
              </button>
            ))}
          </div>
        </div>

        {catalogState === "loading" && <p className="notice" role="status">Cargando catálogo…</p>}
        {catalogState === "error" && (
          <div className="notice error" role="alert">
            <p>{catalogError}</p>
            <button className="text-button" type="button" onClick={() => void loadCatalog()}>Reintentar</button>
          </div>
        )}
        {catalogState === "ready" && catalog.products.length === 0 && (
          <div className="empty-state">
            <span className="empty-mark" aria-hidden="true">✦</span>
            <h3>El catálogo se está preparando</h3>
            <p>Pronto vas a encontrar acá los productos de Tridente. No hay productos publicados todavía.</p>
          </div>
        )}
        {catalogState === "ready" && catalog.products.length > 0 && visibleProducts.length === 0 && (
          <div className="empty-state"><h3>No encontramos productos</h3><p>Probá con otra búsqueda o categoría.</p></div>
        )}
        <div className="product-grid">
          {visibleProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              cart={cart}
              onAdd={(variant) => changeQuantity(variant, 1)}
            />
          ))}
        </div>
      </section>

      <section className="delivery-section" id="entregas">
        <div>
          <span className="eyebrow">COMPRA SEGURA</span>
          <h2>ENTREGA Y PAGO</h2>
          <p>Las opciones disponibles, sus zonas y costos se muestran según la configuración de Tridente. El total final se calcula en el servidor.</p>
        </div>
        <a className="button button-outline" href="#catalogo">Explorar catálogo <span aria-hidden="true">↗</span></a>
      </section>

      <section className="barber-banner">
        <div>
          <span className="eyebrow">TAMBIÉN EN MONTE GRANDE</span>
          <h2>TRIDENTE BARBER</h2>
          <p>Conocé los servicios, la galería y los horarios de la barbería.</p>
        </div>
        <a className="button button-dark" href="/Tridente-barber.html">Visitar la barbería <span aria-hidden="true">↗</span></a>
      </section>

      <footer className="site-footer">
        <a className="brand" href="#inicio">
          <img src="https://i.ibb.co/TxQs0znW/image.png" alt="" />
          <span><strong>TRIDENTE</strong><small>SHOP · MONTE GRANDE</small></span>
        </a>
        <p>Tienda independiente · Monte Grande, Provincia de Buenos Aires</p>
        <span>© {new Date().getFullYear()} Tridente</span>
      </footer>

      {cartOpen && (
        <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
          <section className="cart-drawer" ref={cartDialogRef} role="dialog" aria-modal="true" aria-labelledby="cart-title">
            <div className="drawer-heading">
              <div><span className="eyebrow">TU COMPRA</span><h2 id="cart-title">CARRITO</h2></div>
              <button className="close-button" ref={cartCloseRef} type="button" onClick={() => setCartOpen(false)} aria-label="Cerrar carrito">×</button>
            </div>
            {checkoutState === "success" ? (
              <div className="checkout-result success" role="status">
                <strong>¡Listo! {checkoutMessage}</strong>
                <p>Número de pedido: {orderNumber}</p>
              </div>
            ) : cartLines.length === 0 ? (
              <div className="empty-cart">
                <p>Tu carrito está vacío.</p>
                <button className="button button-gold" type="button" onClick={() => setCartOpen(false)}>Seguir explorando</button>
              </div>
            ) : (
              <>
                <ul className="cart-lines">
                  {cartLines.map(({ product, variant, quantity }) => (
                    <li key={variant.id}>
                      <div><strong>{product.name}</strong><span>{variant.label} · {formatPrice(variant.price)}</span></div>
                      <div className="quantity-control">
                        <button type="button" onClick={() => changeQuantity(variant, -1)} aria-label={`Quitar una unidad de ${product.name}`}>−</button>
                        <span>{quantity}</span>
                        <button type="button" onClick={() => changeQuantity(variant, 1)} disabled={quantity >= variant.stock || quantity >= 20} aria-label={`Agregar una unidad de ${product.name}`}>+</button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="price-row"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>

                <form className="checkout-form" onSubmit={submitCheckout}>
                    <h3>Datos para el pedido</h3>
                    <label>Nombre y apellido<input name="name" autoComplete="name" required maxLength={120} /></label>
                    <div className="form-row">
                      <label>Teléfono<input name="phone" type="tel" autoComplete="tel" required maxLength={40} /></label>
                      <label>DNI<input name="dni" inputMode="numeric" required maxLength={30} /></label>
                    </div>
                      <label>Correo electrónico<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>

                    <label>Entrega
                      <select value={deliveryOptionId} onChange={(event) => setDeliveryOptionId(event.target.value)} required>
                        {catalog.shippingOptions.map((option) => (
                          <option value={option.id} key={option.id}>
                            {option.label}{option.zone_name ? ` · ${option.zone_name}` : ""} · {formatPrice(option.price)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selectedDelivery?.instructions && <p className="field-hint">{selectedDelivery.instructions}</p>}
                    {requiresAddress && (
                      <fieldset className="address-fields">
                        <legend>Dirección de entrega</legend>
                        <label>Calle y número<input name="line1" autoComplete="street-address" required maxLength={180} /></label>
                        <label>Piso/departamento (opcional)<input name="line2" maxLength={100} /></label>
                        <div className="form-row">
                          <label>Localidad<input name="city" autoComplete="address-level2" required maxLength={100} /></label>
                          <label>Provincia<input name="province" autoComplete="address-level1" required maxLength={100} /></label>
                        </div>
                        <label>Código postal (opcional)<input name="postalCode" autoComplete="postal-code" maxLength={20} /></label>
                      </fieldset>
                    )}
                    <label>Medio de pago
                      <select value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.target.value)} required>
                        {catalog.settings?.payment_methods.map((method) => (
                          <option value={method.id} key={method.id}>{method.label}</option>
                        ))}
                      </select>
                    </label>
                    {catalog.settings?.payment_methods.find((method) => method.id === paymentMethodId)?.instructions && (
                      <p className="field-hint">{catalog.settings.payment_methods.find((method) => method.id === paymentMethodId)?.instructions}</p>
                    )}
                    <div className="price-row"><span>Entrega</span><strong>{selectedDelivery ? formatPrice(selectedDelivery.price) : "A configurar"}</strong></div>
                    <div className="price-row total-row"><span>Total estimado</span><strong>{formatPrice(total)}</strong></div>
                    <p className="field-hint">El precio, el stock y la entrega se vuelven a comprobar al confirmar. El pedido queda pendiente de verificación; no hay cobro automático.</p>
                    {checkoutMessage && <p className="checkout-result error" role="alert">{checkoutMessage}</p>}
                    {!canCheckout && <p className="field-hint">El checkout se habilitará cuando Tridente configure medios de entrega y pago.</p>}
                    <button className="button button-gold checkout-submit" type="submit" disabled={!canCheckout || checkoutState === "submitting"}>
                      {checkoutState === "submitting" ? "Confirmando…" : "Confirmar pedido"}
                    </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function ProductCard({ product, cart, onAdd }: {
  product: Product;
  cart: Cart;
  onAdd: (variant: ProductVariant) => void;
}) {
  const [selectedVariantId, setSelectedVariantId] = useState(product.product_variants[0]?.id ?? "");
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const selectedVariant = product.product_variants.find((variant) => variant.id === selectedVariantId);
  const inStockVariants = product.product_variants.filter((variant) => variant.stock > 0);
  const images = (product.image_url || "").split("|").map((image) => image.trim()).filter(Boolean);
  const activeImageIndex = images.length ? selectedImageIndex % images.length : 0;

  return (
    <article className="product-card">
      <div className="product-image">
        {images.length
          ? <img src={images[activeImageIndex]} alt={product.name} loading="lazy" />
          : <span aria-hidden="true">TRIDENTE</span>}
        {images.length > 1 && (
          <>
            <button
              type="button"
              className="product-image-nav product-image-nav-previous"
              aria-label="Ver imagen anterior"
              onClick={() => setSelectedImageIndex((current) => (current - 1 + images.length) % images.length)}
            >
              ‹
            </button>
            <button
              type="button"
              className="product-image-nav product-image-nav-next"
              aria-label="Ver imagen siguiente"
              onClick={() => setSelectedImageIndex((current) => (current + 1) % images.length)}
            >
              ›
            </button>
            <div className="product-image-dots" aria-label="Imágenes del producto">
              {images.map((image, index) => (
                <button
                  type="button"
                  key={`${image}-${index}`}
                  aria-label={`Ver imagen ${index + 1}`}
                  aria-current={index === activeImageIndex}
                  className={index === activeImageIndex ? "active" : ""}
                  onClick={() => setSelectedImageIndex(index)}
                />
              ))}
            </div>
          </>
        )}
        {inStockVariants.length === 0 && <span className="stock-badge">Sin stock</span>}
      </div>
      <div className="product-info">
        {product.category && <span className="product-category">{product.category}</span>}
        <h3>{product.name}</h3>
        {product.brand && <p className="product-brand">{product.brand}</p>}
        {product.description && <p className="product-description">{product.description}</p>}
        {product.product_variants.length > 0 && (
          <label className="variant-picker">
            <span>Presentación</span>
            <select value={selectedVariantId} onChange={(event) => setSelectedVariantId(event.target.value)}>
              {product.product_variants.map((variant) => (
                <option value={variant.id} key={variant.id} disabled={variant.stock === 0}>
                  {variant.label}{variant.stock === 0 ? " · Sin stock" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="product-buy">
          <strong>{selectedVariant ? formatPrice(selectedVariant.price) : "Consultar"}</strong>
          <button
            className="add-button"
            type="button"
            disabled={!selectedVariant || selectedVariant.stock === 0 || (cart[selectedVariant.id] ?? 0) >= selectedVariant.stock}
            onClick={() => selectedVariant && onAdd(selectedVariant)}
          >
            {!selectedVariant || selectedVariant.stock === 0 ? "Agotado" : "Agregar"}
          </button>
        </div>
      </div>
    </article>
  );
}
