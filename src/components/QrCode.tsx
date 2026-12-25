import { useMemo } from "react";
import qrcode from "qrcode-generator";

/** A QR code drawn as SVG (one path, scales cleanly). */
export function QrCode({ value, size = 160, label }: { value: string; size?: number; label: string }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n, d };
  }, [value]);
  const box = n + 8; // 4-module quiet zone on each side
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${box} ${box}`} shapeRendering="crispEdges" className="rounded-lg bg-white">
      <rect width={box} height={box} fill="#fff" />
      <path d={d} fill="#0f172a" />
    </svg>
  );
}
