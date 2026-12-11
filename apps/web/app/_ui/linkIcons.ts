import type { LinkIcon } from "@tsunagu/core";

/**
 * Line icons a creator can put on a plain link (ADR-222), drawn like the block icons: 24 units square,
 * ink stroke, round joins. Static strings, never built from what a creator typed.
 */
const svg = (body: string) =>
  `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0">${body}</svg>`;

export const LINK_ICON: Readonly<Record<LinkIcon, string>> = {
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  globe: svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/>'),
  video: svg('<rect x="3.5" y="6" width="17" height="12" rx="3"/><path d="M10.5 9.5v5l4.2-2.5z"/>'),
  music: svg('<path d="M9 18V6.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  chat: svg('<path d="M5 5.5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7l-4.5 3.5V16.5H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z"/>'),
  book: svg('<path d="M4 5.5c2.7-1 5.3-1 8 .8v13c-2.7-1.8-5.3-1.8-8-.8z"/><path d="M20 5.5c-2.7-1-5.3-1-8 .8v13c2.7-1.8 5.3-1.8 8-.8z"/>'),
  bag: svg('<path d="M5 8h14l-1.2 11.5H6.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'),
  mail: svg('<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M4 7l8 6 8-6"/>'),
};

export const LINK_ICON_NAME: Readonly<Record<LinkIcon, string>> = {
  link: "Link", globe: "Website", video: "Video", music: "Music", chat: "Chat", book: "Reading", bag: "Shop", mail: "Newsletter",
};
