import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tridente Shop | Monte Grande",
  description: "Tienda independiente de Tridente Shop. Catálogo y disponibilidad actualizados por la tienda.",
  icons: { icon: "https://i.ibb.co/TxQs0znW/image.png" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
