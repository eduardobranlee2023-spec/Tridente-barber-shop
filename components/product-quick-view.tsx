"use client";

/* eslint-disable @next/next/no-img-element -- Uses the exact images configured for each shop product. */
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, PackageCheck, ShoppingBag, X } from "lucide-react";
import type { Product, ProductVariant } from "@/lib/types";

const formatPrice = (amount: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(amount);

export default function ProductQuickView({
  product,
  selectedVariantId,
  onSelectVariant,
  cart,
  onAdd,
  onClose,
}: {
  product: Product;
  selectedVariantId: string;
  onSelectVariant: (variantId: string) => void;
  cart: Record<string, number>;
  onAdd: (variant: ProductVariant) => void;
  onClose: () => void;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const images = (product.image_url || "").split("|").map((image) => image.trim()).filter(Boolean);
  const selectedVariant = product.product_variants.find((variant) => variant.id === selectedVariantId)
    ?? product.product_variants[0];
  const availableVariants = product.product_variants.filter((variant) => variant.stock > 0);
  const canAddSelected = Boolean(
    selectedVariant
    && selectedVariant.stock > (cart[selectedVariant.id] ?? 0)
    && (cart[selectedVariant.id] ?? 0) < 20,
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = document.querySelectorAll<HTMLElement>(
        '.product-quick-view button:not(:disabled), .product-quick-view a[href], .product-quick-view input:not(:disabled)',
      );
      if (!focusable.length) return;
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
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  function showImage(offset: number) {
    setImageIndex((current) => (current + offset + images.length) % images.length);
  }

  return (
    <div
      className="product-quick-view-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        className="product-quick-view"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-quick-view-title"
      >
        <button
          ref={closeRef}
          type="button"
          className="product-quick-view-close"
          onClick={onClose}
          aria-label="Cerrar detalles"
        >
          <X size={20} />
        </button>
        <div className="product-quick-view-media">
          {images.length > 0 ? (
            <img
              key={images[imageIndex]}
              src={images[imageIndex]}
              alt={`${product.name}${images.length > 1 ? `, imagen ${imageIndex + 1}` : ""}`}
              onLoad={(event) => event.currentTarget.parentElement?.classList.remove("product-quick-view-image-failed")}
              onError={(event) => {
                event.currentTarget.style.display = "none";
                event.currentTarget.parentElement?.classList.add("product-quick-view-image-failed");
              }}
            />
          ) : (
            <span className="product-quick-view-placeholder" aria-hidden="true">TRIDENTE</span>
          )}
          {images.length > 1 && (
            <>
              <button type="button" className="product-quick-view-nav previous" onClick={() => showImage(-1)} aria-label="Imagen anterior">
                <ChevronLeft size={20} />
              </button>
              <button type="button" className="product-quick-view-nav next" onClick={() => showImage(1)} aria-label="Imagen siguiente">
                <ChevronRight size={20} />
              </button>
              <div className="product-quick-view-dots" aria-label="Galería del producto">
                {images.map((image, index) => (
                  <button
                    key={`${image}-${index}`}
                    type="button"
                    aria-label={`Ver imagen ${index + 1}`}
                    aria-current={index === imageIndex}
                    className={index === imageIndex ? "active" : ""}
                    onClick={() => setImageIndex(index)}
                  />
                ))}
              </div>
            </>
          )}
          {product.category && <span className="product-quick-view-category">{product.category}</span>}
        </div>
        <div className="product-quick-view-content">
          <div className="product-quick-view-intro">
            {product.brand && <p className="product-quick-view-brand">{product.brand}</p>}
            <h2 id="product-quick-view-title">{product.name}</h2>
            {product.description && <p className="product-quick-view-description">{product.description}</p>}
          </div>
          {product.product_variants.length > 0 && (
            <fieldset className="product-quick-view-variants">
              <legend>Elegí una presentación</legend>
              <div>
                {product.product_variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    className={variant.id === selectedVariant?.id ? "active" : ""}
                    onClick={() => onSelectVariant(variant.id)}
                    disabled={variant.stock <= 0}
                  >
                    <span>{variant.label}</span>
                    <strong>{formatPrice(variant.price)}</strong>
                    {variant.stock <= 0 && <small>Agotado</small>}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="product-quick-view-buy">
            <div>
              <span>{selectedVariant?.label || "Presentación"}</span>
              <strong>{selectedVariant ? formatPrice(selectedVariant.price) : "Consultar"}</strong>
            </div>
            <button
              type="button"
              onClick={() => selectedVariant && onAdd(selectedVariant)}
              disabled={!canAddSelected || availableVariants.length === 0}
            >
              <ShoppingBag size={17} />
              {!selectedVariant || selectedVariant.stock <= 0 || availableVariants.length === 0
                ? "Sin stock"
                : canAddSelected
                  ? "Agregar al carrito"
                  : "Límite en carrito"}
            </button>
          </div>
          <p className="product-quick-view-footnote">
            <PackageCheck size={15} />
            La disponibilidad y el total se verifican al confirmar el pedido.
          </p>
        </div>
      </section>
    </div>
  );
}
