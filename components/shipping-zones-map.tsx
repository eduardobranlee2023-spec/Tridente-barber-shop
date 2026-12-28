"use client";

import { divIcon } from "leaflet";
import { MapContainer, Marker, TileLayer, Tooltip } from "react-leaflet";
import type { ShippingZone } from "@/lib/types";

function zoneLabel(zone: ShippingZone) {
  return zone.municipality ? `${zone.locality || zone.name} · ${zone.municipality}` : zone.name;
}

export default function ShippingZonesMap({
  zones,
  selectedZoneId,
  onSelect,
}: {
  zones: ShippingZone[];
  selectedZoneId: string;
  onSelect: (zoneId: string) => void;
}) {
  const mappedZones = zones.filter(
    (zone) => zone.latitude !== null && zone.longitude !== null,
  );
  const positions = mappedZones.map((zone) => [zone.latitude!, zone.longitude!] as [number, number]);
  const bounds = positions.length > 1 ? positions : undefined;

  return (
    <div className="shipping-map" aria-label="Mapa de zonas de envío">
      <MapContainer
        center={positions[0] ?? [-34.75, -58.45]}
        zoom={positions.length ? 9 : 10}
        bounds={bounds}
        boundsOptions={{ padding: [24, 24] }}
        scrollWheelZoom={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {mappedZones.map((zone) => {
          const selected = zone.id === selectedZoneId;
          const icon = divIcon({
            className: selected ? "shipping-map-pin is-selected" : "shipping-map-pin",
            html: "<span></span>",
            iconSize: selected ? [20, 20] : [16, 16],
            iconAnchor: selected ? [10, 10] : [8, 8],
          });
          return (
            <Marker
              key={zone.id}
              position={[zone.latitude!, zone.longitude!]}
              icon={icon}
              eventHandlers={{ click: () => onSelect(zone.id) }}
            >
              <Tooltip>{zoneLabel(zone)}</Tooltip>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}
