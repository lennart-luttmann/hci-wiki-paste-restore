/**
 * Firefox-only: strips the guard out of js.php before it reaches the page.
 * Best effort — cached responses never reach webRequest. See AGENTS.md.
 */
const JS_BUNDLE = "https://wiki.hci.uni-hannover.de/lib/exe/js.php*";

// The guard as emitted by the wiki's plugin (minified onto one line):
//   (function(){const blockedNamespace='teaching:w26:gmci';const allowedUsers=[...];...})();
const GUARD = /\(function\(\)\{const blockedNamespace[\s\S]*?\}\)\(\);/;

browser.webRequest.onBeforeRequest.addListener(
    (details) => {
        const filter = browser.webRequest.filterResponseData(details.requestId);
        const decoder = new TextDecoder("utf-8");
        const encoder = new TextEncoder();
        let body = "";

        filter.ondata = (event) => {
            body += decoder.decode(event.data, { stream: true });
        };

        filter.onstop = () => {
            const stripped = body.replace(GUARD, "");
            if (stripped === body) {
                console.warn(
                    "[hci-wiki-paste-restore] anti-paste guard not found in js.php; bundle format changed?",
                );
            }
            filter.write(encoder.encode(stripped));
            filter.close();
        };

        filter.onerror = () => {
            console.warn(
                "[hci-wiki-paste-restore] response filter failed:",
                filter.error,
            );
        };

        return {};
    },
    { urls: [JS_BUNDLE], types: ["script"] },
    ["blocking"],
);
