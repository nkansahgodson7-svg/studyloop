"use client";

import { Renderer } from "@openuidev/react-lang";
import { openuiLibrary } from "@/lib/openui-library";

/** Renders a fenced `openui` block; unknown or malformed output degrades to nothing visible rather than crashing the message. */
export default function OpenUiBlock({ code, streaming }: { code: string; streaming: boolean }) {
  return (
    <div className="oui">
      <Renderer response={code} library={openuiLibrary} isStreaming={streaming} />
    </div>
  );
}
