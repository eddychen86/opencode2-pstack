// This checkout under its own ID. OpenCode refuses two plugins with one ID, and the global config may already load the released version.
import plugin from "../../src/index.ts";

export default { ...plugin, id: "opencode2-pstack-local" };
