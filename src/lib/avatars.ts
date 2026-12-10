export type HairStyle = "quiff" | "side" | "curly" | "buzz" | "long" | "bob" | "bun" | "pony";

export interface AvatarSpec {
  id: string;
  gender: "male" | "female";
  skin: string;
  hair: string;
  style: HairStyle;
  outfit: string;
  bg: string;
  glasses?: boolean;
}

export const AVATARS: AvatarSpec[] = [
  { id: "m1", gender: "male", skin: "#f3c9a5", hair: "#5a3a22", style: "quiff", outfit: "#f2b705", bg: "#ffd95a" },
  { id: "m2", gender: "male", skin: "#e8b48a", hair: "#2a2a30", style: "side", outfit: "#8a9a8f", bg: "#6cc3cf" },
  { id: "m3", gender: "male", skin: "#8d5a3c", hair: "#16120f", style: "curly", outfit: "#2f6f66", bg: "#ff8a3d" },
  { id: "m4", gender: "male", skin: "#c68a62", hair: "#1c1410", style: "buzz", outfit: "#3b4fc4", bg: "#f7b2a8", glasses: true },
  { id: "m5", gender: "male", skin: "#5b3a29", hair: "#0f0c0b", style: "side", outfit: "#d9d4c7", bg: "#7fcf9a" },
  { id: "m6", gender: "male", skin: "#f6d3b8", hair: "#b5662a", style: "quiff", outfit: "#c42f25", bg: "#a99be8" },
  { id: "f1", gender: "female", skin: "#f5cfae", hair: "#2a1d1a", style: "long", outfit: "#f6e3ea", bg: "#ff9fb2" },
  { id: "f2", gender: "female", skin: "#c98f68", hair: "#1b1311", style: "bun", outfit: "#e0a43a", bg: "#8fd0c4" },
  { id: "f3", gender: "female", skin: "#7a4a32", hair: "#120d0c", style: "curly", outfit: "#d94f7a", bg: "#ffd36e" },
  { id: "f4", gender: "female", skin: "#eec0a0", hair: "#c28a3c", style: "bob", outfit: "#4a6fd8", bg: "#f4a6c0" },
  { id: "f5", gender: "female", skin: "#6a4130", hair: "#17110f", style: "pony", outfit: "#35a077", bg: "#b7a8f0" },
  { id: "f6", gender: "female", skin: "#fad9c1", hair: "#7a2e22", style: "long", outfit: "#2b3a5a", bg: "#ffb68a", glasses: true }
];

export function avatarById(id: string | null | undefined, fallbackSeed = 0): AvatarSpec {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[Math.abs(fallbackSeed) % AVATARS.length]!;
}
