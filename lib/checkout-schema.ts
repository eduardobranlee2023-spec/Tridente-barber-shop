import { z } from "zod";

const nonEmptyText = (max: number) => z.string().trim().min(1).max(max);

export const checkoutSchema = z
  .object({
    customer: z.object({
      name: nonEmptyText(120),
      dni: nonEmptyText(30),
      phone: nonEmptyText(40),
      email: z.email().max(254),
    }).strict(),
    delivery: z.object({
      optionId: z.uuid(),
      address: z.object({
        line1: nonEmptyText(180),
        line2: z.string().trim().max(100).optional(),
        city: nonEmptyText(100),
        province: nonEmptyText(100),
        postalCode: z.string().trim().max(20).optional(),
      }).strict(),
    }).strict(),
    paymentMethod: nonEmptyText(60),
    items: z.array(z.object({
      variantId: z.uuid(),
      quantity: z.number().int().min(1).max(20),
    }).strict()).min(1).max(50).refine(
      (items) => new Set(items.map((item) => item.variantId.toLowerCase())).size === items.length,
      "Cada variante puede aparecer una sola vez.",
    ),
  })
  .strict();

export type CheckoutInput = z.infer<typeof checkoutSchema>;
