import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0E0F11",
          borderRadius: 14,
        }}
      >
        <svg width="52" height="52" viewBox="0 0 512 512">
          <path
            d="M352 168a128 128 0 1 0 0 176"
            fill="none"
            stroke="#D4F25C"
            strokeWidth="56"
            strokeLinecap="round"
          />
        </svg>
      </div>
    ),
    size,
  );
}
