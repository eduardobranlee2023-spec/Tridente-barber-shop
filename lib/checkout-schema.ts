import { z } from "zod";

const nonEmptyText = (max: number) => z.string().trim().min(1).max(max);

export const checkoutSchema = z
  .object({
    customer: z.object({
      name: nonEmptyText(120),
      dni: z.string().trim().max(30).optional().or(z.literal("")),
      phone: nonEmptyText(40),
      email: z.email().max(254).optional().or(z.literal("")),
    }).strict(),
    delivery: z.object({
      optionId: z.uuid(),
      address: z.object({
        line1: z.string().trim().max(180).optional(),
        line2: z.string().trim().max(100).optional(),
        city: z.string().trim().max(100).optional(),
        province: z.string().trim().max(100).optional(),
        postalCode: z.string().trim().max(20).optional(),
      }).strict().optional(),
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
  .strict()
  .superRefine((checkout, context) => {
    if (checkout.delivery.address?.line1?.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["delivery", "address", "line1"],
        message: "Ingresá una dirección válida.",
      });
    }
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;
