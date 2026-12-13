import type { PopupBrowser } from "@fcast/extension-core";
import { mountPopup } from "@fcast/extension-ui";

declare const chrome: PopupBrowser;

const root = document.querySelector<HTMLElement>("#popup");
if (root) mountPopup(root, chrome);
