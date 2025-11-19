// Embedded HTML content for compiled builds
// These files are read at compile time and bundled into the binary

import statusHtmlFile from "../public/status.html" with { type: "text" };
import nodeHtmlFile from "../public/node.html" with { type: "text" };
import arkivDashboardHtmlFile from "../public/arkiv-dashboard.html" with { type: "text" };
import agentDetailHtmlFile from "../public/agent-built.html" with { type: "text" };
import serviceWorkerFile from "../public/sw.js" with { type: "text" };
import manifestFile from "../public/manifest.webmanifest" with { type: "text" };
import iconFile from "../public/icon.svg" with { type: "text" };
import arkivDashboardJsFile from "../public/assets/arkiv-dashboard.js" with { type: "text" };

export const STATUS_HTML = statusHtmlFile;
export const NODE_HTML = nodeHtmlFile;
export const ARKIV_DASHBOARD_HTML = arkivDashboardHtmlFile;
export const AGENT_DETAIL_HTML = agentDetailHtmlFile;
export const SERVICE_WORKER_JS = serviceWorkerFile;
export const MANIFEST_JSON = manifestFile;
export const ICON_SVG = iconFile;
export const ARKIV_DASHBOARD_JS = arkivDashboardJsFile;
