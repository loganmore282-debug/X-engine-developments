'use strict';
(function () {
  // Anti-copy (like Snack): no text selection, no long-press menu / "tap to search", no drag-saving of pictures, no copy, no view-source / save shortcuts.
  // Typing fields stay normal. The booking code is copied by its own Copy button (clipboard API), which this does not block.
  (function () {
    document.documentElement.classList.add('nc');
    const inForm = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable === true);
    document.addEventListener('contextmenu', e => { if (!inForm(e.target)) e.preventDefault(); }, true);
    ['selectstart', 'copy', 'cut', 'dragstart'].forEach(n => document.addEventListener(n, e => { if (!inForm(e.target)) e.preventDefault(); }, true));
    document.addEventListener('keydown', e => { const k = (e.key || '').toLowerCase(); if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && (k === 'i' || k === 'j' || k === 'c')) || ((e.ctrlKey || e.metaKey) && (k === 'u' || k === 's' || k === 'p'))) { e.preventDefault(); e.stopPropagation(); } }, true);
    document.addEventListener('selectionchange', () => { const s = window.getSelection && window.getSelection(); if (s && !s.isCollapsed && !inForm(document.activeElement)) s.removeAllRanges(); });
  })();
  const I={bell:'<path d="M12 2.8a6.2 6.2 0 00-6.2 6.2v3.2c0 1.6-.6 3-1.7 4.1a.7.7 0 00.5 1.2h14.8a.7.7 0 00.5-1.2c-1.1-1.1-1.7-2.5-1.7-4.1V9A6.2 6.2 0 0012 2.8z"/><path d="M10 19.7a2.2 2.2 0 004 0"/>',phone:'<rect x="5.5" y="2.5" width="13" height="19" rx="3.2"/><path d="M12 6.6v6.6M8.8 10.2l3.2 3.2 3.2-3.2M10 17.6h4"/>',help:'<circle cx="12" cy="12" r="9.3"/><path d="M9.2 9.6a2.9 2.9 0 015.6.9c0 1.9-2.8 2.3-2.8 4.1"/><path d="M12 17.3h.01"/>',faq:'<circle cx="12" cy="12" r="9.3"/><path d="M9.2 9.6a2.9 2.9 0 015.6.9c0 1.9-2.8 2.3-2.8 4.1"/><path d="M12 17.3h.01"/>',info:'<circle cx="12" cy="12" r="9.3"/><path d="M12 11v5.4"/><path d="M12 7.7h.01"/>',book:'<path d="M6.5 3h11A1.5 1.5 0 0119 4.5v15a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 19.5v-15A1.5 1.5 0 016.5 3z"/><path d="M9 3v18M12.5 8h3M12.5 11.8h3"/>',doc:'<path d="M6.5 3H14l5 5v11.5a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 19.5v-15A1.5 1.5 0 016.5 3z"/><path d="M14 3v4a1 1 0 001 1h4M8.5 13h7M8.5 17h5"/>',shield:'<path d="M12 3l7.5 2.7v5.6c0 4.5-3.1 8.2-7.5 9.7-4.4-1.5-7.5-5.2-7.5-9.7V5.7L12 3z"/><path d="M9 12l2.2 2.2 4.3-4.4"/>',cookie:'<path d="M14.89 3.48A9 9 0 1020.52 9.11 4 4 0 0114.89 3.48z"/><path d="M9 9.4h.01M13.4 13.8h.01M8.6 14.8h.01"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2.6"/><path d="M3.6 7.8l8.4 6 8.4-6"/>',telegram:'<path d="M21 3L2.8 9.6l7 2.9 2.7 8.5L21 3z"/><path d="M9.8 12.5L21 3"/>',whatsapp:'<path d="M3.2 20.8l1.5-4.7A8.8 8.8 0 1112 20.8a8.7 8.7 0 01-4.2-1.1l-4.6 1.1z"/><path d="M9.3 8.2l1.2 2.1-.9.9c.8 1.5 1.8 2.5 3.2 3.2l.9-.9 2.1 1.2c-.2 1-1 1.6-2 1.5-3.2-.3-5.8-3-6-6.2 0-.9.6-1.7 1.5-1.8z"/>',trash:'<path d="M4 7h16M9 7V4.5A1.5 1.5 0 0110.5 3h3A1.5 1.5 0 0115 4.5V7M6 7l.9 12.2A2 2 0 008.9 21h6.2a2 2 0 002-1.8L18 7M10 11v6M14 11v6"/>',cat:'<path d="M4 6h16M4 12h16M4 18h16"/>',lock:'<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3M12 15.2v1.6"/>',ball:'<circle cx="12" cy="12" r="9"/><path stroke-width="1.5" d="M12 8.8L15.04 11.01L13.88 14.59L10.12 14.59L8.96 11.01zM12 8.8L12 5.8L6.71 4.72M12 5.8L17.29 4.72M15.04 11.01L17.9 10.08L17.29 4.72M17.9 10.08L20.56 14.78M13.88 14.59L15.64 17.02L20.56 14.78M15.64 17.02L12 21M10.12 14.59L8.36 17.02L12 21M8.36 17.02L3.44 14.78M8.96 11.01L6.1 10.08L3.44 14.78M6.1 10.08L6.71 4.72"/>',star:'<path d="M12 3.5L14.47 9.5L20.94 9.99L15.99 14.2L17.53 20.5L12 17.1L6.47 20.5L8.01 14.2L3.06 9.99L9.53 9.5z"/>',goal:'<path d="M3 21V6h18v15"/><path stroke-width="1.5" d="M9 6v15M15 6v15M3 11.5h18M3 16.5h18"/>',cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M8 15h.01M12 15h.01M16 15h.01"/>',back:'<path d="M15.5 5l-7 7 7 7"/>', next:'<path d="M8.5 5l7 7-7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',mon:'<path d="M12 2.5V5M12 19v2.5M16.5 8.2C16.2 6.4 14.4 5 12 5S7.5 6.3 7.5 8.4c0 4.4 9 2.3 9 7 0 2.2-2 3.6-4.5 3.6s-4.2-1.3-4.5-3.1"/>',gear:'<path d="M10.29 5.62L10.56 2.91L13.44 2.91L13.71 5.62A6.6 6.6 0 0 1 16.67 7.33L19.15 6.21L20.59 8.7L18.38 10.29A6.6 6.6 0 0 1 18.38 13.71L20.59 15.3L19.15 17.79L16.67 16.67A6.6 6.6 0 0 1 13.71 18.38L13.44 21.09L10.56 21.09L10.29 18.38A6.6 6.6 0 0 1 7.33 16.67L4.85 17.79L3.41 15.3L5.62 13.71A6.6 6.6 0 0 1 5.62 10.29L3.41 8.7L4.85 6.21L7.33 7.33A6.6 6.6 0 0 1 10.29 5.62z"/><circle cx="12" cy="12" r="2.8"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',moon:'<path d="M12 3a6 6 0 009 9 9 9 0 11-9-9z"/>',share:'<circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',trend:'<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'};
  // Bottom-bar icons traced pixel-for-pixel from the owner's pictures (filled shapes, 24 x 24 box).
  const IF = {ball2:'M24 12A12 12 0 0 1 0 12 12 12 0 0 1 24 12zM12.64 21.75l1.69-.27 .38-.09 1.38-.56 .39-.21 .12-.11 .05-.15-.07-.15-.21-.26-.88-1.27-.48-.61-.13-.1-.15-.06-.22-.01-1.81 .18-1.11 .02-2.2-.2-.33 .02-.23 .15-.44 .57-1.18 1.67-.01 .1 .04 .1 .22 .17 .35 .17 1.43 .57 2.02 .34 .88 .02zM2.83 15.67l.78 1.52 .2 .33 .96 1.14 .32 .31 .14 .09 .17-.01 .12-.11 .17-.28 .94-1.23 .43-.64 .07-.16 0-.16-.05-.21-.74-1.67-.36-1.05-.49-2.15-.12-.31-.22-.17-.67-.24-1.95-.61-.11 .02-.08 .07-.09 .26-.06 .38-.09 1.55 .3 2.02 .25 .85zM5.59 4.46l-1.21 1.21-.25 .3-.79 1.26-.2 .4-.03 .16 .06 .15 .14 .08 .32 .09 1.46 .51 .74 .21 .17 .01 .15-.04 .19-.12 1.36-1.21 .88-.67 1.9-1.13 .25-.21 .1-.26 .02-.72-.02-2.04-.06-.09-.09-.06-.27 0-.38 .06-1.5 .38-1.83 .91-.73 .51zM17.1 3.62l-1.53-.78-.36-.14-1.45-.36-.43-.07-.17 .02-.12 .1-.04 .16 .02 .33-.03 1.55 .03 .77 .04 .16 .09 .14 .17 .14 1.57 .92 .91 .63 1.66 1.45 .28 .18 .27 .01 .69-.2 1.94-.65 .07-.08 .03-.11-.08-.26-.18-.34-.83-1.31-1.43-1.46-.7-.53zM21.46 14.3l.26-1.69 .03-.38-.11-1.49-.07-.44-.07-.15-.13-.09-.16 .02-.31 .12-1.48 .45-.73 .26-.14 .09-.1 .13-.08 .2-.39 1.79-.32 1.05-.87 2.04-.08 .31 .07 .27 .4 .59 1.22 1.64 .1 .05 .11-.01 .22-.16 .28-.28 .98-1.19 .95-1.81 .29-.83zM12.23 15.92l1.34-.1 .66-.1 .25-.08 .21-.16 .4-.77 .39-.93 .23-.63 .17-.58 .22-.98 .12-.86-.07-.25-.16-.21-.48-.47-1.13-.95-.66-.46-.86-.52-.66-.34-.32-.06-.25 .07-.65 .34-.92 .55-.82 .59-.92 .79-.52 .51-.14 .23-.04 .26 .13 .79 .22 .98 .19 .65 .21 .57 .39 .92 .41 .77 .15 .13 .18 .08 .72 .11 1.07 .1z',home:'M18.27 21.03L5.91 21.07L5.32 20.90L5.03 20.72L4.72 20.42L4.44 19.99L4.26 19.26L4.26 10.97L4.16 10.81L3.14 11.72L2.56 12.03L2.12 11.84L1.94 11.55L1.95 11.26L2.12 10.96L3.14 10.06L10.85 3.35L11.29 3.06L11.87 2.92L12.31 2.93L12.74 3.08L13.18 3.36L21.18 10.34L21.98 11.12L22.07 11.41L21.97 11.70L21.76 11.92L21.47 12.03L21.03 11.86L19.87 10.88L19.72 10.97L19.70 19.41L19.47 20.13L19.14 20.56L18.71 20.88ZM18.19 19.70L18.42 19.41L18.48 19.12L18.48 9.81L18.42 9.66L12.45 4.42L12.16 4.22L11.87 4.20L10.56 5.26L5.53 9.66L5.54 19.41L5.79 19.70L6.05 19.81L8.82 19.82L8.96 19.73L8.99 13.73L9.07 13.15L9.23 12.86L9.73 12.42L10.27 12.25L13.47 12.25L14.20 12.39L14.47 12.57L14.78 12.89L14.97 13.30L15.01 19.70L15.07 19.79L15.51 19.83L17.69 19.82ZM13.76 19.70L13.73 13.59L13.47 13.52L10.27 13.54L10.20 13.73L10.22 19.70L10.42 19.82L12.74 19.82L13.62 19.82Z',gift:'M20.78 23.30L3.33 23.29L2.75 23.20L2.46 23.05L1.87 22.50L1.67 22.13L1.58 21.40L1.57 11.80L1.49 11.65L0.86 11.29L0.50 10.78L0.41 10.05L0.42 7.00L0.53 6.56L0.83 6.13L1.29 5.79L1.64 5.69L5.80 5.65L6.15 5.54L5.51 5.17L4.82 4.53L4.48 3.94L4.35 3.36L4.43 2.49L4.61 2.05L5.03 1.47L5.37 1.16L5.95 0.83L6.82 0.68L7.84 0.83L8.57 1.13L9.29 1.59L10.02 2.22L11.23 3.65L11.91 4.77L12.06 4.80L12.76 3.65L13.32 2.93L14.12 2.05L14.82 1.47L15.69 0.98L16.57 0.74L17.29 0.69L18.02 0.84L18.60 1.15L19.20 1.76L19.51 2.34L19.68 3.22L19.52 3.94L19.22 4.53L18.75 5.00L17.83 5.54L17.87 5.60L22.24 5.67L22.79 5.84L23.29 6.27L23.46 6.56L23.59 7.14L23.56 10.49L23.43 10.93L23.26 11.16L22.82 11.53L22.48 11.65L22.43 11.80L22.42 21.84L22.24 22.38L21.86 22.85L21.37 23.18ZM11.32 5.54L10.68 4.38L10.07 3.51L9.00 2.45L8.13 1.86L7.26 1.56L6.53 1.56L5.95 1.82L5.44 2.34L5.20 3.07L5.30 3.65L5.69 4.24L6.38 4.71L7.55 5.15L8.86 5.44L10.31 5.61L11.18 5.62ZM14.14 5.54L15.11 5.44L16.42 5.15L17.29 4.86L18.15 4.38L18.66 3.80L18.81 3.36L18.79 2.93L18.47 2.20L17.87 1.69L17.44 1.55L17.00 1.53L16.13 1.74L15.14 2.34L14.46 2.93L13.60 3.94L12.69 5.54L12.78 5.60ZM9.38 10.78L9.45 10.64L9.47 6.71L9.41 6.56L9.29 6.51L1.87 6.51L1.58 6.63L1.38 6.85L1.29 7.29L1.28 10.20L1.41 10.64L1.58 10.75L2.02 10.81ZM13.54 22.42L13.66 22.34L13.69 22.13L13.68 6.71L13.51 6.52L10.46 6.51L10.34 6.71L10.34 22.27L10.46 22.42ZM22.33 10.78L22.53 10.69L22.66 10.49L22.73 9.91L22.69 7.14L22.60 6.85L22.38 6.64L22.09 6.53L21.37 6.51L14.82 6.50L14.58 6.56L14.55 10.64L14.67 10.81ZM9.34 22.42L9.48 22.27L9.48 22.13L9.46 11.80L9.29 11.69L2.60 11.69L2.46 11.80L2.45 12.38L2.45 21.11L2.55 21.98L2.89 22.32L3.33 22.41ZM20.35 22.42L21.07 22.33L21.43 21.98L21.53 21.69L21.55 11.80L21.37 11.69L14.67 11.70L14.56 11.80L14.56 12.09L14.55 22.27L14.67 22.43Z',crown:'M19.22 21.23L18.64 21.30L5.40 21.30L4.97 21.29L4.53 21.09L4.18 20.62L4.11 20.33L4.13 18.00L4.01 17.13L3.19 13.79L2.49 10.44L2.35 10.31L1.77 10.19L1.18 9.90L0.83 9.57L0.55 9.13L0.39 8.55L0.38 7.97L0.43 7.68L0.70 7.10L1.33 6.47L2.06 6.19L2.78 6.18L3.51 6.46L4.09 7.01L4.42 7.68L4.47 8.26L4.31 8.99L4.38 9.13L7.00 11.06L7.29 11.21L7.73 11.22L7.99 11.02L8.19 10.73L10.67 6.51L10.17 5.79L10.00 5.35L9.95 4.48L10.17 3.75L10.67 3.17L11.22 2.84L12.09 2.70L12.68 2.81L13.26 3.12L13.61 3.46L13.88 3.90L14.02 4.33L14.00 5.20L13.85 5.64L13.29 6.37L13.29 6.51L15.98 11.02L16.31 11.23L16.46 11.24L16.75 11.17L17.18 10.90L19.58 9.13L19.63 8.99L19.49 8.26L19.61 7.53L19.92 6.95L20.24 6.61L20.68 6.34L21.55 6.16L22.42 6.35L22.86 6.63L23.18 6.95L23.45 7.39L23.61 7.97L23.58 8.66L23.35 9.28L22.99 9.71L22.57 10.04L22.13 10.21L21.69 10.28L21.54 10.44L19.90 17.57L19.87 20.48L19.66 20.91ZM12.56 5.79L12.89 5.50L13.10 5.06L13.14 4.62L12.99 4.19L12.68 3.84L12.38 3.68L11.95 3.62L11.51 3.70L11.08 4.08L10.88 4.48L10.89 5.06L11.01 5.35L11.24 5.64L11.66 5.87L12.09 5.91ZM19.00 17.28L20.58 10.44L20.62 10.15L20.38 9.93L20.24 9.87L20.09 9.92L18.35 11.21L17.04 12.06L16.46 12.15L15.88 12.06L15.44 11.80L15.14 11.46L12.46 6.95L12.24 6.86L11.66 6.85L11.32 7.24L8.93 11.31L8.58 11.75L8.02 12.08L7.29 12.13L6.71 11.94L3.80 9.84L3.51 9.96L3.32 10.15L4.92 17.13L5.11 17.36L18.64 17.36ZM22.02 9.28L22.42 8.99L22.62 8.70L22.70 8.26L22.63 7.82L22.48 7.53L22.13 7.23L21.55 7.08L21.11 7.16L20.77 7.39L20.47 7.82L20.41 8.26L20.49 8.70L20.69 8.99L21.11 9.31L21.55 9.37ZM2.93 9.28L3.30 8.99L3.52 8.55L3.56 8.11L3.43 7.68L2.93 7.20L2.35 7.10L1.91 7.19L1.51 7.53L1.29 7.97L1.28 8.40L1.43 8.84L1.77 9.20L2.06 9.34L2.49 9.38ZM18.83 20.33L18.89 20.19L18.90 18.44L18.78 18.28L5.26 18.27L5.11 18.32L5.05 18.44L5.07 20.19L5.26 20.38Z',hist:'M13.67 23.26L12.22 23.36L11.20 23.33L10.33 23.26L8.87 22.94L7.71 22.55L6.54 21.98L5.38 21.24L4.42 20.47L3.63 19.71L2.71 18.58L2.15 17.71L1.55 16.54L1.11 15.38L0.82 14.22L0.67 13.20L0.68 11.74L0.87 11.51L1.16 11.38L1.45 11.40L1.74 11.62L1.86 11.89L1.98 13.63L2.15 14.51L2.41 15.38L3.00 16.69L4.31 18.58L5.29 19.60L6.25 20.36L7.85 21.24L8.58 21.54L10.03 21.96L11.20 22.12L12.51 22.12L14.54 21.82L15.42 21.54L16.43 21.10L17.45 20.51L18.62 19.64L19.42 18.87L20.25 17.85L21.30 15.96L21.88 14.22L22.06 13.05L22.12 11.74L22.02 10.58L21.72 9.12L21.42 8.25L21.01 7.38L20.40 6.36L19.34 5.07L18.33 4.12L17.31 3.39L16.58 2.99L15.13 2.38L13.38 1.98L12.22 1.89L10.91 1.93L9.89 2.10L8.87 2.38L7.42 2.98L6.40 3.55L5.82 3.98L4.80 4.91L3.88 5.92L4.07 6.03L6.77 6.07L7.02 6.22L7.16 6.51L7.14 6.80L6.83 7.18L6.40 7.25L2.33 7.22L1.96 6.94L1.89 6.65L1.89 2.72L1.98 2.29L2.18 2.07L2.62 1.96L2.91 2.09L3.12 2.43L3.11 4.62L3.20 4.83L4.22 3.72L5.53 2.68L6.69 1.94L8.29 1.25L10.03 0.81L11.49 0.65L12.94 0.67L14.54 0.93L16.00 1.37L17.02 1.81L18.03 2.40L19.05 3.14L20.07 4.05L20.85 4.91L22.01 6.65L22.56 7.82L23.00 9.12L23.28 10.58L23.36 11.74L23.32 13.20L23.15 14.22L22.69 15.82L22.14 17.12L21.56 18.14L20.67 19.31L19.49 20.51L18.62 21.23L17.74 21.81L16.58 22.39L14.98 22.98ZM15.27 15.97L14.98 15.87L14.75 15.67L11.85 12.76L11.40 12.18L11.39 5.92L11.45 5.63L11.78 5.32L12.22 5.31L12.44 5.49L12.59 5.78L12.59 11.74L15.86 15.09L15.93 15.38L15.85 15.65L15.71 15.83Z',news:'M9.38 23.27L9.50 23.24L9.65 23.15L9.82 22.99L9.93 22.81L9.98 22.63L9.97 22.33L9.92 22.16L9.87 22.06L9.72 21.90L9.51 21.75L9.33 21.70L9.18 21.69L4.56 21.68L4.29 21.62L4.02 21.53L3.70 21.31L3.59 21.22L3.39 20.98L3.29 20.80L3.19 20.55L3.14 20.30L3.12 20.04L3.12 3.83L3.18 3.47L3.23 3.33L3.38 3.04L3.59 2.78L3.70 2.68L3.95 2.52L4.13 2.43L4.31 2.38L4.70 2.32L4.73 2.36L4.75 3.40L4.84 3.85L4.94 4.12L5.15 4.48L5.41 4.80L5.67 5.03L5.96 5.23L6.17 5.34L6.42 5.43L6.64 5.49L6.92 5.54L10.62 5.53L10.94 5.48L11.26 5.38L11.48 5.28L11.80 5.08L11.94 4.98L12.19 4.73L12.39 4.48L12.59 4.12L12.75 3.65L12.80 3.26L12.81 2.36L12.83 2.32L13.13 2.34L13.52 2.48L13.83 2.68L14.04 2.90L14.15 3.04L14.25 3.22L14.35 3.47L14.40 3.72L14.42 3.97L14.42 7.99L14.44 8.17L14.48 8.31L14.54 8.42L14.64 8.55L14.74 8.65L14.96 8.77L15.10 8.80L15.25 8.81L15.50 8.76L15.62 8.71L15.77 8.60L15.93 8.40L15.97 8.31L16.02 8.14L16.04 3.94L16.02 3.65L15.97 3.29L15.82 2.77L15.67 2.43L15.47 2.11L15.12 1.68L14.70 1.32L14.31 1.07L13.99 0.92L13.45 0.76L13.13 0.71L12.77 0.70L4.74 0.70L4.41 0.71L4.09 0.76L3.59 0.91L3.24 1.07L2.69 1.42L2.33 1.77L2.02 2.18L1.76 2.65L1.61 3.08L1.52 3.58L1.51 20.04L1.52 20.40L1.57 20.73L1.72 21.23L1.87 21.56L2.08 21.91L2.33 22.23L2.63 22.52L2.98 22.78L3.23 22.93L3.73 23.14L4.13 23.25L4.41 23.29L4.70 23.30L9.18 23.30ZM10.51 3.91L10.30 3.93L7.14 3.93L7.00 3.92L6.85 3.87L6.67 3.77L6.57 3.67L6.41 3.44L6.37 3.29L6.35 3.15L6.35 2.36L6.39 2.31L11.16 2.31L11.19 2.36L11.19 3.11L11.18 3.29L11.13 3.44L11.03 3.62L10.87 3.77L10.69 3.87ZM12.16 8.75L12.30 8.71L12.41 8.65L12.48 8.61L12.64 8.46L12.75 8.24L12.80 8.10L12.81 7.96L12.79 7.81L12.75 7.67L12.59 7.42L12.41 7.27L12.30 7.22L12.13 7.16L5.42 7.16L5.24 7.22L5.13 7.27L4.95 7.42L4.80 7.63L4.74 7.85L4.75 8.14L4.80 8.28L4.90 8.46L5.06 8.61L5.13 8.66L5.38 8.76L11.95 8.77ZM9.38 11.97L9.50 11.94L9.61 11.87L9.82 11.69L9.87 11.61L9.97 11.37L9.99 11.18L9.97 11.04L9.91 10.86L9.77 10.65L9.60 10.50L9.33 10.40L5.39 10.40L5.13 10.50L4.95 10.65L4.80 10.86L4.75 11.04L4.74 11.18L4.75 11.36L4.80 11.51L4.85 11.61L5.06 11.84L5.22 11.94L5.38 11.98L5.60 12.00L9.15 12.00ZM16.52 23.27L16.91 23.24L17.68 23.09L18.19 22.93L18.91 22.63L19.36 22.38L19.91 22.02L20.38 21.62L20.87 21.12L21.22 20.69L21.58 20.15L21.88 19.58L22.13 18.96L22.28 18.47L22.43 17.75L22.49 17.14L22.48 16.49L22.42 15.92L22.28 15.20L22.13 14.70L21.88 14.09L21.57 13.52L21.21 12.98L20.83 12.51L20.31 12.01L19.80 11.60L19.27 11.26L18.80 11.00L18.04 10.70L17.26 10.49L16.93 10.45L16.35 10.40L15.64 10.39L15.14 10.44L14.35 10.60L13.63 10.85L13.06 11.10L12.55 11.40L12.13 11.70L11.76 12.01L11.24 12.51L10.86 12.98L10.50 13.52L10.19 14.09L9.94 14.70L9.79 15.17L9.64 15.88L9.58 16.49L9.59 17.18L9.64 17.78L9.79 18.50L9.95 19.00L10.20 19.61L10.55 20.25L10.90 20.76L11.26 21.20L11.86 21.77L12.32 22.13L12.89 22.48L13.52 22.79L14.05 22.99L14.60 23.14L15.50 23.28L16.07 23.30ZM13.85 15.20L13.78 15.21L13.71 15.17L12.27 14.31L12.03 14.16L12.02 14.13L12.27 13.77L12.63 13.39L12.99 13.07L13.43 12.76L13.99 12.46L14.48 12.26L14.78 12.17L15.21 12.09L15.23 12.15L15.22 14.05ZM18.30 15.21L18.22 15.21L16.85 14.05L16.84 12.15L16.86 12.09L17.26 12.16L17.59 12.26L18.08 12.46L18.64 12.76L19.08 13.08L19.41 13.37L19.76 13.73L20.05 14.13L20.04 14.16L19.80 14.31ZM7.65 15.20L7.78 15.17L7.89 15.12L8.04 15.02L8.14 14.91L8.25 14.70L8.30 14.45L8.26 14.16L8.17 13.98L8.04 13.83L7.78 13.67L7.64 13.62L7.50 13.61L5.39 13.62L5.24 13.67L5.06 13.78L4.89 13.95L4.80 14.09L4.75 14.27L4.74 14.41L4.75 14.59L4.80 14.74L4.95 14.97L5.06 15.07L5.24 15.17L5.38 15.22L5.56 15.23L7.46 15.23ZM17.04 18.05L15.07 18.05L15.00 18.04L14.58 16.82L14.57 16.71L14.84 16.46L16.00 15.50L16.07 15.50L17.23 16.46L17.51 16.71L17.49 16.82L17.09 18.00L17.07 18.04ZM12.27 19.88L12.23 19.87L12.06 19.65L11.81 19.26L11.66 18.96L11.50 18.61L11.30 17.92L11.20 17.25L11.20 16.57L11.25 16.06L11.30 15.83L11.35 15.67L11.37 15.64L12.74 16.44L12.79 16.49L12.82 16.74L13.41 18.43L13.36 18.54ZM19.80 19.84L18.71 18.54L18.66 18.43L19.26 16.71L19.28 16.49L19.34 16.44L20.70 15.64L20.73 15.67L20.76 15.78L20.81 16.03L20.87 16.60L20.86 17.25L20.77 17.85L20.61 18.43L20.41 18.91L20.06 19.54L19.87 19.79ZM7.40 18.43L7.51 18.39L7.68 18.30L7.86 18.11L7.96 17.93L8.01 17.68L7.96 17.39L7.90 17.25L7.75 17.06L7.61 16.96L7.50 16.90L7.34 16.85L7.21 16.84L5.39 16.85L5.24 16.90L5.06 17.01L4.95 17.10L4.80 17.32L4.75 17.50L4.74 17.64L4.75 17.82L4.80 17.96L4.95 18.20L5.06 18.30L5.22 18.39L5.38 18.45L5.56 18.46L7.18 18.46ZM16.36 21.66L16.00 21.68L15.35 21.64L14.78 21.52L14.35 21.38L13.99 21.22L13.52 20.97L13.50 20.94L13.50 20.91L14.47 19.69L14.60 19.67L17.58 19.67L18.57 20.91L18.57 20.94L18.55 20.97L18.19 21.17L17.97 21.27L17.43 21.48L16.79 21.63Z'};
  const ic = (n, c = 'currentColor', s = 18) => IF[n] ? `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="${c}" stroke="none"><path fill-rule="evenodd" d="${IF[n]}"/></svg>` : `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[n] || ''}</svg>`;
  const FL = `<svg width="10.8" height="14" viewBox="0 0 19.33 25" style="margin-left:5px;flex:none" aria-label="Hot"><path d="M10.37 25.00C9.35 25.06 9.85 25.07 8.82 24.94C7.80 24.82 8.30 24.92 7.29 24.62C6.29 24.32 6.77 24.50 5.82 24.04C4.87 23.59 5.32 23.84 4.43 23.25C3.55 22.66 3.96 22.98 3.17 22.27C2.39 21.56 2.74 21.93 2.07 21.12C1.41 20.31 1.70 20.73 1.17 19.84C0.65 18.94 0.86 19.40 0.50 18.44C0.14 17.49 0.27 17.97 0.10 16.97C-0.07 15.96 -0.05 16.46 0.00 15.43C0.05 14.40 -0.04 14.91 0.24 13.87C0.52 12.82 0.33 13.26 0.85 12.30C1.38 11.34 1.14 11.40 1.82 10.98C2.50 10.56 2.18 10.56 2.89 11.05C3.60 11.53 3.19 11.65 3.94 12.44C4.69 13.23 4.31 13.22 5.14 13.41C5.97 13.61 5.77 13.60 6.43 13.02C7.08 12.44 6.93 12.63 7.10 11.68C7.27 10.73 7.20 11.17 6.93 10.16C6.66 9.14 6.70 9.64 6.29 8.63C5.88 7.62 5.94 8.12 5.70 7.13C5.45 6.13 5.49 6.63 5.56 5.65C5.63 4.67 5.54 5.17 5.89 4.19C6.24 3.20 6.04 3.68 6.61 2.69C7.19 1.71 6.90 2.07 7.62 1.23C8.34 0.38 8.01 0.58 8.78 0.17C9.55 -0.24 9.22 -0.26 9.94 0.00C10.67 0.26 10.39 0.15 10.96 0.96C11.54 1.78 11.26 1.46 11.67 2.44C12.09 3.41 11.77 2.96 12.21 3.88C12.65 4.80 12.39 4.35 12.98 5.20C13.57 6.04 13.27 5.62 13.99 6.41C14.70 7.19 14.36 6.79 15.12 7.56C15.89 8.33 15.54 7.93 16.28 8.71C17.03 9.49 16.71 9.08 17.37 9.90C18.03 10.72 17.76 10.28 18.27 11.18C18.78 12.07 18.57 11.61 18.90 12.58C19.23 13.55 19.11 13.06 19.25 14.08C19.40 15.09 19.37 14.59 19.33 15.62C19.30 16.65 19.36 16.15 19.16 17.17C18.95 18.19 19.09 17.70 18.72 18.68C18.36 19.66 18.58 19.20 18.05 20.11C17.52 21.02 17.81 20.60 17.14 21.41C16.48 22.23 16.83 21.85 16.04 22.56C15.25 23.26 15.66 22.95 14.78 23.52C13.89 24.08 14.34 23.85 13.39 24.26C12.43 24.68 12.91 24.52 11.91 24.77C10.90 25.01 11.40 24.94 10.37 25.00z" fill="#fe993f"/></svg>`;   // traced from the owner's betPawa flame (solid #fe993f)
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ugx = n => 'UGX ' + Number(n || 0).toLocaleString('en-US');
  const od = n => Number(n).toFixed(2);
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dp = d => new Date(d + 'T00:00:00Z');
  const dShort = d => DOW[dp(d).getUTCDay()], dLong = d => dShort(d) + ' ' + dp(d).getUTCDate() + ' ' + MON[dp(d).getUTCMonth()];

  // device id: this phone's "account" (no sign-in on this site)
  let DEV = lsGet('kt_dev');
  if (!/^[a-f0-9]{32}$/.test(DEV || '')) { const a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a); DEV = Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); lsSet('kt_dev', DEV); }
  let THEME = lsGet('kt_theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const applyTheme = () => { document.body.className = THEME; document.documentElement.classList.remove('light', 'dark'); document.documentElement.classList.add(THEME); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = '#252a2d'; };
  applyTheme();

  // Maintenance screen (admin switch): a full-screen cover over everything. It appears as soon as any request answers 503 "maintenance", or the live stream / status check says so, and the page reloads by itself when maintenance ends.
  let maintOn = false, maintKey = '';
  function showMaint(d) {
    const key = (d.title || '') + '|' + (d.text || ''); maintOn = true; if (maintKey === key && document.getElementById('mt')) return; maintKey = key;
    let m = document.getElementById('mt'); if (!m) { m = document.createElement('div'); m.id = 'mt'; m.setAttribute('role', 'status'); document.body.appendChild(m); }
    m.innerHTML = '<div class="top"><div class="logo">pawa<b>Tips</b></div></div><div class="mb">' + ILL_MAINT + '<h2>' + esc(d.title) + '</h2><p>' + esc(d.text) + '</p></div>';
  }
  function chkMaint() { fetch('/api/status', { cache: 'no-store' }).then(r => r.json()).then(d => { if (d && d.maint) showMaint(d); else if (maintOn) location.reload(); }).catch(() => {}); }
  async function api(path, opt) {
    const o = Object.assign({ method: 'GET' }, opt || {});
    o.headers = Object.assign({ 'x-device': DEV }, o.body ? { 'Content-Type': 'application/json' } : {});
    if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
    let r; try { r = await fetch('/api' + path, o); } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (r.status === 503 && d.maintenance) { showMaint(d); const e = new Error(d.title || 'Maintenance'); e.maint = true; throw e; }
    if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
    return d;
  }
  let toastT = null;
  function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); }
  window.__ktToast = toast;   // alerts.js uses it for the short messages (install, notifications)

  // ---------- pieces (same markup as the approved design) ----------
  const MN = [['home', 'Home', '#/'], ['crown', 'VIP', '#/vip'], ['gift', 'Free tips', '#/free'], ['news', 'News', '#/news'], ['hist', 'History', '#/history']];
  let PROMO = null; try { PROMO = JSON.parse(localStorage.getItem('kt_promo') || 'null'); } catch (_) {}
  const promoHtml = () => PROMO && PROMO.text ? `<div class="promo ${PROMO.cat ? 'go' : ''}" id="promo"><span>${esc(PROMO.text)}</span>${PROMO.cat ? ic('next', '#112500', 14) : ''}</div>` : '';
  // The number of news articles posted since the News page was last opened: shown as a lime badge on the News icon, kept in step with every phone through the live stream.
  let UNREAD = Number(lsGet('kt_news_n')) || 0;
  const nbdg = n => n > 0 ? `<b class="nbdg" aria-label="${n} unread">${n > 9 ? '9+' : n}</b>` : '';
  const nav = on => promoHtml() + `<div class="nav">${MN.map(([k, l, h]) => `<div data-go="${h}" class="${k === on ? 'on' : ''}">${ic(k, 'currentColor', 21)}${l}${k === 'news' ? nbdg(UNREAD) : ''}</div>`).join('')}</div>`;
  function setUnread(n) {
    n = Math.max(0, Math.min(99, Number(n) || 0)); lsSet('kt_news_n', String(n)); const was = UNREAD; UNREAD = n;
    if (was !== n) { const el = app.querySelector('.nav [data-go="#/news"]'); if (el) { const b = el.querySelector(".nbdg"); if (b) b.remove(); if (n > 0) el.insertAdjacentHTML("beforeend", nbdg(n)); } }
    if (window.KTA) window.KTA.badge(n);
  }
  const onNewsPage = () => /^#\/(news|n\/)/.test(location.hash || '');
  const seenNews = list => { const m = list.reduce((a, n) => Math.max(a, Number(n.at) || 0), 0); if (m > (Number(lsGet('kt_news_seen')) || 0)) lsSet('kt_news_seen', String(m)); setUnread(0); };
  async function loadUnread() {
    try {
      const first = lsGet('kt_news_seen') == null, r = await api('/news/unread?since=' + (first ? 0 : (Number(lsGet('kt_news_seen')) || 0)));
      if (first) { lsSet('kt_news_seen', String(r.latest || Date.now())); return setUnread(0); }   // a new visitor has nothing unread: only what is posted from now on counts
      if (onNewsPage()) { if (r.latest > (Number(lsGet('kt_news_seen')) || 0)) lsSet('kt_news_seen', String(r.latest)); return setUnread(0); }
      setUnread(r.count);
    } catch (_) {}
  }
  const NX = () => `<div class="ibtn" id="nx" aria-label="Close">${ic('x', '#a0e31a', 17)}</div>`;
  // Changing the theme: the new colours spread out as a circle from the toggle button (View Transitions; a flat circle where the browser lacks them).
  function themeSwap(btn, apply) {
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    if (document.startViewTransition) {
      const t = document.startViewTransition(apply);
      t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
      return;
    }
    const cv = document.createElement('div'); cv.style.cssText = `position:fixed;inset:0;z-index:99;pointer-events:none;background:${THEME === 'light' ? '#161a1d' : '#f2f2f2'};clip-path:circle(0px at ${x}px ${y}px)`; document.body.appendChild(cv);
    const an = cv.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    an.onfinish = () => { apply(); cv.remove(); };
  }
  const TG = () => `<div class="ibtn" id="tg" aria-label="Theme">${ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17)}</div>`;
  const HELPB = `<div class="ibtn" data-go="#/help" aria-label="Help">${ic('help', '#a0e31a', 20)}</div>`;
  const head = (title, right, back) => `<div class="top">${back ? `<div class="t2"><span class="bk" data-back="${typeof back === 'string' ? back : '1'}">${ic('back', '#fff', 20)}</span>${title}</div>` : `<div class="logo">${title}</div>`}<div class="tr">${right || ''}</div></div>`;
  const LIVE_ON = ['1H', '2H', 'ET', 'P', 'LIVE'], LIVE_TXT = { HT: 'HT', BT: 'Break', FT: 'FT', AET: 'FT', PEN: 'FT', AWD: 'FT', WO: 'FT', PST: 'Postponed', CANC: 'Cancelled', SUSP: 'Paused', INT: 'Paused', ABD: 'Abandoned' };
  const liveBadge = g => { const l = g.live; if (!l || !l.s) return ''; const on = LIVE_ON.includes(l.s), txt = on ? (l.m != null ? l.m + "'" : 'LIVE') : LIVE_TXT[l.s]; if (!txt) return ''; const sc = Number.isInteger(l.h) && Number.isInteger(l.a) && (on || LIVE_TXT[l.s] === 'HT' || LIVE_TXT[l.s] === 'FT' || LIVE_TXT[l.s] === 'Paused') ? ' &middot; ' + l.h + ' - ' + l.a : ''; return `<div class="lvb${on ? ' on' : ''}">${on ? '<i></i>' : ''}${esc(txt)}${sc}</div>`; };
  // betPawa-style slip: "<category name> n" + status pill, won/lost counts, total odds, then one block per tip (time, ball, match, odds, league, market).
  const legTime = (day, time) => { const m = /^(\d{1,2}):(\d\d)$/.exec(String(time || '')); if (!m || !/^\d{4}-\d\d-\d\d$/.test(String(day))) return esc(String(time || '')); const h = +m[1]; return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'pm' : 'am'}, ${DOW[dp(day).getUTCDay()]} ${day.slice(8, 10)}/${day.slice(5, 7)}`; };
  const legName = n => esc(String(n || '').replace(/\s+(?:vs\.?|v)\s+/i, ' - '));
  const legScore = g => { const m = /^\s*(\d+)\s*[-:]\s*(\d+)\s*$/.exec(String(g.score || '')); return m ? m[1] + '-' + m[2] : esc(g.score || ''); };
  const SLIP = (gs, day, total, name) => {
    let w = 0, l = 0, p = 0; gs.forEach(g => { if (g.result === 'won') w++; else if (g.result === 'lost') l++; else if (g.result !== 'void') p++; });
    const st = l ? 'lost' : (p || !w) ? 'pending' : 'won', n = gs.length;
    const hero = st === 'won' ? `<div class="bhero"><img class="btr" src="/trophy.webp" alt="" width="70" height="70"><div class="bct"><div class="b1">Congratulations on</div><div class="b2">${w > 1 ? 'WINNING ALL ' + w + ' TIPS' : 'WINNING THIS TIP'}</div></div></div>` : '';
    const leg = g => { const r = g.result === 'won' ? 'w' : g.result === 'lost' ? 'x' : '', right = g.score ? legScore(g) : g.result === 'won' ? 'WIN' : g.result === 'lost' ? 'LOST' : g.result === 'void' ? 'VOID' : '';
      return `<div class="bl"><div class="bl1"><span class="bd">${legTime(day, g.time)}</span><span class="bo2 ${r}">${r ? '<i></i>' : ''}${od(g.odds)}</span></div><div class="bl2"><span class="bm">${ic('ball2', 'currentColor', 18)}<span>${legName(g.match)}</span></span><b class="bs2">${right}</b></div><div class="bld">${esc(g.league)}</div>${g.result === 'pending' || !g.result ? liveBadge(g) : ''}<div class="blm">${esc(g.tip)}${g.result === 'void' ? ' (void)' : ''}</div></div>`; };
    return `<div class="bs s-${st}">${hero}<div class="bsb"><div class="bh"><div class="bt"><span class="bnm">${esc(name || 'Tips')}</span><i class="bnum">${n}</i></div><div class="bpl">${st === 'won' ? '<img class="bti" src="/trophy.webp" alt="" width="26" height="26">' : ''}<span class="pl pl-${st}">${st === 'won' ? 'Won' : st === 'lost' ? 'Lost' : 'Pending'}</span></div></div>`
      + ((w || l) ? `<div class="bcn">${w ? `<span class="cw"><i></i>${w}</span>` : ''}${l ? `<span class="cl"><i></i>${l}</span>` : ''}</div>` : '')
      + `<div class="bo"><span>ODDS</span><b>${od(total)}</b></div>${gs.map(leg).join('')}</div></div>`; };
  // Today's locked view: the same slip as the results, with a padlock where each tip and odds would be (the server sends neither).
  const SLIPL = (gs, day, total, name) => {
    const leg = g => `<div class="bl"><div class="bl1"><span class="bd">${legTime(day, g.time)}</span><span class="bo2 lk">${ic('lock', 'currentColor', 15)}</span></div><div class="bl2"><span class="bm">${ic('ball2', 'currentColor', 18)}<span>${legName(g.match)}</span></span></div><div class="bld">${esc(g.league)}</div>${liveBadge(g)}<div class="blm lk">${ic('lock', 'currentColor', 12)}<span>Unlock to see the tip</span></div></div>`;
    return `<div class="bs s-lock"><div class="bsb"><div class="bh"><div class="bt"><span class="bnm">${esc(name || 'Tips')}</span><i class="bnum">${gs.length}</i></div><div class="bpl"><span class="pl pl-pending pl-lk">${ic('lock', 'currentColor', 11)}Locked</span></div></div><div class="bo"><span>ODDS</span><b>${od(total)}</b></div>${gs.map(leg).join('')}</div></div>`; };
  // Day switch: Yesterday and Today, plus a pill for every earlier day with games (scrolls sideways, oldest at the left, Today at the right).
  const DLAB = dLong;   // 'Sat 19 Dec', the same helper as the game rows
  const SEG = (on, days, yday) => { const older = (days || []).filter(x => x.day !== yday).map(x => x.day).reverse(), many = older.length > 0; return `<div class="seg${many ? ' many' : ''}">` + older.map(d => `<div data-seg="${d}" class="${on === d ? 'on' : ''}">${DLAB(d)}</div>`).join('') + `<div data-seg="y" class="${on === 'y' ? 'on' : ''}">Yesterday</div><div data-seg="t" class="${on === 't' ? 'on' : ''}">Today</div></div>`; };
  const CTA = t => `<div class="cta"><div class="btn" id="cta">${ic('lock', '#112500', 18)}${t}</div></div>`;
  const sub = c => !c.games ? 'No tips yet' : `${c.games} game${c.games === 1 ? '' : 's'}${c.totalOdds ? ' &middot; total odds ' + od(c.totalOdds) : ''}`;
  const CR = c => `<div class="catrow" data-go="#/c/${esc(c.id)}"><div class="ic">${ic(c.icon || 'ball', '#8dc73f', 24)}</div><div class="mid"><b>${esc(c.name)}${c.hot ? FL : ''}</b><small>${sub(c)}</small>${c.yesterday ? `<span class="yc">${ic('check', '#112500', 11)}Yesterday ${c.yesterday.won}/${c.yesterday.total} won</span>` : ''}</div><div class="pr">${c.free ? '<div class="p" style="color:var(--g)">FREE</div>' : `<div class="p">${ugx(c.price)}</div><div class="l">${ic('lock', 'currentColor', 11)}Locked</div>`}</div></div>`;
  const ILL_E = '<svg viewBox="0 0 200 200" class="ill" aria-hidden="true"><defs><filter id="ie-b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.6"/></filter><linearGradient id="ie-p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#eef2ef"/></linearGradient><linearGradient id="ie-h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34393c"/><stop offset="1" stop-color="#252a2d"/></linearGradient></defs><circle cx="100" cy="98" r="88" style="fill:var(--tipbg,#eef9d2)"/><g transform="translate(-6 -6) scale(1.06)"><radialGradient id="ie-g"><stop offset="0" stop-color="#0b1a10" stop-opacity="0.3"/><stop offset="1" stop-color="#0b1a10" stop-opacity="0"/></radialGradient><ellipse cx="98" cy="172" rx="62" ry="7" fill="url(#ie-g)"/><g transform="rotate(-6 96 100)"><g transform="rotate(8 96 100) translate(6 1)"><rect x="54" y="34" width="84" height="108" rx="10" fill="#8fd400"/><rect x="54" y="34" width="84" height="108" rx="10" fill="#6fa800" opacity=".3"/></g><path d="M54 44a10 10 0 0 1 10 -10H128a10 10 0 0 1 10 10V146L132 153L126 146L120 153L114 146L108 153L102 146L96 153L90 146L84 153L78 146L72 153L66 146L60 153L54 146z" fill="#0b1a10" opacity=".28" transform="translate(3 6)" filter="url(#ie-b)"/><path d="M54 44a10 10 0 0 1 10 -10H128a10 10 0 0 1 10 10V146L132 153L126 146L120 153L114 146L108 153L102 146L96 153L90 146L84 153L78 146L72 153L66 146L60 153L54 146z" fill="url(#ie-p)" stroke="#c3ccc7" stroke-width="1"/><path d="M54 60V44a10 10 0 0 1 10 -10H128a10 10 0 0 1 10 10v16z" fill="url(#ie-h)"/><path d="M77.3 43h8M81.3 43v9M90.89999999999999 43v9M96.49999999999999 52V43h3.4a2.6 2.6 0 0 1 0 5.2H96.49999999999999M114.09999999999998 45C114.09999999999998 43.7 112.89999999999998 43 111.09999999999998 43S108.09999999999998 43.8 108.09999999999998 45.3S109.39999999999998 47.2 111.09999999999998 47.5S114.09999999999998 48.9 114.09999999999998 49.8S112.79999999999998 52 111.09999999999998 52S108.29999999999998 51.1 108.09999999999998 49.8" fill="none" stroke="#9ce800" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="67" cy="74" r="4.6" fill="none" stroke="#b6bfba" stroke-width="2.2" stroke-dasharray="3.2 2.6"/><path d="M80 74h48" stroke="#d8dedb" stroke-width="6" stroke-linecap="round"/><circle cx="67" cy="93" r="4.6" fill="none" stroke="#b6bfba" stroke-width="2.2" stroke-dasharray="3.2 2.6"/><path d="M80 93h42" stroke="#d8dedb" stroke-width="6" stroke-linecap="round"/><circle cx="67" cy="112" r="4.6" fill="none" stroke="#b6bfba" stroke-width="2.2" stroke-dasharray="3.2 2.6"/><path d="M80 112h34" stroke="#d8dedb" stroke-width="6" stroke-linecap="round"/><path d="M62 132H130" stroke="#c5cdc8" stroke-width="1.6" stroke-dasharray="2.5 3.5" stroke-linecap="round"/><rect x="64" y="137" width="46" height="14" rx="7" fill="#9ce800"/><path d="M76 144h22" stroke="#4b6a10" stroke-opacity=".55" stroke-width="3.4" stroke-linecap="round"/></g><radialGradient id="ie-g2"><stop offset="0" stop-color="#0b1a10" stop-opacity="0.38"/><stop offset="1" stop-color="#0b1a10" stop-opacity="0"/></radialGradient><ellipse cx="142" cy="169" rx="22" ry="4.5" fill="url(#ie-g2)"/><clipPath id="ie-b1c"><circle cx="142" cy="146" r="23"/></clipPath><radialGradient id="ie-b1g" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f3f6f4"/><stop offset="1" stop-color="#d3dad6"/></radialGradient><radialGradient id="ie-b1s" cx=".34" cy=".28" r=".9"><stop offset=".55" stop-color="#0b1a10" stop-opacity="0"/><stop offset="1" stop-color="#0b1a10" stop-opacity=".38"/></radialGradient><circle cx="142" cy="146" r="23" fill="url(#ie-b1g)"/><g clip-path="url(#ie-b1c)"><path d="M143 138.9L149 144.8L145.3 152.3L137 151.1L135.6 142.9zM144.2 130.1L138.2 126.6L140.2 119.8L151 121.4L151 128.4zM157.9 143.2L159.3 136.4L166.3 136.2L168.2 146.9L161.5 149.1zM149.6 160.2L156.5 159.5L158.9 166.1L149.2 171.2L145.1 165.5zM130.8 157.6L133.6 163.9L128.1 168.2L120.3 160.7L124.4 155zM127.5 138.9L122.4 143.6L116.6 139.7L121.3 129.9L128 132z" fill="#252a2d" stroke="#252a2d" stroke-width="1" stroke-linejoin="round"/><path d="M143 138.9L144.2 130.1M151 128.4L158.9 128.5M159.3 136.4L158.9 128.5M149 144.8L157.9 143.2M161.5 149.1L163.9 156.7M156.5 159.5L163.9 156.7M145.3 152.3L149.6 160.2M145.1 165.5L138.6 170.1M133.6 163.9L138.6 170.1M137 151.1L130.8 157.6M124.4 155L118 150.2M122.4 143.6L118 150.2M135.6 142.9L127.5 138.9M128 132L130.6 124.5M138.2 126.6L130.6 124.5" fill="none" stroke="#9aa59f" stroke-width="1.3" stroke-linecap="round"/><circle cx="142" cy="146" r="23" fill="url(#ie-b1s)"/><ellipse cx="133.3" cy="134" rx="6.4" ry="3.2" transform="rotate(-32 133.3 134)" fill="#fff" opacity=".9"/></g><circle cx="142" cy="146" r="22.5" fill="none" stroke="#2f3538" stroke-width="1.2" stroke-opacity=".75"/></g><path d="M36 43Q37.6 50.4 45 52Q37.6 53.6 36 61Q34.4 53.6 27 52Q34.4 50.4 36 43z" fill="#8fd400"/><path d="M166 33.5Q167.2 38.8 172.5 40Q167.2 41.2 166 46.5Q164.8 41.2 159.5 40Q164.8 38.8 166 33.5z" fill="#b9e04a"/><circle cx="28" cy="112" r="3.2" fill="#8fd400"/><circle cx="173" cy="92" r="2.6" fill="#c7e97a"/><circle cx="46" cy="154" r="2.4" fill="#c7e97a"/></svg>', ILL_404 = '<svg viewBox="0 0 260 190" class="ill4" aria-hidden="true"><defs><filter id="i4-b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter><clipPath id="i4-pitch"><rect x="8" y="146" width="244" height="34" rx="12"/></clipPath><linearGradient id="i4-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34393c"/><stop offset="1" stop-color="#252a2d"/></linearGradient><linearGradient id="i4-pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ce800"/><stop offset="1" stop-color="#8fd400"/></linearGradient></defs><ellipse cx="132" cy="96" rx="122" ry="84" style="fill:var(--tipbg,#eef9d2)"/><g clip-path="url(#i4-pitch)"><rect x="8" y="146" width="244" height="34" fill="url(#i4-pg)"/><rect x="8" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><rect x="48.7" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><rect x="89.4" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><rect x="130.1" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><rect x="170.8" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><rect x="211.5" y="146" width="20.3" height="34" fill="#6fa800" opacity=".32"/><path d="M8 152H252" stroke="#fff" stroke-opacity=".7" stroke-width="2"/></g><ellipse cx="199" cy="150" rx="51" ry="4.5" fill="#0b1a10" opacity=".22"/><path d="M152 72L166 58H246L232 72V148H152z" fill="#252a2d" opacity=".07"/><path d="M166 58H246V134H166z" fill="#252a2d" opacity=".07"/><path d="M166 134V58H246V134" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/><path d="M152 72L166 58M232 72L246 58M232 148L246 134" stroke="#fff" stroke-width="3.2" stroke-linecap="round" opacity=".85"/><path d="M179.3 58V134M192.7 58V134M206 58V134M219.3 58V134M232.7 58V134M166 70.7H246M166 83.3H246M166 96H246M166 108.7H246M166 121.3H246M165.3 72L179.3 58M178.7 72L192.7 58M192 72L206 58M205.3 72L219.3 58M218.7 72L232.7 58M232 84.7L246 70.7M232 97.3L246 83.3M232 110L246 96M232 122.7L246 108.7M232 135.3L246 121.3" stroke="#fff" stroke-width="1.1" opacity=".85" fill="none"/><path d="M152 148V72H232V148" fill="none" stroke="#0b1a10" stroke-opacity=".28" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" transform="translate(1.5 2)" filter="url(#i4-b)"/><path d="M152 148V72H232V148" fill="none" stroke="#fff" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M150.6 76V144M156 70.6H228" stroke="#cfd6d2" stroke-width="1.3" stroke-linecap="round" opacity=".9"/><rect x="58" y="76" width="8" height="74" rx="2.5" fill="#aab4ae"/><rect x="58" y="76" width="3.4" height="74" rx="1.7" fill="#e6ebe8"/><ellipse cx="62" cy="150" rx="15" ry="3.6" fill="#0b1a10" opacity=".25"/><rect x="17" y="28" width="96" height="56" rx="12" fill="#0b1a10" opacity=".3" filter="url(#i4-b)"/><rect x="14" y="22" width="96" height="56" rx="12" fill="url(#i4-s)"/><rect x="18" y="26" width="88" height="48" rx="8.5" fill="none" stroke="#9ce800" stroke-opacity=".9" stroke-width="1.6"/><g fill="none" stroke="#9ce800" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round"><path d="M43 36.5L32 54H48M43 44.5V63.5"/><ellipse cx="62" cy="50" rx="8.2" ry="13.5"/><path d="M86.5 36.5L75.5 54H91.5M86.5 44.5V63.5"/></g><circle cx="24" cy="32" r="1.6" fill="#fff" opacity=".7"/><circle cx="100" cy="32" r="1.6" fill="#fff" opacity=".7"/><circle cx="24" cy="68" r="1.6" fill="#fff" opacity=".7"/><circle cx="100" cy="68" r="1.6" fill="#fff" opacity=".7"/><path d="M82 148Q116 66 190 36" fill="none" stroke="#7f8d85" stroke-width="2.6" stroke-dasharray="0.1 7" stroke-linecap="round"/><path d="M169.2 36.9L156.2 42.1M176.7 55.4L163.7 60.6" stroke="#8fd400" stroke-width="3" stroke-linecap="round"/><ellipse cx="82" cy="150" rx="8" ry="2.2" fill="#0b1a10" opacity=".22"/><clipPath id="i4-b1c"><circle cx="198" cy="36" r="17"/></clipPath><radialGradient id="i4-b1g" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f3f6f4"/><stop offset="1" stop-color="#d3dad6"/></radialGradient><radialGradient id="i4-b1s" cx=".34" cy=".28" r=".9"><stop offset=".55" stop-color="#0b1a10" stop-opacity="0"/><stop offset="1" stop-color="#0b1a10" stop-opacity=".38"/></radialGradient><circle cx="198" cy="36" r="17" fill="url(#i4-b1g)"/><g clip-path="url(#i4-b1c)"><path d="M199.3 30.9L203.3 35.6L200 40.9L194 39.4L193.5 33.2zM200.9 24.5L196.7 21.4L198.7 16.6L206.5 18.6L206 23.7zM209.9 35.2L211.5 30.3L216.6 30.7L217.2 38.7L212.1 39.8zM202.5 47L207.6 47L208.8 52.1L201.4 55.1L198.8 50.6zM188.9 43.6L190.5 48.5L186.1 51.3L180.9 45.1L184.4 41.2zM187.9 29.7L183.8 32.7L179.8 29.4L184.1 22.5L188.8 24.6z" fill="#252a2d" stroke="#252a2d" stroke-width="1" stroke-linejoin="round"/><path d="M199.3 30.9L200.9 24.5M206 23.7L211.8 24.4M211.5 30.3L211.8 24.4M203.3 35.6L209.9 35.2M212.1 39.8L213.3 45.5M207.6 47L213.3 45.5M200 40.9L202.5 47M198.8 50.6L193.6 53.5M190.5 48.5L193.6 53.5M194 39.4L188.9 43.6M184.4 41.2L180 37.3M183.8 32.7L180 37.3M193.5 33.2L187.9 29.7M188.8 24.6L191.2 19.3M196.7 21.4L191.2 19.3" fill="none" stroke="#9aa59f" stroke-width="1.1" stroke-linecap="round"/><circle cx="198" cy="36" r="17" fill="url(#i4-b1s)"/><ellipse cx="191.5" cy="27.2" rx="4.8" ry="2.4" transform="rotate(-32 191.5 27.2)" fill="#fff" opacity=".9"/></g><circle cx="198" cy="36" r="16.5" fill="none" stroke="#2f3538" stroke-width="1.2" stroke-opacity=".75"/><path d="M228 20Q229.4 26.6 236 28Q229.4 29.4 228 36Q226.6 29.4 220 28Q226.6 26.6 228 20z" fill="#8fd400"/><path d="M28 110Q29.1 114.9 34 116Q29.1 117.1 28 122Q26.9 117.1 22 116Q26.9 114.9 28 110z" fill="#b9e04a"/><circle cx="126" cy="26" r="3" fill="#8fd400"/><circle cx="250" cy="62" r="2.6" fill="#c7e97a"/><circle cx="14" cy="84" r="2.4" fill="#c7e97a"/></svg>';
  const ILL_500 = '<svg viewBox="0 0 200 200" class="ill5" aria-hidden="true"><style>@media (prefers-reduced-motion:no-preference){.i5-spark{animation:i5p 2s ease-in-out infinite}@keyframes i5p{0%,100%{opacity:1}50%{opacity:.3}}}</style><circle cx="100" cy="98" r="88" style="fill:var(--tipbg)"/><ellipse cx="98" cy="172" rx="66" ry="6.5" fill="#000" opacity=".12"/><defs><clipPath id="i5-s"><rect x="37" y="37" width="94" height="54" rx="6"/></clipPath></defs><rect x="77" y="108" width="14" height="46" fill="#fbfbf6" stroke="#14461c" stroke-width="3.5"/><rect x="56" y="152" width="56" height="14" rx="7" fill="#fbfbf6" stroke="#14461c" stroke-width="3.5"/><path d="M70 159h28" stroke="#d7eca0" stroke-width="3.5" stroke-linecap="round"/><rect x="33" y="34" width="112" height="82" rx="12" fill="#6fa800" stroke="#14461c" stroke-width="4"/><rect x="28" y="28" width="112" height="82" rx="12" fill="#fbfbf6" stroke="#14461c" stroke-width="4"/><rect x="36" y="36" width="96" height="56" rx="7" fill="#14461c"/><g clip-path="url(#i5-s)"><path d="M132 36L96 36L60 92H132z" fill="#fff" opacity=".07"/><path d="M125 36L119 48L128 57L120 68L125 76L117 92" fill="none" stroke="#fbfbf6" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><path d="M128 57L132 60M120 68L112 70" fill="none" stroke="#fbfbf6" stroke-width="1.8" stroke-linecap="round"/></g><path d="M42 48v-6h6M126 42h-6M42 80v6h6M126 86h-6" fill="none" stroke="#6fa800" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/><text x="79" y="77" text-anchor="middle" font-size="35" font-weight="900" fill="#8fd400" font-family="system-ui,Arial,sans-serif" letter-spacing="1">500</text><circle cx="44" cy="101" r="2.8" fill="#8fd400" stroke="#14461c" stroke-width="1.6"/><text x="84" y="105" text-anchor="middle" font-size="10" font-weight="800" fill="#14461c" letter-spacing="2.5" font-family="system-ui,Arial,sans-serif">VAR</text><path d="M112 101h14" stroke="#d7eca0" stroke-width="3.5" stroke-linecap="round"/><path class="i5-spark" d="M128,50Q129.3,55.7 135,57Q129.3,58.3 128,64Q126.7,58.3 121,57Q126.7,55.7 128,50z" fill="#8fd400"/><g transform="translate(154 24) rotate(10)"><path d="M0 -12L14 12H-14z" fill="#8fd400" stroke="#14461c" stroke-width="4" stroke-linejoin="round"/><path d="M0 -3.5V3.5" stroke="#14461c" stroke-width="3" stroke-linecap="round"/><circle cx="0" cy="7.4" r="1.8" fill="#14461c"/></g><ellipse cx="153" cy="169.5" rx="23" ry="4.2" fill="#000" opacity=".16"/><clipPath id="i5-b"><circle cx="153" cy="147" r="22"/></clipPath><circle cx="153" cy="147" r="22" fill="#fbfbf6"/><g clip-path="url(#i5-b)" stroke="#14461c" stroke-linecap="round" stroke-linejoin="round"><polygon points="153,139.1 160.5,144.6 157.7,153.4 148.3,153.4 145.5,144.6" fill="#14461c" stroke-width="1.3"/><polygon points="161.6,135.2 158.3,125.1 166.9,118.8 175.5,125.1 172.2,135.2" fill="#14461c" stroke-width="1.3"/><polygon points="166.9,151.5 175.5,145.3 184.1,151.5 180.8,161.6 170.2,161.6" fill="#14461c" stroke-width="1.3"/><polygon points="153,161.6 161.6,167.9 158.3,177.9 147.7,177.9 144.4,167.9" fill="#14461c" stroke-width="1.3"/><polygon points="139.1,151.5 135.8,161.6 125.2,161.6 121.9,151.5 130.5,145.3" fill="#14461c" stroke-width="1.3"/><polygon points="144.4,135.2 133.8,135.2 130.5,125.1 139.1,118.8 147.7,125.1" fill="#14461c" stroke-width="1.3"/><path d="M153 139.1L153 132.7M153 132.7L141.7 131.4M153 132.7L164.3 131.4M160.5 144.6L166.6 142.6M166.6 142.6L164.3 131.4M166.6 142.6L171.3 152.9M157.7 153.4L161.4 158.6M161.4 158.6L171.3 152.9M161.4 158.6L153 166.2M148.3 153.4L144.6 158.6M144.6 158.6L153 166.2M144.6 158.6L134.7 152.9M145.5 144.6L139.4 142.6M139.4 142.6L134.7 152.9M139.4 142.6L141.7 131.4" fill="none" stroke-width="1.8"/><ellipse cx="144.6" cy="136" rx="6.2" ry="3.1" transform="rotate(-35 144.6 136)" fill="#fff" stroke="none" opacity=".75"/><path d="M131,150.3A22,22 0 0 0 168.4,163.5A25.3,25.3 0 0 1 131,150.3z" fill="#e1e6dc" stroke="none" opacity=".9"/></g><circle cx="153" cy="147" r="22" fill="none" stroke="#14461c" stroke-width="4"/><path class="i5-spark" d="M24,56Q25.4,62.6 32,64Q25.4,65.4 24,72Q22.6,65.4 16,64Q22.6,62.6 24,56z" fill="#8fd400"/><path d="M176,94Q177.1,98.9 182,100Q177.1,101.1 176,106Q174.9,101.1 170,100Q174.9,98.9 176,94z" fill="#b9e04a"/><circle cx="168" cy="52" r="2.8" fill="#d7eca0"/><circle cx="20" cy="118" r="3" fill="#8fd400"/><circle cx="36" cy="152" r="2.4" fill="#d7eca0"/></svg>', RFR = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 0 1-14.3 4.9"/><path d="M4 12a8 8 0 0 1 14.3-4.9"/><path d="M18.5 3.5v4h-4"/><path d="M5.5 20.5v-4h4"/></svg>';
  const ILL_MAINT = '<svg viewBox="0 0 200 200" class="ill6" aria-hidden="true"><style>@media (prefers-reduced-motion:no-preference){.i6-spin{transform-box:fill-box;transform-origin:center;animation:i6r 3s linear infinite}.i6-puff{animation:i6p 2.6s ease-out infinite}.i6-puff:nth-of-type(2n){animation-delay:1.3s}@keyframes i6r{to{transform:rotate(360deg)}}@keyframes i6p{0%{opacity:.95}100%{opacity:.15;transform:translate(-4px,-5px)}}}</style><defs><clipPath id="i6-p"><rect x="12" y="118" width="176" height="48" rx="14"/></clipPath></defs><circle cx="100" cy="98" r="88" style="fill:var(--tipbg)"/><ellipse cx="100" cy="172" rx="80" ry="6.5" fill="#000" opacity=".12"/><g clip-path="url(#i6-p)"><rect x="12" y="118" width="176" height="48" fill="#8fd400"/><rect x="-3" y="118" width="15" height="48" fill="#6fa800" opacity=".6"/><rect x="27" y="118" width="15" height="48" fill="#6fa800" opacity=".6"/><rect x="57" y="118" width="15" height="48" fill="#6fa800" opacity=".6"/><rect x="87" y="118" width="15" height="48" fill="#6fa800" opacity=".6"/><rect x="117" y="118" width="15" height="48" fill="#6fa800" opacity=".6"/></g><rect x="12" y="118" width="176" height="48" rx="14" fill="none" stroke="#14461c" stroke-width="4"/><path d="M156 158l-2.5-4M156 158l2.5-4M158 127l-2.5-4M158 127l2.5-4M178 128l-2.5-4M178 128l2.5-4" fill="none" stroke="#6fa800" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/><rect x="35" y="72" width="9" height="58" rx="3" fill="#fbfbf6" stroke="#14461c" stroke-width="3.5"/><rect x="15" y="34" width="54" height="40" rx="11" fill="#6fa800" stroke="#14461c" stroke-width="4"/><rect x="10" y="28" width="54" height="40" rx="11" fill="#8fd400" stroke="#14461c" stroke-width="4"/><rect x="16" y="34" width="42" height="28" rx="6" fill="none" stroke="#fff" stroke-width="2" opacity=".85"/><text x="37" y="46" text-anchor="middle" font-size="11.5" font-weight="900" fill="#14461c" font-family="system-ui,Arial,sans-serif" letter-spacing=".8">BACK</text><text x="37" y="60" text-anchor="middle" font-size="11.5" font-weight="900" fill="#14461c" font-family="system-ui,Arial,sans-serif" letter-spacing=".8">SOON</text><ellipse cx="173" cy="156.5" rx="14" ry="3.4" fill="#000" opacity=".18"/><clipPath id="i6-b"><circle cx="173" cy="144" r="12"/></clipPath><circle cx="173" cy="144" r="12" fill="#fbfbf6"/><g clip-path="url(#i6-b)" stroke="#14461c" stroke-linecap="round" stroke-linejoin="round"><polygon points="173,139.7 177.1,142.7 175.5,147.5 170.5,147.5 168.9,142.7" fill="#14461c" stroke-width="0.7"/><polygon points="177.7,137.5 175.9,132 180.6,128.6 185.3,132 183.5,137.5" fill="#14461c" stroke-width="0.7"/><polygon points="180.6,146.5 185.3,143.1 189.9,146.5 188.2,152 182.4,152" fill="#14461c" stroke-width="0.7"/><polygon points="173,152 177.7,155.4 175.9,160.9 170.1,160.9 168.3,155.4" fill="#14461c" stroke-width="0.7"/><polygon points="165.4,146.5 163.6,152 157.8,152 156.1,146.5 160.7,143.1" fill="#14461c" stroke-width="0.7"/><polygon points="168.3,137.5 162.5,137.5 160.7,132 165.4,128.6 170.1,132" fill="#14461c" stroke-width="0.7"/><path d="M173 139.7L173 136.2M173 136.2L166.8 135.5M173 136.2L179.2 135.5M177.1 142.7L180.4 141.6M180.4 141.6L179.2 135.5M180.4 141.6L183 147.2M175.5 147.5L177.6 150.3M177.6 150.3L183 147.2M177.6 150.3L173 154.5M170.5 147.5L168.4 150.3M168.4 150.3L173 154.5M168.4 150.3L163 147.2M168.9 142.7L165.6 141.6M165.6 141.6L163 147.2M165.6 141.6L166.8 135.5" fill="none" stroke-width="1"/><ellipse cx="168.4" cy="138" rx="3.4" ry="1.7" transform="rotate(-35 168.4 138)" fill="#fff" stroke="none" opacity=".75"/><path d="M161,145.8A12,12 0 0 0 181.4,153A13.8,13.8 0 0 1 161,145.8z" fill="#e1e6dc" stroke="none" opacity=".9"/></g><circle cx="173" cy="144" r="12" fill="none" stroke="#14461c" stroke-width="2.8"/><g transform="translate(-5 0)"><ellipse cx="112" cy="153" rx="46" ry="4.2" fill="#000" opacity=".16"/><rect x="84" y="56" width="6" height="42" fill="#fbfbf6" stroke="#14461c" stroke-width="3"/><rect x="114" y="56" width="6" height="38" fill="#fbfbf6" stroke="#14461c" stroke-width="3"/><rect x="93" y="68" width="8" height="28" rx="3.5" fill="#14461c"/><rect x="93" y="88" width="20" height="8" rx="3.5" fill="#14461c"/><rect x="80" y="98" width="74" height="30" rx="10" fill="#6fa800" stroke="#14461c" stroke-width="4"/><rect x="76" y="93" width="74" height="30" rx="10" fill="#fbfbf6" stroke="#14461c" stroke-width="4"/><path d="M83 116h14" stroke="#d7eca0" stroke-width="3.5" stroke-linecap="round"/><path d="M113 93V92a10 10 0 0 1 10-10h17a10 10 0 0 1 10 10v21a10 10 0 0 1-10 10h-17a10 10 0 0 1-10-10z" fill="#8fd400" stroke="#14461c" stroke-width="4"/><path d="M127 91v24M134 91v24M141 91v24" stroke="#14461c" stroke-width="2.6" stroke-linecap="round" opacity=".7"/><rect x="80" y="50" width="45" height="11" rx="5.5" fill="#8fd400" stroke="#14461c" stroke-width="3.6"/><path d="M96 50a6 6 0 0 1 12 0z" fill="#fbfbf6" stroke="#14461c" stroke-width="3" stroke-linejoin="round"/><path d="M102 38v-5M111 41l3.5-3.5M93 41l-3.5-3.5" stroke="#8fd400" stroke-width="2.4" stroke-linecap="round" fill="none"/><circle cx="97" cy="108" r="12.5" fill="#8fd400" stroke="#14461c" stroke-width="3"/><circle cx="94" cy="111" r="5.2" fill="none" stroke="#14461c" stroke-width="3" stroke-dasharray="2.05 2.05"/><circle cx="94" cy="111" r="4" fill="#14461c"/><circle cx="94" cy="111" r="1.6" fill="#8fd400"/><path d="M98 107L102.5 102.5" stroke="#14461c" stroke-width="5" stroke-linecap="round"/><path d="M98 107L102.5 102.5" stroke="#fbfbf6" stroke-width="2" stroke-linecap="round"/><path d="M100.2 99.8a3.6 3.6 0 1 1 5 5" fill="none" stroke="#14461c" stroke-width="2.4" stroke-linecap="round"/><circle cx="90" cy="138" r="15" fill="#14461c"/><circle cx="90" cy="138" r="10.5" fill="#8fd400"/><g class="i6-spin" stroke="#14461c" stroke-width="2.6" stroke-linecap="round"><path d="M90 130V146M82 138H98"/></g><circle cx="90" cy="138" r="3.4" fill="#fbfbf6" stroke="#14461c" stroke-width="2.2"/><circle cx="137" cy="136" r="17.5" fill="#8fd400" stroke="#14461c" stroke-width="4"/><circle cx="137" cy="136" r="9.5" fill="#fbfbf6" stroke="#14461c" stroke-width="3"/><g class="i6-spin" stroke="#14461c" stroke-width="2.4" stroke-linecap="round"><path d="M137 130.5V141.5M131.5 136H142.5"/></g><path d="M126 125.5a15 15 0 0 1 8-5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".8"/></g><circle class="i6-puff" cx="61" cy="146" r="5.2" fill="#fff" stroke="#14461c" stroke-width="2"/><circle class="i6-puff" cx="53" cy="141" r="3.6" fill="#fff" stroke="#14461c" stroke-width="2"/><circle class="i6-puff" cx="64" cy="136" r="3.2" fill="#fff" stroke="#14461c" stroke-width="2"/><path d="M152,38Q153.8,46.2 162,48Q153.8,49.8 152,58Q150.2,49.8 142,48Q150.2,46.2 152,38z" fill="#8fd400"/><path d="M178,90Q179.1,94.9 184,96Q179.1,97.1 178,102Q176.9,97.1 172,96Q176.9,94.9 178,90z" fill="#b9e04a"/><path class="i6-puff" d="M26,98Q27.1,102.9 32,104Q27.1,105.1 26,110Q24.9,105.1 20,104Q24.9,102.9 26,98z" fill="#b9e04a"/><circle cx="172" cy="68" r="2.8" fill="#d7eca0"/><circle cx="20" cy="90" r="3" fill="#8fd400"/><circle cx="130" cy="30" r="2.6" fill="#d7eca0"/></svg>';
  const EMPTY = (text, btn) => `<div class="em">${ILL_E}<h3>${text}</h3>${btn ? '<div class="btn eb" data-go="#/">Browse categories</div>' : ''}</div>`;
  const FOOT = '<div class="foot">18+ &middot; Tips are opinions, not guarantees. Bet responsibly.</div>';
const SPN = '<svg class="spn" viewBox="0 0 36 36" aria-label="Loading">' + [0,1,2,3,4,5,6,7].map(i => `<line x1="18" y1="3.5" x2="18" y2="10.5" transform="rotate(${i * 45} 18 18)" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>`).join('') + '</svg>';
  // The spinner is only for the categories (home, the Categories list and opening a category); other pages keep the plain skeleton cards.
  // betPawa style: the content area is blank and one small spinner sits in the middle (it only appears if loading takes a moment)
  const skel = () => `<div class="lw"><div class="ld">${SPN}</div></div>`;
  const homeSkel = skel;

  const app = $('app');
  let cur = { seq: 0 };
  // A quiet refresh (live update / timer) keeps what is on screen until the new page is ready, keeps the scroll position, and never swaps a list for an error.
  let quietSeq = 0, quietNext = false;
  let lastHtml = '';
  const SK_RE = /class="lw"|class="nw nwk"|class="skl"/;   // a loading placeholder
  function page(html, onMount) {
    const quiet = quietSeq && quietSeq === cur.seq;
    // A background refresh never swaps what is on screen for a placeholder, and does nothing at all when nothing changed (so nothing flashes or replays its fade-in).
    if (quiet && SK_RE.test(html)) return;
    const sig = html.replace(/ rv"/g, '"'); if (quiet && sig === lastHtml) return;
    if (!quiet && sig === lastHtml && SK_RE.test(html) && app.querySelector('.lw, .nwk')) return;   // the same loader is already showing: leave it running (redrawing it restarts its fade-in, which looks like blinking)
    lastHtml = sig;
    const old = quiet && app.querySelector('.sc'), keep = old ? old.scrollTop : 0;
    app.innerHTML = html; const sc = app.querySelector('.sc'); if (sc) sc.scrollTop = keep; if (onMount) onMount();
  }
  const root = () => { if (!/^\/?(index\.html)?$/.test(location.pathname)) history.replaceState(null, '', '/'); };   // on an unknown address (/nope) the bar must still work
  function wire() {
    const pr = $('promo'); if (pr && PROMO && PROMO.cat) pr.addEventListener('click', () => { root(); location.hash = '#/c/' + PROMO.cat; });
    app.querySelectorAll('[data-go]').forEach(e => { if (e.__g) return; e.__g = 1; e.addEventListener('click', () => { root(); location.hash = e.getAttribute('data-go'); }); });
    app.querySelectorAll('[data-back]').forEach(e => { if (e.__b) return; e.__b = 1; e.addEventListener('click', () => { const f = e.getAttribute('data-back') || ''; if (history.length > 1) history.back(); else location.hash = f.charAt(0) === '#' ? f : '#/'; }); });
    const nx = $('nx'); if (nx) nx.addEventListener('click', () => { if (nx.__go) return; nx.__go = 1; app.querySelectorAll('.top,.sc').forEach(e => { e.classList.remove('sl'); e.classList.add('slo'); }); setTimeout(() => { root(); location.replace(lastOutside); }, 250); });
    const tg = $('tg'); if (tg) tg.addEventListener('click', () => { if (tg.__sw) return; tg.__sw = 1; setTimeout(() => { tg.__sw = 0; }, 800); themeSwap(tg, () => { THEME = THEME === 'light' ? 'dark' : 'light'; lsSet('kt_theme', THEME); applyTheme(); document.querySelectorAll('#tg').forEach(e => { e.innerHTML = ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17); }); }); });
  }
  // The error page: our own 500 picture, a heading, the reason, and a solid lime Refresh page button. Used by every page that cannot load, and by History.
  const ERRBOX = m => `<div class="e4 e5">${ILL_500}<h3>Sorry, something went wrong</h3><p>${esc(m)}</p><div class="btn eb" id="retry">${RFR}Refresh page</div></div>`;
  const failView = (m, retry) => { if (maintOn || (quietSeq && quietSeq === cur.seq)) return; page(head('pawa<b>Tips</b>', TG()) + `<div class="sc">${ERRBOX(m)}</div>` + nav('home')); wire(); const r = $('retry'); if (r) r.onclick = retry; };

  // ---------- screens ----------
  let banT = null;
  const bannerHtml = list => (list && list.length) ? `<div class="bn" id="bn">${list.map((b, i) => `<img src="/b/${esc(b.id)}" alt="" class="${i === 0 ? 'on' : ''}" ${i === 0 ? '' : 'loading="lazy"'}>`).join('')}${list.length > 1 ? `<div class="dots">${list.map((b, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>` : '';
  function startBanners() {
    clearInterval(banT); const bn = $('bn'); if (!bn) return; const im = bn.querySelectorAll('img'), dt = bn.querySelectorAll('.dots i'); if (im.length < 2) return; let k = 0;
    banT = setInterval(() => { if (!document.body.contains(bn)) return clearInterval(banT); im[k].classList.remove('on'); dt[k].classList.remove('on'); k = (k + 1) % im.length; im[k].classList.add('on'); dt[k].classList.add('on'); }, 4500);
  }
  async function vHome(seq) {
    page(head('pawa<b>Tips</b>', HELPB + TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">${homeSkel()}</div>` + nav('home')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const cats = d.categories;   // free categories are listed here too (a FREE tag instead of a price); the VIP tab shows only paid ones
    page(head('pawa<b>Tips</b>', HELPB + TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">
${bannerHtml(d.banners)}
<h2>Categories <small>Pay once per category</small></h2>${cats.length ? cats.map(CR).join('') : EMPTY('There are no categories yet.')}${d.footerNotice ? FOOT : ''}</div>` + nav('home')); wire(); startBanners();
  }
  async function vVip(seq) {
    page(head('VIP', TG()) + `<div class="sc">${skel(1)}</div>` + nav('crown')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const v = d.categories.filter(c => !c.free);   // every paid category is a VIP category, no switch to flip
    page(head('VIP', TG()) + `<div class="sc"><div style="height:10px"></div>${v.length ? v.map(CR).join('') : EMPTY('There are no VIP tips yet.', 1)}${d.footerNotice ? FOOT : ''}</div>` + nav('crown')); wire();
  }
  async function vFree(seq, which) {
    page(head('Free tips', TG()) + `<div class="sc">${skel()}</div>` + nav('gift')); wire();
    let d; try { d = await api('/free' + (which ? '?day=' + (which === 'y' ? 'yesterday' : which) : '')); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    if (d.single) return vCategory(seq, d.single.category.id, which, true, d.single);   // the free category: Today / Yesterday / earlier days, booking code and link, like VIP
    page(head('Free tips', TG()) + `<div class="sc"><div style="height:2px"></div>${(d.groups || []).length ? d.groups.map(x => SLIP(x.games, d.today, x.totalOdds, x.category.name)).join('') : EMPTY('There are no free tips today yet.', 1)}</div>` + nav('gift')); wire();
  }
  const fdate = ms => { const t = new Date(Number(ms) + 3 * 3600000); return isNaN(t) ? '' : t.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()] + ' ' + t.getUTCFullYear(); };   // Uganda date, 'Sep' like everywhere else (the browser's en-GB gives 'Sept')
  // The News page slides in from the right edge (and back out to the right) (still a full page); the bottom bar stays put. Not replayed for a theme toggle or the 60-second refresh.
  let noSlide = false, lastOutside = '#/', keepUnder = false;   // lastOutside: the page the X on News / the History sheet returns to
  // The card keeps one size (16:9). The whole picture sits inside it; a soft blurred copy fills any spare space, so nothing is cut off.
  const nwSkel = () => '<div style="height:10px"></div>' + [0, 1, 2].map(() => '<div class="nw nwk"><div class="np"></div><div class="nb"><i class="skl" style="width:28%"></i><i class="skl" style="width:92%;height:15px;margin-top:9px"></i><i class="skl" style="width:68%;margin-top:9px"></i></div></div>').join('');
  const quietNow = seq => !!quietSeq && quietSeq === seq;
  // News cards: each card rises into place as it scrolls into view (a short stagger), its picture fades in and settles, and a press / hover gives feedback.
  // A quiet refresh (live update) never replays any of it. Only transform and opacity are animated, and "reduce motion" turns it all off in CSS.
  let nwIO = null;
  function animNews() {
    if (nwIO) { nwIO.disconnect(); nwIO = null; }
    const sc = app.querySelector('.sc'); if (!sc) return;
    sc.querySelectorAll('.np img').forEach(im => { const ok = () => { im.classList.add('lded'); im.parentNode.classList.add('dn'); }; if (im.complete && im.naturalWidth) ok(); else { im.addEventListener('load', ok, { once: true }); im.addEventListener('error', () => { im.parentNode.classList.add('er'); }, { once: true }); } });
    const cards = sc.querySelectorAll('.nw.rv:not(.in)'); if (!cards.length) return;
    if (!('IntersectionObserver' in window)) { cards.forEach(c => c.classList.add('in')); return; }
    let batch = 0, bt = 0;
    nwIO = new IntersectionObserver(es => {
      es.filter(e => e.isIntersecting).forEach(e => { const c = e.target; nwIO.unobserve(c); c.style.setProperty('--d', Math.min(batch++, 5) * 70 + 'ms'); c.classList.add('in'); });
      clearTimeout(bt); bt = setTimeout(() => { batch = 0; }, 150);
    }, { root: sc, threshold: 0.06, rootMargin: '0px 0px -3% 0px' });
    cards.forEach(c => nwIO.observe(c));
  }
  async function vNews(seq) {
    const slide = !noSlide; noSlide = false;
    page(head('News', TG() + NX()) + `<div class="sc">${nwSkel()}</div>`); wire();
    const t0 = Date.now(); if (slide) app.querySelectorAll('.top,.sc').forEach(e => e.classList.add('sl'));
    let d; try { d = await api('/news'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (slide && Date.now() - t0 < 320) await new Promise(r => setTimeout(r, 320 - (Date.now() - t0)));   // let the slide finish before the cards replace the skeleton
    if (seq !== cur.seq) return; const q = quietNow(seq); seenNews(d.news);
    page(head('News', TG() + NX()) + `<div class="sc"><div style="height:10px"></div>${d.news.length ? d.news.map(n => `<div class="nw${q ? '' : ' rv'}" data-go="#/n/${esc(n.id)}">${n.img ? `<div class="np"><img class="bgi" src="/n/${esc(n.id)}?v=${n.img}" alt="" aria-hidden="true" loading="lazy" decoding="async"><img class="fgi" src="/n/${esc(n.id)}?v=${n.img}" alt="" loading="lazy" decoding="async"></div>` : ''}<div class="nb"><small>${esc(fdate(n.at))}</small><b>${esc(n.title)}</b><p>${esc(n.excerpt)}</p></div></div>`).join('') : EMPTY('There is no news yet.')}</div>`); wire(); animNews();
  }
  async function vArticle(seq, id) {
    page(head('News', TG() + NX(), true) + `<div class="sc"><div class="ap"></div><div class="ab"><i class="skl" style="width:26%"></i><i class="skl" style="width:90%;height:22px;margin-top:12px"></i><i class="skl" style="width:96%;margin-top:14px"></i><i class="skl" style="width:88%;margin-top:9px"></i><i class="skl" style="width:60%;margin-top:9px"></i></div></div>`); wire();
    let d; try { d = await api('/news/' + id); } catch (e) { return seq === cur.seq && failView(e.message, () => { location.hash = '#/news'; }); }
    if (seq !== cur.seq) return; const a = d.article;
    // Paragraphs (a blank line between them) rise in one after another; single line breaks inside a paragraph are kept exactly as typed.
    const paras = String(a.body).split('\n\n').map((t, i) => `<p class="up" style="--d:${Math.min(i, 8) * 70 + 260}ms">${esc(t)}</p>`).join('');
    page(head('News', TG() + NX(), true) + `<div class="sc">${a.img ? `<div class="ap"><img class="bgi" src="/n/${esc(a.id)}?v=${a.img}" alt="" aria-hidden="true"><img class="fgi" src="/n/${esc(a.id)}?v=${a.img}" alt=""></div>` : ''}<div class="ab"><small class="up" style="--d:120ms">${esc(fdate(a.at))}</small><h1 class="up" style="--d:180ms">${esc(a.title)}</h1><div class="at">${paras}</div></div></div>`); wire();
    app.querySelectorAll('.ap img').forEach(im => { const ok = () => { im.classList.add('lded'); im.parentNode.classList.add('dn'); }; if (im.complete && im.naturalWidth) ok(); else { im.addEventListener('load', ok, { once: true }); im.addEventListener('error', () => { im.parentNode.classList.add('er'); }, { once: true }); } });
  }
  // ---------- Help page and the Help Centre documents ----------
  const HELP_DOCS = [['rules', 'Rules', 'book'], ['faq', 'FAQ', 'faq'], ['about', 'About pawaTips', 'info'], ['terms', 'Terms & Conditions', 'doc'], ['privacy', 'Privacy Policy', 'shield'], ['cookies', 'Cookie Policy', 'cookie']];
  let helpC = null, docsP = null;
  const safeUrl = u => /^(https:\/\/|mailto:)/.test(String(u)) ? String(u) : '';
  const contactCard = h => {
    const r = []; if (h && h.whatsapp) r.push(['WhatsApp', 'Chat with us on WhatsApp', safeUrl(h.whatsapp), 'whatsapp']); if (h && h.telegram) r.push(['Telegram', 'Drop us a message on Telegram', safeUrl(h.telegram), 'telegram']); if (h && h.email) r.push(['Email', esc(h.email), safeUrl('mailto:' + h.email), 'mail']);
    const rows = r.filter(x => x[2]).map((x, i) => `<a class="hr" style="--i:${i}" href="${esc(x[2])}" target="_blank" rel="noopener noreferrer"><span class="hi">${ic(x[3], 'currentColor', 22)}</span><span class="hm"><b>${x[0]}</b><small>${x[1]}</small></span><span class="ha">${ic('ext', 'currentColor', 18)}</span></a>`).join('');
    return rows ? `<div class="hcard">${rows}</div>` : '';
  };
  // "Get the app": one tap installs it, one tap turns notifications on or off. No instructions: a short message appears only if the phone cannot.
  const appCard = () => {
    const K = window.KTA, st = K ? K.state() : { installed: false, push: 'unsupported' };
    const row = (i, ic2, t, sub, act, key) => `<div class="hr" style="--i:${i}" data-app="${key}" role="button" tabindex="0"><span class="hi">${ic(ic2, 'currentColor', 22)}</span><span class="hm"><b>${t}</b><small>${sub}</small></span><span class="ha">${act}</span></div>`;
    const sw = on => `<span class="nsw${on ? ' on' : ''}"><i></i></span>`;
    return row(3, 'phone', 'Install the app', st.installed ? 'Installed on this phone' : 'Add pawaTips to your phone.', st.installed ? '' : '<span class="nbt">Install</span>', 'install')
      + row(4, 'bell', 'Notifications', 'News and won tickets.', sw(st.push === 'on'), 'push');
  };
  function wireApp() {
    const box = $('happ'); if (!box || box.__w) return; box.__w = 1; const K = window.KTA; if (!K) return;
    const redraw = () => { const b = $('happ'); if (b) b.innerHTML = appCard(); };
    const act = async e => { const r = e.target.closest('[data-app]'); if (!r) return; const k = r.getAttribute('data-app');
      if (k === 'install') await K.tapInstall(); else if (k === 'push') await K.tapPush(); redraw(); };
    box.addEventListener('click', act); box.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(e); } });
    K.on(() => redraw());
  }
  async function vHelp(seq) {
    const q = quietNow(seq);
    // A background refresh of the Help page only refreshes the contact buttons in place: the rest never changes, so it is never redrawn.
    if (q && app.querySelector('#happ') && app.querySelector('#hct')) { try { const d = await api('/help'); helpC = d.help || null; if (seq === cur.seq && $('hct')) { const h = contactCard(helpC); if ($('hct').innerHTML !== h) $('hct').innerHTML = h; } } catch (_) {} return; }
    page(head('Help', TG(), '#/') + `<div class="sc${q ? ' nq' : ''}"><p class="hint">We are here to help. Reach us in a tap, or find a quick answer below.</p><div id="hct">${helpC ? contactCard(helpC) : ''}</div><div class="hlb">Get the app</div><div class="hcard" id="happ">${appCard()}</div><div class="hlb">Help Centre</div><div class="hcard">${HELP_DOCS.map((x, i) => `<div class="hr" style="--i:${i + 3}" data-go="#/help/${x[0]}"><span class="hi">${ic(x[2], 'currentColor', 22)}</span><span class="hm"><b>${x[1]}</b></span><span class="ha">${ic('next', 'currentColor', 18)}</span></div>`).join('')}</div></div>` + nav('home')); wire();
    wireApp(); if (window.KTA) window.KTA.refresh();
    try { const d = await api('/help'); helpC = d.help || null; if (seq === cur.seq && $('hct')) { const h = contactCard(helpC); if (!$('hct').innerHTML || $('hct').innerHTML !== h) $('hct').innerHTML = h; } } catch (_) {}
  }
  function loadDocs() {
    if (window.KT_DOCS) return Promise.resolve(window.KT_DOCS);
    if (!docsP) docsP = new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = '/legal.js'; sc.onload = () => window.KT_DOCS ? ok(window.KT_DOCS) : no(new Error('x')); sc.onerror = () => no(new Error('x')); document.head.appendChild(sc); }).catch(e => { docsP = null; throw e; });
    return docsP;
  }
  const docSkel = () => '<div class="dc"><i class="skl" style="width:55%;height:24px"></i><i class="skl" style="width:34%;margin-top:12px"></i><i class="skl" style="width:96%;margin-top:22px"></i><i class="skl" style="width:90%;margin-top:9px"></i><i class="skl" style="width:80%;margin-top:9px"></i><i class="skl" style="width:93%;margin-top:26px"></i><i class="skl" style="width:70%;margin-top:9px"></i></div>';
  async function vDoc(seq, key) {
    const meta = HELP_DOCS.find(x => x[0] === key); if (!meta) return v404(seq);
    page(head('Help', TG(), '#/help') + `<div class="sc">${docSkel()}</div>` + nav('home')); wire();
    let D; try { D = await loadDocs(); } catch (e) { return seq === cur.seq && failView('This page could not load. Check your connection and try again.', route); }
    if (seq !== cur.seq) return; const d = D[key]; if (!d) return v404(seq);
    const paras = (arr, c) => (arr || []).map(t => `<p${c ? ` class="${c}"` : ''}>${esc(t)}</p>`).join('');
    let body;
    if (d.faq) body = d.s.map((x, i) => `<div class="fq" id="fq${i}"><div class="fqh" role="button" tabindex="0" aria-expanded="false" data-q="${i}"><span>${esc(x.h)}</span>${ic('next', 'currentColor', 18)}</div><div class="fqa"><div>${paras(x.p)}</div></div></div>`).join('');
    else body = (d.s.length >= 5 ? `<div class="toc"><b>On this page</b>${d.s.map((x, i) => `<a data-s="${i}"><i>${i + 1}</i><span>${esc(x.h)}</span></a>`).join('')}</div>` : '')
      + d.s.map((x, i) => `<section class="ds" id="ds${i}"><h3 class="dh"><i>${i + 1}</i><span>${esc(x.h)}</span></h3>${paras(x.p)}${x.l ? `<ul>${x.l.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${paras(x.q)}</section>`).join('');
    page(head('Help', TG(), '#/help') + `<div class="sc"><div class="dc"><h1>${esc(d.title)}</h1><small>Last updated: ${esc(d.updated)}</small><p class="in">${esc(d.intro)}</p>${body}<div class="btn alt dend" data-go="#/help">Need help? Contact us</div></div></div>` + nav('home')); wire();
    app.querySelectorAll('[data-s]').forEach(e => e.addEventListener('click', () => { const t = $('ds' + e.getAttribute('data-s')); if (t) t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }));
    const tog = e => { const it = e.currentTarget.parentNode, on = !it.classList.contains('open'); it.classList.toggle('open', on); e.currentTarget.setAttribute('aria-expanded', on ? 'true' : 'false'); };
    app.querySelectorAll('[data-q]').forEach(e => { e.addEventListener('click', tog); e.addEventListener('keydown', k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); tog(k); } }); });
  }
  async function vCategory(seq, id, which, fr, pre) {   // which: '' = today, 'y' = yesterday, 'YYYY-MM-DD' = an earlier day; fr: the Free tips tab (the free category drawn as a category: no back arrow, Free tips bar, days switch inside #/free)
    const base = fr ? '#/free' : '#/c/' + id, NV = fr ? 'gift' : 'home';
    let d = pre;   // the Free tips tab already has the answer (one request, one loader)
    if (!d) { page((fr ? head('Free tips', TG()) : head('&nbsp;', TG(), true)) + `<div class="sc">${skel(1)}</div>` + nav(NV)); wire();
      try { d = await api('/category/' + encodeURIComponent(id) + (which ? '?day=' + (which === 'y' ? 'yesterday' : which) : '')); } catch (e) { return seq === cur.seq && failView(e.message, route); } }
    if (seq !== cur.seq) return;
    if (which && which !== 'y' && d.day !== which) which = '';   // the server did not accept that date (made up or in the future): show today
    const yest = !!which;
    const c = d.category, n = d.games.length, title = fr ? 'Free tips' : esc(c.name) + (c.hot ? FL : '');
    let body = '', cta = '', right = TG();
    const segHtml = SEG(which || 't', d.days, d.yday);
    if (yest) {
      body = n ? SLIP(d.games, d.day, d.totalOdds, c.name) : EMPTY('There are no tips in this category yet.', 1);
    } else if (!n) {
      body = EMPTY('There are no tips in this category yet.', 1);
    } else if (d.unlocked) {
      const open = d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : '';
      const ph = d.phone ? '0' + d.phone.slice(0, 3) + ' ' + d.phone.slice(3, 6) + ' ' + d.phone.slice(6) : '';
      if (!fr) right = `<div class="pill">${ic('check', '#a0e31a', 14)}${c.free ? 'Free' : 'Unlocked'}</div>`;
      body = SLIP(d.games, d.day, d.totalOdds, c.name)
      + (d.code ? `<div class="code" style="border-style:solid"><div class="row"><div class="lg">betPawa booking code</div>${ph ? `<div class="lg">Texted to ${esc(ph)}</div>` : ''}</div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${open}</div>` : '')
        + (d.orderId ? `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div>` : '');
    } else {
      body = SLIPL(d.games, d.day, d.totalOdds, c.name)
        + (d.hasCode ? `<div class="code"><div class="lg">betPawa booking code</div><div class="c" style="color:var(--m)">&bull;&bull;&bull;&bull;&bull;&bull;</div></div>` : '');
      cta = CTA(`Unlock all ${n} tip${n === 1 ? '' : 's'} &middot; ${ugx(c.price)}`);
    }
    page((fr ? head(title, right) : head(title, right, true)) + `<div class="sc"><div class="sgw" id="sgw">${segHtml}</div>${body}</div>${cta}` + nav(NV), () => {
      wire();
      // Yesterday/Today slide away while scrolling down (more room for the games) and come back on any scroll up
      const scEl = app.querySelector('.sc'), sg = $('sgw'); if (scEl && sg) { let last = 0; scEl.addEventListener('scroll', () => { const t = scEl.scrollTop, dlt = t - last; if (t <= 24 || dlt < -4) sg.classList.remove('hide'); else if (dlt > 4) sg.classList.add('hide'); last = t; }, { passive: true }); }
      app.querySelectorAll('[data-seg]').forEach(e => e.addEventListener('click', () => { const v = e.getAttribute('data-seg'), nw = v === 't' ? '' : v; if (nw !== (which || '')) location.replace(base + (nw ? '?d=' + nw : '')); }));   // replace, not push: switching Yesterday/Today many times must not pile up Back steps
      
      { const sg2 = app.querySelector('.seg.many'), on = sg2 && sg2.querySelector('.on'); if (sg2 && on) sg2.scrollLeft = Math.max(0, on.offsetLeft - (sg2.clientWidth - on.offsetWidth) / 2); }   // the chosen day is centred when there are many
      const cb = $('cta'); if (cb) cb.onclick = () => openSheet(c, d.todayGames || d.games.length || 0, () => { location.hash = base; route(); });
      const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      const ag = $('again'); if (ag) ag.onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }
  function copyText(t) { const ok = () => toast('Copied ' + t); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => fallback()); else fallback(); function fallback() { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); ok(); } catch (_) { toast(t); } a.remove(); } }

  // ---------- unlock sheet (pay with mobile money) ----------
  let sheetEl = null, pollT = null, hsEl = null, recEl = null;
  let kickPoll = null;
  function closeSheet() { clearTimeout(pollT); pollT = null; kickPoll = null; if (sheetEl) { sheetEl.remove(); sheetEl = null; } if (hsEl) { hsEl.remove(); hsEl = null; } if (recEl) { recEl.remove(); recEl = null; } }
  // The unlock sheet is laid out like betPawa's deposit pages: choose MTN or Airtel, then the number, the fixed amount and a green button, with the instructions underneath.
  const NETS = { mtn: { name: 'MTN', pre: /^0?7[678]\d/ }, airtel: { name: 'Airtel', pre: /^0?7[045]\d/ } };
  const nat = v => { let d = String(v == null ? '' : v).replace(/\D/g, ''); if (d.startsWith('256') && d.length > 9) d = d.slice(3); return d; };   // +256 772 000 111 / 256772000111 -> 772000111
  // The real MTN MoMo and Airtel Money logos (the owner's pictures, cropped square with their own background colour).
  const NLOGO = {
    mtn: '<img src="/net-mtn.png" alt="MTN MoMo" width="156" height="156" draggable="false">',
    airtel: '<img src="/net-airtel.png" alt="Airtel Money" width="156" height="156" draggable="false">'
  };
  const DOTS = '<span class="dts"><i>.</i><i>.</i><i>.</i></span>';   // one more dot every second, then back to one
  function openSheet(c, n, done) {
    closeSheet();
    sheetEl = document.createElement('div');
    const closeNow = () => { if (sheetEl.__busy && !sheetEl.__wait) return; const el = sheetEl; el.querySelector('.sheet').classList.add('sdn'); $('dim').classList.add('fout'); setTimeout(() => { if (sheetEl === el) closeSheet(); }, 190); };
    const render = (inner, slide) => { const first = !sheetEl.__shown; sheetEl.__shown = 1; sheetEl.innerHTML = `<div class="dim${first ? ' fin' : ''}" id="dim"></div><div class="sheet tall${first || slide ? ' sup' : ''}"><div class="grab"></div><div class="pmx" id="pmx" aria-label="Close">${ic('x', 'currentColor', 16)}</div>${inner}</div>`; $('dim').onclick = closeNow; $('pmx').onclick = closeNow; };
    document.body.appendChild(sheetEl);
    const num = String(c.price).replace(/\B(?=(\d{3})+(?!\d))/g, ','), saved = (lsGet('kt_phone') || '').replace(/\D/g, '').slice(-9);
    let net = null, typed = saved;   // what was typed stays when going back to the network list
    const pick = () => {
      net = null;
      render(`<div class="pmt">Buying pawaTips</div><div class="pms">You can easily buy your pawaTips using Mobile Money.</div>
<div class="pmw"><b>${esc(c.name)}</b><span>${n} tip${n === 1 ? '' : 's'}</span><span>${ugx(c.price)}</span></div>
<div class="pml">Select your payment method</div>
${['mtn', 'airtel'].map(k => `<div class="pmc" data-net="${k}"><div class="nl" data-n="${k}">${NLOGO[k]}</div><div class="mid"><b>${NETS[k].name}</b><small>Pay ${ugx(c.price)}</small></div>${ic('next', 'currentColor', 18)}</div>`).join('')}`);
      sheetEl.querySelectorAll('[data-net]').forEach(e => e.onclick = () => { net = e.getAttribute('data-net'); form('', true); });
    };
    const form = (err, slide) => {   // slide: the number page rises from the bottom when it follows the network list; an error redraw stays put
      render(`<div class="pmb" id="pmb">${ic('back', 'currentColor', 18)}<span>Use a different payment method</span></div>
<div class="pmt">Pay using ${NETS[net].name}</div><div class="pms">Simply enter your mobile money number below. Make sure that you have a mobile money account and enough funds to pay.</div>
<div class="pcard"><div class="pnum"><div class="nl s" data-n="${net}">${NLOGO[net]}</div><div class="pf2"><small>Your mobile number</small><div class="pin"><span>+256</span><input id="ph" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="16" placeholder="772 000 111" value="${esc(typed)}"></div></div></div>
<div class="perr${err ? ' box' : ''}" id="perr">${err ? esc(err) : ''}</div>
<div class="pam"><span>Amount</span><span class="mut">Fixed price</span></div><div class="pamf"><span class="cur">UGX</span><span class="val">${num}</span></div><div class="pmm">All ${n} tip${n === 1 ? '' : 's'} in ${esc(c.name)}</div>
<div class="btn dis" id="pay">Pay ${ugx(c.price)}</div></div>
<div class="pmn"><b>What happens next?</b>Confirm the payment request on your phone and your tips unlock here.</div>
<div class="pmn"><b>Note:</b>The tips, the betPawa booking code and the link are also texted to this number.</div>
<div class="pmk"><div class="ck"><i>${ic('check', '#112500', 12)}</i>All ${n} tip${n === 1 ? '' : 's'}, readable straight away</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>betPawa booking code and link</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>A copy texted to your number</div></div>`, slide);
      const ph = $('ph'), pay = $('pay'), pe = $('perr');
      const check = typing => { const v = nat(ph.value), okLen = /^0?7\d{8}$/.test(v), mine = NETS[net].pre.test(v); let m = ''; if (okLen && !mine) m = 'That looks like ' + (net === 'mtn' ? 'an Airtel' : 'an MTN') + ' number. Choose ' + (net === 'mtn' ? 'Airtel' : 'MTN') + ' instead, or use a ' + NETS[net].name + ' number.'; if (m) { pe.textContent = m; pe.classList.remove('box'); } else if (typing) { pe.textContent = ''; pe.classList.remove('box'); } pay.classList.toggle('dis', !(okLen && mine)); return okLen && mine; };
      ph.addEventListener('input', () => { typed = ph.value; check(true); }); check(); $('pmb').onclick = () => { if (!sheetEl.__busy) pick(); };
      pay.onclick = () => { if (pay.classList.contains('dis') || sheetEl.__busy) return; start(nat(ph.value)); };
    };
    async function start(phone) {
      const sh = sheetEl; lsSet('kt_phone', phone); sheetEl.__busy = true; const pay = $('pay'); pay.classList.add('busy', 'dis'); pay.innerHTML = 'Processing' + DOTS; sheetEl.querySelector('.pcard').classList.add('proc'); $('perr').textContent = ''; $('perr').classList.remove('box'); $('ph').disabled = true; const pb = $('pmb'); if (pb) pb.style.opacity = '.4';
      let r; try { r = await api('/pay', { method: 'POST', body: { device: DEV, categoryId: c.id, phone } }); } catch (e) { if (sheetEl !== sh) return; sheetEl.__busy = false; return form(e.message); }
      if (sheetEl !== sh) return;   // closed while the request was on its way: the order is kept and still settles in the background
      poll(r.orderId, Date.now());
    }
    function poll(id, t0) {
      sheetEl.__wait = 1;   // the prompt is on the phone: the sheet stays on the same page showing Processing, and can be closed
      const sh = sheetEl, tick = async () => {
        if (!sheetEl || sheetEl !== sh) return;
        let s; try { s = await api('/order/' + id); } catch (_) { if (sheetEl !== sh) return; if (Date.now() - t0 > 4 * 60000) { sheetEl.__busy = false; sheetEl.__wait = 0; return form('We could not reach the server. If money left your phone, your tips will still unlock and be texted to you.'); } pollT = setTimeout(tick, 3000); return; }
        if (sheetEl !== sh) return;
        if (s.status === 'paid') { sheetEl.__busy = false; closeSheet(); toast('Unlocked. The tips are also texted to your number.'); done(); return; }
        if (s.status === 'failed') { sheetEl.__busy = false; sheetEl.__wait = 0; return form(s.message || 'The payment was not completed.'); }
        if (Date.now() - t0 > 4 * 60000) { sheetEl.__busy = false; sheetEl.__wait = 0; return form('We did not get the payment confirmation. If money left your phone, your tips will still unlock and be texted to you.'); }
        pollT = setTimeout(tick, 1600);   // the server asks the provider at most every 1.5 s, so this is as fast as it can usefully be
      };
      kickPoll = () => { if (sheetEl !== sh || !pollT) return; clearTimeout(pollT); pollT = setTimeout(tick, 0); };
      pollT = setTimeout(tick, 1200);
    }
    pick();
  }

  // ---------- history ----------
  let HF = 'all';
  // History opens as a bottom sheet that slides up over the page behind it (that page stays; the X slides the sheet down and returns to it).
  async function vHistory(seq) {
    closeSheet();
    if (!app.firstElementChild) vHome(seq);
    hsEl = document.createElement('div'); document.body.appendChild(hsEl);
    const box = hsEl;
    const shut = () => { if (box.__go) return; box.__go = 1; box.querySelector('.hsh').classList.add('dn'); box.querySelector('.dim').classList.add('dn'); setTimeout(() => { keepUnder = true; root(); location.replace(lastOutside); }, 240); };
    box.innerHTML = `<div class="dim hdim"></div><div class="hsh"><div class="hh"><div class="ht">History</div><div class="hx" aria-label="Close">${ic('x', 'currentColor', 16)}</div></div><div class="hsc">${skel()}</div></div>`;
    box.querySelector('.hx').onclick = shut; box.querySelector('.dim').onclick = shut;
    const body = box.querySelector('.hsc');
    let d; try { d = await api('/history'); } catch (e) { if (seq !== cur.seq) return; body.innerHTML = ERRBOX(e.message); $('retry').onclick = route; return; }
    if (seq !== cur.seq) return;
    const stat = o => o.status === 'pending' ? 'waiting' : (o.games === 0 || o.decided < o.games) ? 'pending' : (o.won * 2 > o.decided ? 'won' : 'lost');
    const when = o => { const ms = o.createdAt, t = new Date(ms + 3 * 3600000), day = t.toISOString().slice(0, 10), now = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), y = new Date(Date.now() + 3 * 3600000 - 86400000).toISOString().slice(0, 10); return day === now ? 'Today ' + t.toISOString().slice(11, 16) : day === y ? 'Yesterday' : dLong(day); };
    const draw = () => {
      const list = d.orders.filter(o => HF === 'all' || stat(o) === HF);
      const cards = list.map(o => {
        const s = stat(o), bars = o.bar.length ? o.bar.map(b => `<i class="${b === 'l' ? 'l' : b === 'p' ? 'p' : ''}"></i>`).join('') : '<i class="p"></i>';
        const line = s === 'waiting' ? 'Waiting for payment' : s === 'pending' ? `${o.games} tip${o.games === 1 ? '' : 's'} &middot; pending` : `<b style="color:var(--g);font-size:13px">${o.won} of ${o.decided} won</b>`;
        if (s !== 'waiting' && (o.slip || []).length) return `<div class="hc hso" data-go="#/o/${esc(o.id)}"><div class="hsoh"><span>Bought ${esc(when(o))}</span><span>${ugx(o.amount)}</span></div>${SLIP(o.slip, o.day, o.totalOdds, o.category.name)}</div>`;   // the same slip as the category page (trophy strip when every tip won)
        return `<div class="hc" ${s === 'waiting' ? '' : `data-go="#/o/${esc(o.id)}"`}><div class="row"><b>${esc(o.category.name)}${o.category.hot ? FL : ''}</b><span class="lg">${esc(when(o))}</span></div><div class="bar">${bars}</div><div class="row"><span class="lg">${line}</span><span class="lg">${ugx(o.amount)}</span></div></div>`;
      }).join('');
      const empty = d.orders.length ? EMPTY('There are no tips here.') : EMPTY('You have not unlocked any tips yet.', 1);
      body.innerHTML = `<div class="chips">${[['all', 'All'], ['won', 'Won'], ['lost', 'Lost'], ['pending', 'Pending']].map(([k, l]) => `<div class="chip ${HF === k ? 'on' : ''}" data-f="${k}">${l}</div>`).join('')}</div><div class="hl">${cards || empty}
<div class="card" style="margin-top:4px"><div class="tm">New phone or cleared browser?</div><div class="lg">We text a 4-digit code to your payment number to bring your tips back.</div><div class="btn alt" id="rec" style="margin-top:10px">Recover my tips</div></div></div>`;
      body.querySelectorAll('[data-go]').forEach(e => e.addEventListener('click', () => { location.hash = e.getAttribute('data-go'); }));
      body.querySelectorAll('[data-f]').forEach(e => e.addEventListener('click', () => { HF = e.getAttribute('data-f'); draw(); }));
      $('rec').onclick = openRecover;
    };
    draw();
  }
  function v404(seq) {
    page(head('pawa<b>Tips</b>', TG()) + `<div class="sc"><div class="e4">${ILL_404}<h3>Page not found</h3><p>The page you are looking for does not exist or has moved.</p><div class="btn eb" data-go="#/" data-home="1">Go to Home</div></div></div>` + nav('home')); wire();
    app.querySelectorAll('[data-home]').forEach(e => e.addEventListener('click', () => { if (location.pathname !== '/') history.replaceState(null, '', '/'); }, true));
  }
  function openRecover() {
    if (recEl) recEl.remove(); recEl = document.createElement('div'); recEl.className = 'recw'; document.body.appendChild(recEl); const mine = recEl, closeRec = () => { mine.remove(); if (recEl === mine) recEl = null; };
    const render = inner => { mine.innerHTML = `<div class="dim" id="dim"></div><div class="sheet"><div class="grab"></div>${inner}</div>`; mine.querySelector('.dim').onclick = closeRec; };
    let phone = (lsGet('kt_phone') || '').replace(/\D/g, '').slice(-9);
    const one = err => { render(`<div style="font-size:16px;font-weight:800">Recover my tips</div><div class="lbl">The number you paid with</div><div class="inp"><span class="pf">+256</span><input id="ph" type="tel" inputmode="numeric" maxlength="16" placeholder="772 000 111" value="${esc(phone)}"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="note">If this number has bought tips, we text it a 4-digit code.</div><div class="btn" id="go">Send me the code</div>`);
      $('go').onclick = async () => { const gb = $('go'); if (gb.__b) return; const p = nat($('ph').value); if (!/^0?7\d{8}$/.test(p)) return one('Enter a valid MTN or Airtel number.'); phone = p; gb.__b = 1; try { await api('/recover/request', { method: 'POST', body: { phone: p } }); } catch (e) { return one(e.message); } two(''); }; };
    const two = err => { render(`<div style="font-size:16px;font-weight:800">Enter the code</div><div class="note" style="text-align:left">If that number has bought tips, a 4-digit code is on its way. It works for 10 minutes.</div><div class="inp"><input id="cd" type="tel" inputmode="numeric" maxlength="4" placeholder="0000" style="letter-spacing:8px;font-size:22px;text-align:center"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="btn" id="ok" style="margin-top:12px">Bring my tips back</div>`);
      $('ok').onclick = async () => { const code = $('cd').value.trim(); if (!/^\d{4}$/.test(code)) return two('Enter the 4-digit code.'); try { const r = await api('/recover/confirm', { method: 'POST', body: { phone, code, device: DEV } }); lsSet('kt_phone', phone); closeRec(); toast(r.restored ? 'Your tips are back on this phone.' : 'Done. Nothing new to restore.'); route(); } catch (e) { two(e.message); } }; };
    one('');
  }
  async function vOrder(seq, id) {
    page(head('&nbsp;', TG(), true) + `<div class="sc">${skel()}</div>` + nav('hist')); wire();
    let d; try { d = await api('/order/' + encodeURIComponent(id) + '/tips'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const c = d.category, t = d.summary, n = d.games.length;
    page(head(esc(c.name) + (c.hot ? FL : ''), `<div class="pill">${esc(dLong(d.day))}</div>`, true) + `<div class="sc">`
      + SLIP(d.games, d.day, d.totalOdds, c.name)
      + (d.code ? `<div class="code" style="border-style:solid"><div class="row"><div class="lg">betPawa booking code</div></div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : ''}</div>` : '')
      + `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div></div>` + nav('hist'), () => {
      wire(); const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      $('again').onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }

  function route() {
    closeSheet(); clearInterval(banT); const seq = ++cur.seq; quietSeq = quietNext ? seq : 0; quietNext = false; const h = (location.hash || '#/').slice(1), q = h.indexOf('?'), p = q < 0 ? h : h.slice(0, q), qs = q < 0 ? '' : h.slice(q + 1);
    if (p !== '/news') noSlide = false;   // "no slide" belongs to one refresh of the News page only
    let m; if (!/^\/(news|n\/|history)/.test(p)) lastOutside = '#' + h;
    if (keepUnder) { keepUnder = false; if ('#' + h === lastOutside && app.firstElementChild) { startBanners(); return; } }
    if (!/^\/?(index\.html)?$/.test(location.pathname)) return v404(seq);
    if (p === '/' || p === '') vHome(seq);
    else if (p === '/vip') vVip(seq);
    else if (p === '/free') vFree(seq, ((/(?:^|&)d=(y|\d{4}-\d\d-\d\d)(?:&|$)/.exec(qs) || [])[1] || ''));
    else if (p === '/news') vNews(seq);
    else if ((m = /^\/n\/([a-f0-9-]{36})$/.exec(p))) vArticle(seq, m[1]);
    else if (p === '/help') vHelp(seq);
    else if ((m = /^\/help\/(rules|faq|about|terms|privacy|cookies)$/.exec(p))) vDoc(seq, m[1]);
    else if (p === '/history') vHistory(seq);
    else if ((m = /^\/c\/([A-Za-z0-9-]+)$/.exec(p))) vCategory(seq, m[1], ((/(?:^|&)d=(y|\d{4}-\d\d-\d\d)(?:&|$)/.exec(qs) || [])[1] || ''));
    else if ((m = /^\/o\/([A-Za-z0-9-]+)$/.exec(p))) vOrder(seq, m[1]);
    else v404(seq);
  }
  function applyPromo() {
    const old = $('promo'); if (old) old.remove(); const n = app.querySelector('.nav'); if (!n || !PROMO || !PROMO.text) return;
    n.insertAdjacentHTML('beforebegin', promoHtml()); const el = $('promo'); if (el && PROMO.cat) el.addEventListener('click', () => { location.hash = '#/c/' + PROMO.cat; });
  }
  async function loadPromo() { try { const r = await api('/promo'); PROMO = r.promo || null; try { localStorage.setItem('kt_promo', JSON.stringify(PROMO)); } catch (_) {} applyPromo(); } catch (_) {} }
  window.addEventListener('hashchange', route);
  route(); loadPromo(); loadUnread();
  // The start-up loader (#splash in index.html) shows 1.5 s and fades; the spinner then shows where the categories load.
  (function () {
    const sp = $('splash'), t0 = Date.now(); if (!sp) return;
    const done = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
    const tick = () => { const el = Date.now() - t0; if (el >= 1500) done(); else setTimeout(tick, 100); };
    tick();
  })();
  // Live updates: the server sends the NAME of what changed over one open connection, and the page quietly re-reads itself. The 60-second timer stays as a safety net.
  function softRefresh() {
    if (document.visibilityState !== 'visible' || sheetEl || hsEl || recEl) return;
    if (!/^#?\/?$|^#\/(vip|categories|free|news|help)$|^#\/[co]\/[A-Za-z0-9-]+(\?.*)?$/.test(location.hash || '#/')) return;
    noSlide = true; quietNext = true; route();
  }
  let refT = 0, refTries = 0;
  const refSoon = () => { clearTimeout(refT); refT = setTimeout(() => { if (app.querySelector('.lw') && refTries++ < 40) return refSoon(); refTries = 0; loadPromo(); loadUnread(); softRefresh(); }, 300); };   // a page that is still loading is never restarted: the refresh waits until it has shown
  (function live() {
    if (!window.EventSource) return; let es = null, first = true;
    const open = () => {
      if (es) es.close(); es = new EventSource('/api/stream');
      es.onopen = () => { if (first) first = false; else { chkMaint(); refSoon(); } };   // after a dropped connection, catch up
      es.onmessage = e => { let t = []; try { t = JSON.parse(e.data).t || []; } catch (_) {} if (t.indexOf('orders') >= 0 && kickPoll) kickPoll(); if (t.indexOf('settings') >= 0 || maintOn) chkMaint(); refSoon(); };
      es.onerror = () => { if (es && es.readyState === 2) { es.close(); es = null; setTimeout(() => { if (document.visibilityState === 'visible' && !es) open(); }, 4000); } };
    };
    open();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (es) { es.close(); es = null; } } else if (!es) { open(); first = false; chkMaint(); refSoon(); } });
  })();
  setInterval(() => { if (document.visibilityState === 'visible') { chkMaint(); loadPromo(); softRefresh(); } }, 60000);
  setInterval(() => { if (maintOn && document.visibilityState === 'visible') chkMaint(); }, 15000);   // while the maintenance screen shows, look again every 15 seconds (the live stream also tells it at once)
})();
