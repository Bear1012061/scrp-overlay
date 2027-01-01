/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The SCRP apps' icons: a gradient tile and one line drawing each. Used by
   the phone's home screen and the notifications in the corner. */
const ICONS = {
  order: { bg: ['#ffb547', '#f08a1c'], d: 'M4 4h2l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h7.6a1.5 1.5 0 0 0 1.5-1.2L20 8H7 M10 20h.01 M17 20h.01' },
  civops: { bg: ['#ffb547', '#f08a1c'], d: 'M6 8h12l-1 12H7z M9 8V7a3 3 0 0 1 6 0v1' },
  orders: { bg: ['#6f9cff', '#3d63d6'], d: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21z M10 8h4 M10 12h4 M10 16h2' },
  call: { bg: ['#ff6b6b', '#d62839'], d: 'M5 4h3.5l2 5-2.5 1.6a11 11 0 0 0 5.4 5.4L15 13.5l5 2V19a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z' },
  tips: { bg: ['#ffd75e', '#f2a91c'], d: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.6 10.8c.6.5.9 1.3.9 2.2h5.4c0-.9.3-1.7.9-2.2A6 6 0 0 0 12 3z' },
  warrants: { bg: ['#9a72ff', '#6a3fd8'], d: 'M14 3H6v18h12V7z M14 3v4h4 M9 12h6 M9 16h6' },
  cases: { bg: ['#4cc9f0', '#1985c4'], d: 'M3 7h6l2 2h10v10H3z' },
  citations: { bg: ['#4ade9b', '#13985f'], d: 'M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z M14 6v12' },
  vehicles: { bg: ['#7d8ca3', '#3b475a'], d: 'M4 16l1.6-5h12.8L20 16v3H4z M6.5 11 8 7h8l1.5 4 M7 19v1.5 M17 19v1.5' },
  firearms: { bg: ['#ff8a4c', '#cf4a12'], d: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 2v5 M12 17v5 M2 12h5 M17 12h5' },
  update: { bg: ['#6f9cff', '#0b2343'], d: 'M12 4v11 M7 10l5 5 5-5 M5 20h14' },
  work: { bg: ['#6b7280', '#2f3742'], d: 'M3 6h18v12H3z M6 9h12v6H6z' },
  profile: { bg: ['#b5bcc6', '#5d6672'], d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0' },
  chats: { bg: ['#5ee08a', '#1f9d55'], d: 'M4 5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M18 9h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1v2l-3-2h-4' },
};
