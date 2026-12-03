import React from "react";

export function PixelBow({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="26"
      height="16"
      viewBox="0 0 13 8"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {/* Cocoa-plum outline */}
      <path
        fill="#7a4256"
        d="M1 1h3v1h1v1h3V2h1V1h3v4h-2v1h-1v1H8V6H5v1H4V6H3V5H1V1zm1 1v2h2V2H2zm7 0v2h2V2H9zM5 3v2h3V3H5z"
      />
      {/* Soft strawberry ribbon fill */}
      <path fill="#f9a7c2" d="M2 2h2v2H2V2zm7 0h2v2H9V2zM5 3h3v2H5V3z" />
      {/* Cream pixel highlights */}
      <path fill="#fff3f7" d="M2 2h1v1H2V2zm7 0h1v1H9V2zM6 3h1v1H6V3z" />
      {/* Ribbon tails */}
      <path fill="#7a4256" d="M3 5h2v2H3V5zm5 0h2v2H8V5z" />
      <path fill="#f58eb0" d="M4 5h1v1H4V5zm4 0h1v1H8V5z" />
    </svg>
  );
}

export function PixelHeart({ className, size = 12 }: { className?: string; size?: number }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 9 8"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        fill="#7a4256"
        d="M1 0h2v1h1v1h1V1h1V0h2v1h1v3H8v1H7v1H6v1H5v1H4V7H3V6H2V5H1V4H0V1h1V0z"
      />
      <path
        fill="#f7a0bc"
        d="M1 1h2v1h1v1h1V2h1V1h2v3H7v1H6v1H5v1H4V6H3V5H2V4H1V1z"
      />
      <path fill="#fff3f7" d="M2 2h1v1H2V2z" />
    </svg>
  );
}

export function PixelStar({ className, size = 14 }: { className?: string; size?: number }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 9 9"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path
        fill="#7a4256"
        d="M4 0h1v2h1v1h3v1H7v1H6v1h1v3H5V7H4v2H2V6h1V5H2V4H0V3h3V2h1V0z"
      />
      <path
        fill="#fae07d"
        d="M4 1h1v2h2v1H6v2h1v2H5V6H4v2H2V6h1V4H2V3h2V1z"
      />
      <path fill="#fff9db" d="M4 2h1v2H4V2z" />
    </svg>
  );
}

/* Lab Log (研究手账) — Coral Clipboard Clip & Red Rubber Stamp */
export function LabClip({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="56"
      height="18"
      viewBox="0 0 56 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M20 7C20 3.5 23 1.5 28 1.5C33 1.5 36 3.5 36 7"
        stroke="#23201c"
        strokeWidth="2.2"
        fill="#e95f56"
      />
      <rect
        x="4"
        y="6"
        width="48"
        height="10.5"
        rx="2.5"
        fill="#e95f56"
        stroke="#23201c"
        strokeWidth="2.2"
      />
      <circle cx="28" cy="5.5" r="2" fill="#fffef9" stroke="#23201c" strokeWidth="1.5" />
      <line x1="12" y1="11" x2="44" y2="11" stroke="#f79c95" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function LabStamp({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="44"
      height="44"
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="22" cy="22" r="19" stroke="#df4d45" strokeWidth="2" strokeDasharray="3 2" />
      <circle cx="22" cy="22" r="14.5" stroke="#df4d45" strokeWidth="1.5" />
      <text
        x="22"
        y="20"
        textAnchor="middle"
        fill="#df4d45"
        fontSize="7"
        fontWeight="800"
        fontFamily="ui-monospace, Menlo, monospace"
      >
        LAB
      </text>
      <text
        x="22"
        y="28"
        textAnchor="middle"
        fill="#df4d45"
        fontSize="6.5"
        fontWeight="700"
        fontFamily="ui-monospace, Menlo, monospace"
      >
        LOG
      </text>
    </svg>
  );
}

/* Zine Doodle (手绘小怪) — Playful Hand-Drawn Red Horned Lil Dude */
export function DoodleMascot({ className, size = 34 }: { className?: string; size?: number }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 29C7.5 23 8 18 9 14L7.5 6.5L13.5 11.5C15.5 10.8 20.5 10.8 22.5 11.5L28.5 6.5L27 14C28 18 28.5 23 28 29C28 31 24 31.5 23.5 28.5H12.5C12 31.5 8 31 8 29Z"
        fill="#df3b24"
        stroke="#1e1c1a"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <ellipse cx="18" cy="18.5" rx="6.8" ry="4.6" fill="#f7c4a5" stroke="#1e1c1a" strokeWidth="2" />
      <circle cx="15.2" cy="18.2" r="1.3" fill="#1e1c1a" />
      <circle cx="20.8" cy="18.2" r="1.3" fill="#1e1c1a" />
      <path d="M16.8 20.6H19.2" stroke="#1e1c1a" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
