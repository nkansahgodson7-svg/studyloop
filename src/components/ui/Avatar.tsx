import { useId } from "react";
import type { AvatarSpec, HairStyle } from "@/lib/avatars";

// Hair is drawn in two layers: `back` sits behind the shoulders, `front` over the forehead.
const FRINGE = "M28 48C22 20 78 20 72 48C70 36 60 28 50 27C40 28 30 36 28 48Z";
const HAIR: Record<HairStyle, { back?: string; front: string }> = {
  quiff: { front: "M28 44C24 24 38 14 52 17C66 15 78 26 72 44C70 36 64 32 56 31C46 34 36 32 28 44Z" },
  side: { front: "M28 46C24 22 42 14 58 18C72 20 78 32 72 46C68 36 60 30 46 31C38 33 32 38 28 46Z" },
  curly: {
    front:
      "M26 42a8 8 0 1 1 8-12a9 9 0 0 1 10-8a9 9 0 0 1 12 0a9 9 0 0 1 10 8a8 8 0 1 1 8 12C68 34 32 34 26 42Z"
  },
  buzz: { front: "M29 42C26 24 40 18 50 18C60 18 74 24 71 42C66 32 34 32 29 42Z" },
  long: { back: "M24 48C20 14 80 14 76 48L80 92L20 92Z", front: FRINGE },
  bob: { back: "M25 52C20 16 80 16 75 52L74 63L26 63Z", front: FRINGE },
  bun: { back: "M42 16a8 8 0 1 1 16 0a8 8 0 1 1-16 0Z", front: FRINGE },
  pony: { back: "M68 32C90 34 92 62 80 72C80 56 76 46 68 44Z", front: FRINGE }
};

/** An original 3D-style cartoon face; the soft gradients on top give it depth. */
export function Avatar({ spec, className }: { spec: AvatarSpec; className?: string }) {
  const uid = useId().replace(/:/g, "");
  const hair = HAIR[spec.style];
  const female = spec.gender === "female";
  return (
    <svg className={className} viewBox="8 8 84 84" role="img" aria-label={`${spec.gender} cartoon avatar`}>
      <defs>
        <radialGradient id={`h${uid}`} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity=".3" />
          <stop offset=".6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".16" />
        </radialGradient>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset="1" stopColor="#000" stopOpacity=".22" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" fill={spec.bg} />
      <circle cx="30" cy="22" r="30" fill="#fff" opacity=".18" />
      {hair.back ? <path d={hair.back} fill={spec.hair} /> : null}
      {spec.style === "bun" ? <circle cx="50" cy="19" r="8" fill={spec.hair} /> : null}
      <path d="M12 102C12 82 28 73 50 73C72 73 88 82 88 102Z" fill={spec.outfit} />
      <path d="M12 102C12 82 28 73 50 73C72 73 88 82 88 102Z" fill={`url(#b${uid})`} />
      <rect x="42" y="60" width="16" height="18" rx="6" fill={spec.skin} />
      <rect x="42" y="60" width="16" height="18" rx="6" fill="#000" opacity=".1" />
      <path d="M40 73Q50 86 60 73Z" fill={spec.skin} />
      <circle cx="29" cy="49" r="4.2" fill={spec.skin} />
      <circle cx="71" cy="49" r="4.2" fill={spec.skin} />
      <ellipse cx="50" cy="46" rx="21" ry="24" fill={spec.skin} />
      <ellipse cx="50" cy="46" rx="21" ry="24" fill={`url(#h${uid})`} />
      {female ? (
        <>
          <circle cx="35" cy="57" r="4.5" fill="#ff7d96" opacity=".35" />
          <circle cx="65" cy="57" r="4.5" fill="#ff7d96" opacity=".35" />
        </>
      ) : null}
      {[41, 59].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="48" rx="5.2" ry="5.8" fill="#fff" />
          <circle cx={x} cy="48.6" r="3.5" fill="#4a2c1a" />
          <circle cx={x} cy="48.6" r="1.8" fill="#120b08" />
          <circle cx={x + 1.2} cy="47" r="1.1" fill="#fff" />
        </g>
      ))}
      <path
        d="M35 40Q41 37 46 40M54 40Q59 37 65 40"
        stroke={spec.hair}
        strokeWidth={female ? 1.6 : 2.4}
        strokeLinecap="round"
        fill="none"
      />
      {spec.glasses ? (
        <g stroke="#222" strokeWidth="1.5" fill="none">
          <circle cx="41" cy="48" r="7.5" />
          <circle cx="59" cy="48" r="7.5" />
          <path d="M48.5 47.5h3" />
        </g>
      ) : null}
      <path d="M48.5 53Q50 57 52 54" stroke="#000" strokeOpacity=".28" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <path d="M43 62Q50 68.5 57 62" stroke="#7a3b2e" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d={hair.front} fill={spec.hair} />
      <path d={hair.front} fill={`url(#h${uid})`} />
    </svg>
  );
}
