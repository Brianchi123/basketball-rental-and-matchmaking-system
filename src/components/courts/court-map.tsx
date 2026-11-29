"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef } from "react";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { fanOffsets, shortLabel } from "@/lib/court-pins";
import type { CourtSummary } from "@/server/services/court";

/** Leaflet 只能在瀏覽器執行：由 court-explorer 以 dynamic(..., { ssr: false }) 載入。 */

const PIN_W = 48;
const PIN_H = 62;
/** 相距這麼近的球場（同一區，例如 A1／A2 只差 20 公尺）並排顯示，不互相蓋住 */
const NEAR_METERS = 130;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function markerIcon(court: CourtSummary, selected: boolean, dx: number) {
  return L.divIcon({
    className: "", // 不要 Leaflet 預設的白色方塊
    html:
      `<span class="court-pin" data-selected="${selected}">` +
      `<span class="court-marker" data-color="${court.color}">${Number(court.available)}</span>` +
      `<span class="court-label">${escapeHtml(shortLabel(court))}</span></span>`,
    iconSize: [PIN_W, PIN_H],
    // 圓心對準球場位置；同區球場左右錯開
    iconAnchor: [PIN_W / 2 - dx, 22],
  });
}

function FlyToSelected({ court }: { court: CourtSummary | undefined }) {
  const map = useMap();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!court || last.current === court.code) return;
    last.current = court.code;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const zoom = Math.max(map.getZoom(), 16);
    // 底部抽屜會蓋住下半部：把球場放在可見區域的上半
    const target = map.project([court.lat, court.lng], zoom).add([0, map.getSize().y * 0.2]);
    map.flyTo(map.unproject(target, zoom), zoom, { animate: !reduce, duration: 0.5 });
  }, [court, map]);
  return null;
}

export default function CourtMap({
  courts,
  selected,
  onSelect,
}: {
  courts: CourtSummary[];
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  // MapContainer 的 props 只在第一次生效：用第一次的球場位置算範圍
  const bounds = useMemo(
    () => L.latLngBounds(courts.map((c) => [c.lat, c.lng] as [number, number])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const selectedCourt = courts.find((c) => c.code === selected);
  // 球場位置不會變，只依第一次資料計算
  const offsets = useMemo(
    () => fanOffsets(courts, NEAR_METERS, PIN_W + 2),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <MapContainer
      bounds={bounds}
      boundsOptions={{ padding: [56, 56] }}
      zoomSnap={0.5}
      maxZoom={19}
      minZoom={13}
      zoomControl={false}
      className="h-full w-full"
      attributionControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 貢獻者'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {courts.map((c) => (
        <Marker
          key={c.code}
          position={[c.lat, c.lng]}
          icon={markerIcon(c, c.code === selected, offsets[c.code] ?? 0)}
          title={`${c.code} ${c.name}：可借 ${c.available} 顆`}
          alt={`${c.code} ${c.name}：可借 ${c.available} 顆`}
          keyboard
          zIndexOffset={c.code === selected ? 1000 : 0}
          eventHandlers={{ click: () => onSelect(c.code) }}
        />
      ))}
      <FlyToSelected court={selectedCourt} />
    </MapContainer>
  );
}
