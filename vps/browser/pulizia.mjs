import { rmSync } from "node:fs";
export default () => rmSync(new URL("../.copertura/", import.meta.url), { recursive: true, force: true });
