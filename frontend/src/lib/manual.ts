import type { BundledManual } from "@/fog-ui/fog/manual";

/**
 * Stream's manual (the repo's manual/), bundled for help when Stream
 * doesn't run on fog: fog-ui's help sheet reads it in the browser. On fog
 * the sheet reads from fog instead, with fog's reference beside it. Each
 * page is a chunk of its own, loaded when help opens.
 */
export const manual: BundledManual = import.meta.glob<string>("../../../manual/**/*.md", { query: "?raw", import: "default" });
