"use client";

import Markdown from "@/components/chat/Markdown";
import { GENUI_FIXTURES } from "@/components/genui/fixtures";

export default function Gallery() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "24px 16px 80px" }}>
      <h1 style={{ fontSize: 22, marginBottom: 8 }}>Generative UI gallery</h1>
      {GENUI_FIXTURES.map((fixture) => (
        <section key={fixture.name} data-fixture={fixture.name} style={{ marginTop: 28 }}>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>{fixture.name}</p>
          <Markdown text={"```ui\n" + JSON.stringify(fixture.spec) + "\n```"} />
        </section>
      ))}
    </main>
  );
}
