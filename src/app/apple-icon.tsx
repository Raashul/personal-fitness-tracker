import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// iOS rounds the corners itself, so the icon is full-bleed.
export default function AppleIcon() {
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
        }}
      >
        <svg width="132" height="132" viewBox="0 0 512 512">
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
