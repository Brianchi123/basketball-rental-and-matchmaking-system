import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";

type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

/** 私有區網 IPv4（192.168.x.x、10.x.x.x、172.16–31.x.x）。 */
function isPrivateIPv4(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * 找出本機的區網 IPv4，讓手機掃 Kiosk QR 時連得到筆電。
 * 優先私有網段（Wi‑Fi／熱點），排除 loopback 與虛擬網卡；找不到回傳 null。
 */
export function detectLanIPv4(interfaces: Interfaces = networkInterfaces()): string | null {
  const candidates: string[] = [];
  for (const [name, infos] of Object.entries(interfaces)) {
    if (!infos || /^(lo|utun|awdl|llw|bridge|docker|veth|vmnet|vboxnet)/i.test(name)) continue;
    for (const info of infos) {
      if (info.family === "IPv4" && !info.internal) candidates.push(info.address);
    }
  }
  return candidates.find(isPrivateIPv4) ?? candidates[0] ?? null;
}
