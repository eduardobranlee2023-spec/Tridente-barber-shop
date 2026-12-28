import { NextResponse } from "next/server";
import { z } from "zod";
import { checkoutSchema } from "@/lib/checkout-schema";
import { createServiceSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const checkoutErrors: Record<string, { status: number; message: string }> = {
  INVALID_ITEMS: { status: 400, message: "El carrito no es válido." },
  INVALID_CUSTOMER: { status: 400, message: "Completá tu nombre y teléfono." },
  INVALID_QUANTITY: { status: 400, message: "Una cantidad solicitada no es válida." },
  PRODUCT_UNAVAILABLE: { status: 409, message: "Un producto ya no está disponible." },
  INSUFFICIENT_STOCK: { status: 409, message: "No hay stock suficiente para una variante del carrito." },
  DELIVERY_UNAVAILABLE: { status: 400, message: "La opción de entrega ya no está disponible." },
  ADDRESS_REQUIRED: { status: 400, message: "Completá la dirección, localidad y provincia para el envío a domicilio." },
  PAYMENT_UNAVAILABLE: { status: 400, message: "El medio de pago ya no está disponible." },
};

const MAX_CHECKOUT_BYTES = 24 * 1024;
const orderResultSchema = z.object({
  id: z.uuid(),
  status: z.literal("PENDING_VERIFICATION"),
  subtotal: z.number().int().nonnegative(),
  shipping_cost: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
}).strict();

async function notifyArabianAdmin(order: {
  id: string;
  orderNumber: string;
  customerName: string;
  total: number;
}) {
  const webhookUrl = process.env.ARABIAN_ORDER_WEBHOOK_URL;
  const webhookSecret = process.env.ARABIAN_ORDER_WEBHOOK_SECRET;
  if (!webhookUrl || !webhookSecret) {
    console.error("Arabian order notification is not configured in Tridente.");
    return;
  }

  try {
    const url = new URL(webhookUrl);
    if (url.protocol !== "https:" && process.env.NODE_ENV === "production") {
      console.error("Arabian order notification URL must use HTTPS in production.");
      return;
    }
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${webhookSecret}`,
      },
      body: JSON.stringify({
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        total: order.total,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error(`Arabian order notification failed (HTTP ${response.status}).`);
    }
  } catch (error) {
    console.error("Arabian order notification request failed:", error);
  }
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "El pedido debe enviarse como JSON." }, { status: 415 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_CHECKOUT_BYTES) {
    return NextResponse.json({ error: "El pedido excede el tamaño permitido." }, { status: 413 });
  }

  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) {
      return NextResponse.json({ error: "El contenido del pedido está vacío." }, { status: 400 });
    }
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_CHECKOUT_BYTES) {
        await reader.cancel();
        return NextResponse.json({ error: "El pedido excede el tamaño permitido." }, { status: 413 });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "El contenido enviado no es JSON válido." }, { status: 400 });
    }
    throw error;
  }

  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Revisá los datos del cliente, la entrega y los artículos del carrito." },
      { status: 400 },
    );
  }

  const supabase = createServiceSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "El checkout todavía no está configurado para recibir pedidos." },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.rpc("create_tridente_order", {
    p_checkout: parsed.data,
  });

  if (error) {
    if (error.message.toLowerCase().includes("legacy api keys are disabled")) {
      return NextResponse.json(
        { error: "El servidor de Tridente usa una clave Supabase antigua. Configurá SUPABASE_SECRET_KEY con una clave sb_secret_." },
        { status: 503 },
      );
    }
    const knownError = checkoutErrors[error.message];
    if (!knownError) {
      console.error("Order creation failed:", error.code);
      return NextResponse.json(
        { error: "No se pudo crear el pedido. No se realizó ningún cobro; intentá nuevamente." },
        { status: 500 },
      );
    }
    return NextResponse.json({ error: knownError.message }, { status: knownError.status });
  }

  const order = orderResultSchema.safeParse(data);
  if (!order.success) {
    console.error("Order creation returned an invalid result.");
    return NextResponse.json(
      { error: "No se pudo confirmar el resultado del pedido. Contactá a Tridente antes de volver a intentarlo." },
      { status: 500 },
    );
  }

  const { data: orderReference, error: orderReferenceError } = await supabase
    .from("orders")
    .select("order_number")
    .eq("id", order.data.id)
    .maybeSingle();
  let orderNumber = order.data.id.slice(0, 8).toUpperCase();
  if (orderReferenceError) {
    console.error("Could not load Tridente order number for notification:", orderReferenceError.code);
  } else if (orderReference && Number.isSafeInteger(Number(orderReference.order_number))) {
    orderNumber = String(orderReference.order_number);
  }

  await notifyArabianAdmin({
    id: order.data.id,
    orderNumber,
    customerName: parsed.data.customer.name,
    total: order.data.total,
  });

  return NextResponse.json({ order: order.data }, { status: 201 });
}
