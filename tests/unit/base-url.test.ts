import type { NetworkInterfaceInfo } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getBaseUrl } from "@/lib/env";
import { detectLanIPv4 } from "@/lib/lan";

function v4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    family: "IPv4",
    internal,
    netmask: "255.255.255.0",
    mac: "00:00:00:00:00:00",
    cidr: null,
  };
}

describe("detectLanIPv4", () => {
  it("優先回傳私有網段，排除 loopback 與虛擬網卡", () => {
    expect(
      detectLanIPv4({
        lo0: [v4("127.0.0.1", true)],
        utun3: [v4("10.8.0.2")],
        en5: [v4("100.64.1.2")],
        en0: [v4("192.168.0.180")],
      }),
    ).toBe("192.168.0.180");
  });

  it("沒有私有網段時退回第一個外部 IPv4；完全沒有則為 null", () => {
    expect(detectLanIPv4({ en0: [v4("100.64.1.2")] })).toBe("100.64.1.2");
    expect(detectLanIPv4({ lo0: [v4("127.0.0.1", true)] })).toBeNull();
  });
});

describe("getBaseUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("明確設定的 BASE_URL 原樣使用（去掉結尾斜線）", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3100/");
    expect(getBaseUrl()).toBe("http://localhost:3100");
  });

  it("BASE_URL=auto 時使用區網 IP 與 PORT", () => {
    vi.stubEnv("BASE_URL", "auto");
    vi.stubEnv("PORT", "4000");
    expect(getBaseUrl()).toMatch(/^http:\/\/[^/]+:4000$/);
    expect(getBaseUrl()).not.toContain("auto");
  });
});
