import { getJson } from "./api";
import type { ChatSourceRef } from "./chat";

export type ArtifactKind = "guide" | "notes" | "sheet" | "table";

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  guide: "Study guide",
  notes: "Notes",
  sheet: "Cheat sheet",
  table: "Comparison table"
};

/** Icon per kind, from the shared icon set. */
export const ARTIFACT_KIND_ICONS: Record<ArtifactKind, string> = {
  guide: "library",
  notes: "doc",
  sheet: "layers",
  table: "text"
};

export interface Artifact {
  id: number;
  notebookId: number;
  conversationId: number | null;
  kind: ArtifactKind;
  title: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactSummary extends Artifact {
  preview: string;
}

export interface ArtifactVersion {
  version: number;
  content: string;
  sources: ChatSourceRef[];
  status: "complete" | "stopped";
  createdAt: string;
}

export interface ArtifactDetail {
  artifact: Artifact;
  version: ArtifactVersion;
  versions: Array<{ version: number; status: "complete" | "stopped"; createdAt: string }>;
}

export function loadArtifacts(notebookId: number): Promise<ArtifactSummary[]> {
  return getJson<ArtifactSummary[]>(`/api/notebooks/${notebookId}/artifacts`);
}

export function loadArtifact(id: number, version?: number): Promise<ArtifactDetail> {
  const query = version != null ? `?version=${version}` : "";
  return getJson<ArtifactDetail>(`/api/artifacts/${id}${query}`);
}

export function renameArtifact(id: number, title: string): Promise<Artifact> {
  return getJson<Artifact>(`/api/artifacts/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title })
  });
}

export function deleteArtifact(id: number): Promise<{ deleted: boolean }> {
  return getJson<{ deleted: boolean }>(`/api/artifacts/${id}`, { method: "DELETE" });
}

/** Plain-text preview of Markdown: no heading marks, emphasis or maths delimiters. */
export function plainPreview(markdown: string, max = 160): string {
  const flat = markdown
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\\[()[\]]|\$\$?/g, "")
    .replace(/^\s*>\s?/gm, "").replace(/[*_`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Saves the Markdown as a .md file named after the artifact. */
export function downloadMarkdown(title: string, content: string): void {
  const name = title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "notes";
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
