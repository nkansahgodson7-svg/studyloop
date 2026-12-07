import { notFound } from "next/navigation";
import Gallery from "./Gallery";

/** Dev-only gallery of every generative UI component, rendered through the chat's Markdown path. */
export default function GenUiGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Gallery />;
}
