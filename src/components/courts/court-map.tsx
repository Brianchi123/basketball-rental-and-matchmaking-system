"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef } from "react";
import {
  AttributionControl,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { CROWD_LEVEL_LABELS, MAP } from "@/config/rules";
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

/** 擁擠／滿場時在標記右上角加一個小字，球多但人滿也一眼看得出來 */
const BUSY_GLYPH: Record<string, string> = { CROWDED: "擠", FULL: "滿" };

function markerIcon(court: CourtSummary, selected: boolean, dx: number) {
  const busy = court.crowd ? BUSY_GLYPH[court.crowd.level] : undefined;
  return L.divIcon({
    className: "", // 不要 Leaflet 預設的白色方塊
    html:
      `<span class="court-pin" data-selected="${selected}">` +
      `<span class="court-marker" data-color="${court.color}">${Number(court.available)}` +
      (busy ? `<span class="court-busy" data-level="${court.crowd!.level}">${busy}</span>` : "") +
      `</span>` +
      `<span class="court-label">${escapeHtml(shortLabel(court))}</span></span>`,
    iconSize: [PIN_W, PIN_H],
    // 圓心對準球場位置；同區球場左右錯開
    iconAnchor: [PIN_W / 2 - dx, 22],
  });
}

function MapClick({ onClick }: { onClick: () => void }) {
  useMapEvents({ click: onClick });
  return null;
}

function markerAlt(c: CourtSummary): string {
  const crowd = c.crowd ? `，人潮${CROWD_LEVEL_LABELS[c.crowd.level]}` : "";
  return `${c.name}：可借 ${c.available} 顆${crowd}`;
}

function FlyToSelected({ court }: { court: CourtSummary | undefined }) {
  const map = useMap();
  const last = useRef<string | null>(null);
  useEffect(() => {
    // 抽屜關閉時清掉紀錄，之後再點同一個球場仍會飛過去
    if (!court) {
      last.current = null;
      return;
    }
    if (last.current === court.code) return;
    last.current = court.code;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const zoom = Math.max(map.getZoom(), 16);
    // 手機：抽屜蓋住下半部，把球場放在上方（矮螢幕抽屜佔比更高，放更上面）；
    // 桌機：抽屜在左側，把球場往右移
    const size = map.getSize();
    const topFrac = size.y < 600 ? 0.14 : 0.22;
    const shift: [number, number] =
      size.x < 640 ? [0, size.y * (0.5 - topFrac)] : [-Math.min(240, size.x * 0.2), 0];
    const target = map.project([court.lat, court.lng], zoom).add(shift);
    map.flyTo(map.unproject(target, zoom), zoom, { animate: !reduce, duration: 0.5 });
  }, [court, map]);
  return null;
}

export default function CourtMap({
  courts,
  selected,
  onSelect,
  onMapClick,
}: {
  courts: CourtSummary[];
  selected: string | null;
  onSelect: (code: string) => void;
  /** 點地圖空白處（關閉抽屜） */
  onMapClick: () => void;
}) {
  // MapContainer 的 props 只在第一次生效：用第一次的球場位置算範圍
  const bounds = useMemo(
    () =>
      courts.length > 0
        ? L.latLngBounds(courts.map((c) => [c.lat, c.lng] as [number, number]))
        : null,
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
      // 沒有球場資料（尚未 seed）時退回預設中心，避免 Leaflet 拋出 invalid bounds
      {...(bounds
        ? { bounds, boundsOptions: { padding: [56, 56] as [number, number] } }
        : { center: [MAP.CENTER.lat, MAP.CENTER.lng] as [number, number], zoom: 15 })}
      zoomSnap={0.5}
      maxZoom={19}
      minZoom={13}
      zoomControl={false}
      className="h-full w-full"
      attributionControl={false}
    >
      {/* 放右上角：底部抽屜打開時 OSM 標示仍可見（OSM 圖磚使用規範） */}
      <AttributionControl position="topright" prefix={false} />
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
          title={markerAlt(c)}
          alt={markerAlt(c)}
          keyboard
          zIndexOffset={c.code === selected ? 1000 : 0}
          eventHandlers={{ click: () => onSelect(c.code) }}
        />
      ))}
      <FlyToSelected court={selectedCourt} />
      <MapClick onClick={onMapClick} />
    </MapContainer>
  );
}
