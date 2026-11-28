import { defineConfig } from "spacefast/config";

export default defineConfig({
  "name": "FALL VIDEO STUDIO",
  "runtime": {
    "kind": "zero",
    "server": "server/index.ts",
    "client": "client/index.tsx"
  }
});
