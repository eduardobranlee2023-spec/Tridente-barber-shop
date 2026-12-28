import assert from "node:assert/strict";
import test from "node:test";
import { checkoutSchema } from "../lib/checkout-schema.ts";

const variantId = "60b6d049-cf6a-41d3-89bd-84072e0f7d08";
const optionId = "7f319fcb-b8ce-4090-9b11-e9527a55a6ea";

const validCheckout = {
  customer: {
    name: "Cliente de prueba",
    dni: "12345678",
    phone: "01155551234",
    email: "cliente@example.com",
  },
  delivery: {
    optionId,
    address: {
      line1: "Calle 123",
      line2: "",
      city: "Monte Grande",
      province: "Buenos Aires",
      postalCode: "",
    },
  },
  paymentMethod: "transferencia",
  items: [{ variantId, quantity: 2 }],
};

test("accepts checkout input with customer and delivery details", () => {
  assert.equal(checkoutSchema.safeParse(validCheckout).success, true);
});

test("requires identity and address details for checkout", () => {
  assert.equal(checkoutSchema.safeParse({
    ...validCheckout,
    customer: { ...validCheckout.customer, dni: "" },
  }).success, false);

  assert.equal(checkoutSchema.safeParse({
    ...validCheckout,
    delivery: { optionId },
  }).success, false);
});

test("rejects browser-supplied prices and totals", () => {
  const result = checkoutSchema.safeParse({
    ...validCheckout,
    subtotal: 1,
    items: [{ variantId, quantity: 2, price: 1, lineTotal: 2 }],
  });
  assert.equal(result.success, false);
});

test("rejects duplicate variants and quantities outside the checkout limit", () => {
  assert.equal(checkoutSchema.safeParse({
    ...validCheckout,
    items: [
      { variantId, quantity: 1 },
      { variantId, quantity: 1 },
    ],
  }).success, false);

  assert.equal(checkoutSchema.safeParse({
    ...validCheckout,
    items: [
      { variantId, quantity: 1 },
      { variantId: variantId.toUpperCase(), quantity: 1 },
    ],
  }).success, false);

  assert.equal(checkoutSchema.safeParse({
    ...validCheckout,
    items: [{ variantId, quantity: 21 }],
  }).success, false);
});
