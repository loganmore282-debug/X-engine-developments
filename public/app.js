'use strict';
(function () {
  const I={trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',cat:'<path d="M4 6h16M4 12h16M4 18h16"/>',lock:'<rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3"/>',ball:'<circle cx="12" cy="12" r="9" /><path d="M12 8l3 2-1 4h-4l-1-4zM12 3v5M20 10h-5M16 20l-2-6M8 20l2-6M4 10h5"/>',star:'<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',goal:'<path d="M4 18h16M7 18V9m5 9V5m5 13v-7"/>',cal:'<rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4"/>',back:'<path d="M15 5l-7 7 7 7"/>', next:'<path d="M9 5l7 7-7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',mon:'<path d="M12 3v18M16 7c-1-2-7-2-7 1s7 2 7 5-6 3-7 1"/>',gear:'<circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',list:'<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',sun:'<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',moon:'<path d="M20 14A8 8 0 019.500 4 8 8 0 1020 14z"/>',share:'<circle cx="6" cy="12" r="2.500" /><circle cx="18" cy="6" r="2.500" /><circle cx="18" cy="18" r="2.500" /><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',trend:'<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>'};
  // Bottom-bar icons traced pixel-for-pixel from the owner's pictures (filled shapes, 24 x 24 box).
  const IF = {home:'M18.27 21.03L5.91 21.07L5.32 20.90L5.03 20.72L4.72 20.42L4.44 19.99L4.26 19.26L4.26 10.97L4.16 10.81L3.14 11.72L2.56 12.03L2.12 11.84L1.94 11.55L1.95 11.26L2.12 10.96L3.14 10.06L10.85 3.35L11.29 3.06L11.87 2.92L12.31 2.93L12.74 3.08L13.18 3.36L21.18 10.34L21.98 11.12L22.07 11.41L21.97 11.70L21.76 11.92L21.47 12.03L21.03 11.86L19.87 10.88L19.72 10.97L19.70 19.41L19.47 20.13L19.14 20.56L18.71 20.88ZM18.19 19.70L18.42 19.41L18.48 19.12L18.48 9.81L18.42 9.66L12.45 4.42L12.16 4.22L11.87 4.20L10.56 5.26L5.53 9.66L5.54 19.41L5.79 19.70L6.05 19.81L8.82 19.82L8.96 19.73L8.99 13.73L9.07 13.15L9.23 12.86L9.73 12.42L10.27 12.25L13.47 12.25L14.20 12.39L14.47 12.57L14.78 12.89L14.97 13.30L15.01 19.70L15.07 19.79L15.51 19.83L17.69 19.82ZM13.76 19.70L13.73 13.59L13.47 13.52L10.27 13.54L10.20 13.73L10.22 19.70L10.42 19.82L12.74 19.82L13.62 19.82Z',gift:'M20.78 23.30L3.33 23.29L2.75 23.20L2.46 23.05L1.87 22.50L1.67 22.13L1.58 21.40L1.57 11.80L1.49 11.65L0.86 11.29L0.50 10.78L0.41 10.05L0.42 7.00L0.53 6.56L0.83 6.13L1.29 5.79L1.64 5.69L5.80 5.65L6.15 5.54L5.51 5.17L4.82 4.53L4.48 3.94L4.35 3.36L4.43 2.49L4.61 2.05L5.03 1.47L5.37 1.16L5.95 0.83L6.82 0.68L7.84 0.83L8.57 1.13L9.29 1.59L10.02 2.22L11.23 3.65L11.91 4.77L12.06 4.80L12.76 3.65L13.32 2.93L14.12 2.05L14.82 1.47L15.69 0.98L16.57 0.74L17.29 0.69L18.02 0.84L18.60 1.15L19.20 1.76L19.51 2.34L19.68 3.22L19.52 3.94L19.22 4.53L18.75 5.00L17.83 5.54L17.87 5.60L22.24 5.67L22.79 5.84L23.29 6.27L23.46 6.56L23.59 7.14L23.56 10.49L23.43 10.93L23.26 11.16L22.82 11.53L22.48 11.65L22.43 11.80L22.42 21.84L22.24 22.38L21.86 22.85L21.37 23.18ZM11.32 5.54L10.68 4.38L10.07 3.51L9.00 2.45L8.13 1.86L7.26 1.56L6.53 1.56L5.95 1.82L5.44 2.34L5.20 3.07L5.30 3.65L5.69 4.24L6.38 4.71L7.55 5.15L8.86 5.44L10.31 5.61L11.18 5.62ZM14.14 5.54L15.11 5.44L16.42 5.15L17.29 4.86L18.15 4.38L18.66 3.80L18.81 3.36L18.79 2.93L18.47 2.20L17.87 1.69L17.44 1.55L17.00 1.53L16.13 1.74L15.14 2.34L14.46 2.93L13.60 3.94L12.69 5.54L12.78 5.60ZM9.38 10.78L9.45 10.64L9.47 6.71L9.41 6.56L9.29 6.51L1.87 6.51L1.58 6.63L1.38 6.85L1.29 7.29L1.28 10.20L1.41 10.64L1.58 10.75L2.02 10.81ZM13.54 22.42L13.66 22.34L13.69 22.13L13.68 6.71L13.51 6.52L10.46 6.51L10.34 6.71L10.34 22.27L10.46 22.42ZM22.33 10.78L22.53 10.69L22.66 10.49L22.73 9.91L22.69 7.14L22.60 6.85L22.38 6.64L22.09 6.53L21.37 6.51L14.82 6.50L14.58 6.56L14.55 10.64L14.67 10.81ZM9.34 22.42L9.48 22.27L9.48 22.13L9.46 11.80L9.29 11.69L2.60 11.69L2.46 11.80L2.45 12.38L2.45 21.11L2.55 21.98L2.89 22.32L3.33 22.41ZM20.35 22.42L21.07 22.33L21.43 21.98L21.53 21.69L21.55 11.80L21.37 11.69L14.67 11.70L14.56 11.80L14.56 12.09L14.55 22.27L14.67 22.43Z',crown:'M19.22 21.23L18.64 21.30L5.40 21.30L4.97 21.29L4.53 21.09L4.18 20.62L4.11 20.33L4.13 18.00L4.01 17.13L3.19 13.79L2.49 10.44L2.35 10.31L1.77 10.19L1.18 9.90L0.83 9.57L0.55 9.13L0.39 8.55L0.38 7.97L0.43 7.68L0.70 7.10L1.33 6.47L2.06 6.19L2.78 6.18L3.51 6.46L4.09 7.01L4.42 7.68L4.47 8.26L4.31 8.99L4.38 9.13L7.00 11.06L7.29 11.21L7.73 11.22L7.99 11.02L8.19 10.73L10.67 6.51L10.17 5.79L10.00 5.35L9.95 4.48L10.17 3.75L10.67 3.17L11.22 2.84L12.09 2.70L12.68 2.81L13.26 3.12L13.61 3.46L13.88 3.90L14.02 4.33L14.00 5.20L13.85 5.64L13.29 6.37L13.29 6.51L15.98 11.02L16.31 11.23L16.46 11.24L16.75 11.17L17.18 10.90L19.58 9.13L19.63 8.99L19.49 8.26L19.61 7.53L19.92 6.95L20.24 6.61L20.68 6.34L21.55 6.16L22.42 6.35L22.86 6.63L23.18 6.95L23.45 7.39L23.61 7.97L23.58 8.66L23.35 9.28L22.99 9.71L22.57 10.04L22.13 10.21L21.69 10.28L21.54 10.44L19.90 17.57L19.87 20.48L19.66 20.91ZM12.56 5.79L12.89 5.50L13.10 5.06L13.14 4.62L12.99 4.19L12.68 3.84L12.38 3.68L11.95 3.62L11.51 3.70L11.08 4.08L10.88 4.48L10.89 5.06L11.01 5.35L11.24 5.64L11.66 5.87L12.09 5.91ZM19.00 17.28L20.58 10.44L20.62 10.15L20.38 9.93L20.24 9.87L20.09 9.92L18.35 11.21L17.04 12.06L16.46 12.15L15.88 12.06L15.44 11.80L15.14 11.46L12.46 6.95L12.24 6.86L11.66 6.85L11.32 7.24L8.93 11.31L8.58 11.75L8.02 12.08L7.29 12.13L6.71 11.94L3.80 9.84L3.51 9.96L3.32 10.15L4.92 17.13L5.11 17.36L18.64 17.36ZM22.02 9.28L22.42 8.99L22.62 8.70L22.70 8.26L22.63 7.82L22.48 7.53L22.13 7.23L21.55 7.08L21.11 7.16L20.77 7.39L20.47 7.82L20.41 8.26L20.49 8.70L20.69 8.99L21.11 9.31L21.55 9.37ZM2.93 9.28L3.30 8.99L3.52 8.55L3.56 8.11L3.43 7.68L2.93 7.20L2.35 7.10L1.91 7.19L1.51 7.53L1.29 7.97L1.28 8.40L1.43 8.84L1.77 9.20L2.06 9.34L2.49 9.38ZM18.83 20.33L18.89 20.19L18.90 18.44L18.78 18.28L5.26 18.27L5.11 18.32L5.05 18.44L5.07 20.19L5.26 20.38Z',hist:'M13.67 23.26L12.22 23.36L11.20 23.33L10.33 23.26L8.87 22.94L7.71 22.55L6.54 21.98L5.38 21.24L4.42 20.47L3.63 19.71L2.71 18.58L2.15 17.71L1.55 16.54L1.11 15.38L0.82 14.22L0.67 13.20L0.68 11.74L0.87 11.51L1.16 11.38L1.45 11.40L1.74 11.62L1.86 11.89L1.98 13.63L2.15 14.51L2.41 15.38L3.00 16.69L4.31 18.58L5.29 19.60L6.25 20.36L7.85 21.24L8.58 21.54L10.03 21.96L11.20 22.12L12.51 22.12L14.54 21.82L15.42 21.54L16.43 21.10L17.45 20.51L18.62 19.64L19.42 18.87L20.25 17.85L21.30 15.96L21.88 14.22L22.06 13.05L22.12 11.74L22.02 10.58L21.72 9.12L21.42 8.25L21.01 7.38L20.40 6.36L19.34 5.07L18.33 4.12L17.31 3.39L16.58 2.99L15.13 2.38L13.38 1.98L12.22 1.89L10.91 1.93L9.89 2.10L8.87 2.38L7.42 2.98L6.40 3.55L5.82 3.98L4.80 4.91L3.88 5.92L4.07 6.03L6.77 6.07L7.02 6.22L7.16 6.51L7.14 6.80L6.83 7.18L6.40 7.25L2.33 7.22L1.96 6.94L1.89 6.65L1.89 2.72L1.98 2.29L2.18 2.07L2.62 1.96L2.91 2.09L3.12 2.43L3.11 4.62L3.20 4.83L4.22 3.72L5.53 2.68L6.69 1.94L8.29 1.25L10.03 0.81L11.49 0.65L12.94 0.67L14.54 0.93L16.00 1.37L17.02 1.81L18.03 2.40L19.05 3.14L20.07 4.05L20.85 4.91L22.01 6.65L22.56 7.82L23.00 9.12L23.28 10.58L23.36 11.74L23.32 13.20L23.15 14.22L22.69 15.82L22.14 17.12L21.56 18.14L20.67 19.31L19.49 20.51L18.62 21.23L17.74 21.81L16.58 22.39L14.98 22.98ZM15.27 15.97L14.98 15.87L14.75 15.67L11.85 12.76L11.40 12.18L11.39 5.92L11.45 5.63L11.78 5.32L12.22 5.31L12.44 5.49L12.59 5.78L12.59 11.74L15.86 15.09L15.93 15.38L15.85 15.65L15.71 15.83Z',news:'M9.38 23.27L9.50 23.24L9.65 23.15L9.82 22.99L9.93 22.81L9.98 22.63L9.97 22.33L9.92 22.16L9.87 22.06L9.72 21.90L9.51 21.75L9.33 21.70L9.18 21.69L4.56 21.68L4.29 21.62L4.02 21.53L3.70 21.31L3.59 21.22L3.39 20.98L3.29 20.80L3.19 20.55L3.14 20.30L3.12 20.04L3.12 3.83L3.18 3.47L3.23 3.33L3.38 3.04L3.59 2.78L3.70 2.68L3.95 2.52L4.13 2.43L4.31 2.38L4.70 2.32L4.73 2.36L4.75 3.40L4.84 3.85L4.94 4.12L5.15 4.48L5.41 4.80L5.67 5.03L5.96 5.23L6.17 5.34L6.42 5.43L6.64 5.49L6.92 5.54L10.62 5.53L10.94 5.48L11.26 5.38L11.48 5.28L11.80 5.08L11.94 4.98L12.19 4.73L12.39 4.48L12.59 4.12L12.75 3.65L12.80 3.26L12.81 2.36L12.83 2.32L13.13 2.34L13.52 2.48L13.83 2.68L14.04 2.90L14.15 3.04L14.25 3.22L14.35 3.47L14.40 3.72L14.42 3.97L14.42 7.99L14.44 8.17L14.48 8.31L14.54 8.42L14.64 8.55L14.74 8.65L14.96 8.77L15.10 8.80L15.25 8.81L15.50 8.76L15.62 8.71L15.77 8.60L15.93 8.40L15.97 8.31L16.02 8.14L16.04 3.94L16.02 3.65L15.97 3.29L15.82 2.77L15.67 2.43L15.47 2.11L15.12 1.68L14.70 1.32L14.31 1.07L13.99 0.92L13.45 0.76L13.13 0.71L12.77 0.70L4.74 0.70L4.41 0.71L4.09 0.76L3.59 0.91L3.24 1.07L2.69 1.42L2.33 1.77L2.02 2.18L1.76 2.65L1.61 3.08L1.52 3.58L1.51 20.04L1.52 20.40L1.57 20.73L1.72 21.23L1.87 21.56L2.08 21.91L2.33 22.23L2.63 22.52L2.98 22.78L3.23 22.93L3.73 23.14L4.13 23.25L4.41 23.29L4.70 23.30L9.18 23.30ZM10.51 3.91L10.30 3.93L7.14 3.93L7.00 3.92L6.85 3.87L6.67 3.77L6.57 3.67L6.41 3.44L6.37 3.29L6.35 3.15L6.35 2.36L6.39 2.31L11.16 2.31L11.19 2.36L11.19 3.11L11.18 3.29L11.13 3.44L11.03 3.62L10.87 3.77L10.69 3.87ZM12.16 8.75L12.30 8.71L12.41 8.65L12.48 8.61L12.64 8.46L12.75 8.24L12.80 8.10L12.81 7.96L12.79 7.81L12.75 7.67L12.59 7.42L12.41 7.27L12.30 7.22L12.13 7.16L5.42 7.16L5.24 7.22L5.13 7.27L4.95 7.42L4.80 7.63L4.74 7.85L4.75 8.14L4.80 8.28L4.90 8.46L5.06 8.61L5.13 8.66L5.38 8.76L11.95 8.77ZM9.38 11.97L9.50 11.94L9.61 11.87L9.82 11.69L9.87 11.61L9.97 11.37L9.99 11.18L9.97 11.04L9.91 10.86L9.77 10.65L9.60 10.50L9.33 10.40L5.39 10.40L5.13 10.50L4.95 10.65L4.80 10.86L4.75 11.04L4.74 11.18L4.75 11.36L4.80 11.51L4.85 11.61L5.06 11.84L5.22 11.94L5.38 11.98L5.60 12.00L9.15 12.00ZM16.52 23.27L16.91 23.24L17.68 23.09L18.19 22.93L18.91 22.63L19.36 22.38L19.91 22.02L20.38 21.62L20.87 21.12L21.22 20.69L21.58 20.15L21.88 19.58L22.13 18.96L22.28 18.47L22.43 17.75L22.49 17.14L22.48 16.49L22.42 15.92L22.28 15.20L22.13 14.70L21.88 14.09L21.57 13.52L21.21 12.98L20.83 12.51L20.31 12.01L19.80 11.60L19.27 11.26L18.80 11.00L18.04 10.70L17.26 10.49L16.93 10.45L16.35 10.40L15.64 10.39L15.14 10.44L14.35 10.60L13.63 10.85L13.06 11.10L12.55 11.40L12.13 11.70L11.76 12.01L11.24 12.51L10.86 12.98L10.50 13.52L10.19 14.09L9.94 14.70L9.79 15.17L9.64 15.88L9.58 16.49L9.59 17.18L9.64 17.78L9.79 18.50L9.95 19.00L10.20 19.61L10.55 20.25L10.90 20.76L11.26 21.20L11.86 21.77L12.32 22.13L12.89 22.48L13.52 22.79L14.05 22.99L14.60 23.14L15.50 23.28L16.07 23.30ZM13.85 15.20L13.78 15.21L13.71 15.17L12.27 14.31L12.03 14.16L12.02 14.13L12.27 13.77L12.63 13.39L12.99 13.07L13.43 12.76L13.99 12.46L14.48 12.26L14.78 12.17L15.21 12.09L15.23 12.15L15.22 14.05ZM18.30 15.21L18.22 15.21L16.85 14.05L16.84 12.15L16.86 12.09L17.26 12.16L17.59 12.26L18.08 12.46L18.64 12.76L19.08 13.08L19.41 13.37L19.76 13.73L20.05 14.13L20.04 14.16L19.80 14.31ZM7.65 15.20L7.78 15.17L7.89 15.12L8.04 15.02L8.14 14.91L8.25 14.70L8.30 14.45L8.26 14.16L8.17 13.98L8.04 13.83L7.78 13.67L7.64 13.62L7.50 13.61L5.39 13.62L5.24 13.67L5.06 13.78L4.89 13.95L4.80 14.09L4.75 14.27L4.74 14.41L4.75 14.59L4.80 14.74L4.95 14.97L5.06 15.07L5.24 15.17L5.38 15.22L5.56 15.23L7.46 15.23ZM17.04 18.05L15.07 18.05L15.00 18.04L14.58 16.82L14.57 16.71L14.84 16.46L16.00 15.50L16.07 15.50L17.23 16.46L17.51 16.71L17.49 16.82L17.09 18.00L17.07 18.04ZM12.27 19.88L12.23 19.87L12.06 19.65L11.81 19.26L11.66 18.96L11.50 18.61L11.30 17.92L11.20 17.25L11.20 16.57L11.25 16.06L11.30 15.83L11.35 15.67L11.37 15.64L12.74 16.44L12.79 16.49L12.82 16.74L13.41 18.43L13.36 18.54ZM19.80 19.84L18.71 18.54L18.66 18.43L19.26 16.71L19.28 16.49L19.34 16.44L20.70 15.64L20.73 15.67L20.76 15.78L20.81 16.03L20.87 16.60L20.86 17.25L20.77 17.85L20.61 18.43L20.41 18.91L20.06 19.54L19.87 19.79ZM7.40 18.43L7.51 18.39L7.68 18.30L7.86 18.11L7.96 17.93L8.01 17.68L7.96 17.39L7.90 17.25L7.75 17.06L7.61 16.96L7.50 16.90L7.34 16.85L7.21 16.84L5.39 16.85L5.24 16.90L5.06 17.01L4.95 17.10L4.80 17.32L4.75 17.50L4.74 17.64L4.75 17.82L4.80 17.96L4.95 18.20L5.06 18.30L5.22 18.39L5.38 18.45L5.56 18.46L7.18 18.46ZM16.36 21.66L16.00 21.68L15.35 21.64L14.78 21.52L14.35 21.38L13.99 21.22L13.52 20.97L13.50 20.94L13.50 20.91L14.47 19.69L14.60 19.67L17.58 19.67L18.57 20.91L18.57 20.94L18.55 20.97L18.19 21.17L17.97 21.27L17.43 21.48L16.79 21.63Z'};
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
  const applyTheme = () => { document.body.className = THEME; const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = '#252a2d'; };
  applyTheme();

  async function api(path, opt) {
    const o = Object.assign({ method: 'GET' }, opt || {});
    o.headers = Object.assign({ 'x-device': DEV }, o.body ? { 'Content-Type': 'application/json' } : {});
    if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
    let r; try { r = await fetch('/api' + path, o); } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
    return d;
  }
  let toastT = null;
  function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); }

  // ---------- pieces (same markup as the approved design) ----------
  const MN = [['home', 'Home', '#/'], ['crown', 'VIP', '#/vip'], ['gift', 'Free tips', '#/free'], ['news', 'News', '#/news'], ['hist', 'History', '#/history']];
  let PROMO = null; try { PROMO = JSON.parse(localStorage.getItem('kt_promo') || 'null'); } catch (_) {}
  const promoHtml = () => PROMO && PROMO.text ? `<div class="promo ${PROMO.cat ? 'go' : ''}" id="promo"><span>${esc(PROMO.text)}</span>${PROMO.cat ? ic('next', '#112500', 14) : ''}</div>` : '';
  const nav = on => promoHtml() + `<div class="nav">${MN.map(([k, l, h]) => `<div data-go="${h}" class="${k === on ? 'on' : ''}">${ic(k, 'currentColor', 21)}${l}</div>`).join('')}</div>`;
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
  const head = (title, right, back) => `<div class="top">${back ? `<div class="t2"><span class="bk" data-back="1">${ic('back', '#fff', 20)}</span>${title}</div>` : `<div class="logo">${title}</div>`}<div class="tr">${right || ''}</div></div>`;
  const LIVE_ON = ['1H', '2H', 'ET', 'P', 'LIVE'], LIVE_TXT = { HT: 'HT', BT: 'Break', FT: 'FT', AET: 'FT', PEN: 'FT', AWD: 'FT', WO: 'FT', PST: 'Postponed', CANC: 'Cancelled', SUSP: 'Paused', INT: 'Paused', ABD: 'Abandoned' };
  const liveBadge = g => { const l = g.live; if (!l || !l.s) return ''; const on = LIVE_ON.includes(l.s), txt = on ? (l.m != null ? l.m + "'" : 'LIVE') : LIVE_TXT[l.s]; if (!txt) return ''; const sc = Number.isInteger(l.h) && Number.isInteger(l.a) && (on || LIVE_TXT[l.s] === 'HT' || LIVE_TXT[l.s] === 'FT' || LIVE_TXT[l.s] === 'Paused') ? ' &middot; ' + l.h + ' - ' + l.a : ''; return `<div class="lvb${on ? ' on' : ''}">${on ? '<i></i>' : ''}${esc(txt)}${sc}</div>`; };
  const GM = (g, day, unlocked) => `<div class="g"><div class="tm0"><b>${esc(g.time)}</b><small>${esc(dShort(day))}</small></div><div class="mi"><b>${esc(g.match)}</b><small>${esc(g.league)}</small>${liveBadge(g)}${unlocked ? `<div class="tipl">${esc(g.tip)}</div>` : ''}</div><div class="rt">${unlocked ? `<span class="odd">${od(g.odds)}</span>` : `<div class="lkp">${ic('lock', 'currentColor', 16)}</div>`}</div></div>`;
  const RS = (g, day) => { const w = g.result === 'won'; return `<div class="${w ? 'won' : 'lost'}"><div class="row"><span class="s">${esc(g.league)} &middot; ${esc(dShort(day))} ${esc(g.time)}</span><span class="res">${w ? 'WON' : 'LOST'}</span></div><div class="tm" style="margin:3px 0">${esc(g.match)}${g.score ? ` <span class="s">&middot; ${esc(g.score)}</span>` : ''}</div><div class="row"><span class="s">${esc(g.tip)}</span><b>Odds ${od(g.odds)}</b></div></div>`; };
  const RESULTS = (gs, day) => gs.map(g => (g.result === 'won' || g.result === 'lost') ? RS(g, day) : GM(g.result === 'void' ? Object.assign({}, g, { tip: g.tip + ' (void)' }) : g, day, true)).join('');
  const SEG = (on, id) => `<div class="seg"><div data-seg="y" class="${on === 'y' ? 'on' : ''}">Yesterday</div><div data-seg="t" class="${on === 't' ? 'on' : ''}">Today</div></div>`;
  const CTA = t => `<div class="cta"><div class="btn" id="cta">${ic('lock', '#112500', 18)}${t}</div></div>`;
  const sub = c => !c.games ? 'No tips yet' : `${c.games} game${c.games === 1 ? '' : 's'}${c.totalOdds ? ' &middot; total odds ' + od(c.totalOdds) : ''}`;
  const CR = c => `<div class="catrow" data-go="#/c/${esc(c.id)}"><div class="ic">${ic(c.icon || 'ball', '#8dc73f', 24)}</div><div class="mid"><b>${esc(c.name)}${c.hot ? FL : ''}</b><small>${sub(c)}</small>${c.yesterday ? `<span class="yc">${ic('check', '#112500', 11)}Yesterday ${c.yesterday.won}/${c.yesterday.total} won</span>` : ''}</div><div class="pr">${c.free ? '<div class="p" style="color:var(--g)">FREE</div>' : `<div class="p">${ugx(c.price)}</div><div class="l">${ic('lock', 'currentColor', 11)}Locked</div>`}</div></div>`;
  const ILL_E = '<svg viewBox="0 0 200 200" class="ill" aria-hidden="true"><circle cx="100" cy="98" r="88" style="fill:var(--tipbg)"/><ellipse cx="96" cy="172" rx="58" ry="6.5" fill="#000" opacity=".12"/><g transform="rotate(-7 96 100)"><rect x="62" y="38" width="86" height="126" rx="11" fill="#6fa800" stroke="#14461c" stroke-width="4"/><rect x="56" y="30" width="86" height="126" rx="11" fill="#fbfbf6" stroke="#14461c" stroke-width="4"/><path d="M56 56v-15a11 11 0 0 1 11-11h64a11 11 0 0 1 11 11v15z" fill="#8fd400" stroke="#14461c" stroke-width="4" stroke-linejoin="round"/><text x="99" y="49" text-anchor="middle" font-size="13" font-weight="800" fill="#14461c" letter-spacing="2" font-family="system-ui,Arial,sans-serif">TIPS</text><circle cx="71" cy="74" r="4.6" fill="none" stroke="#14461c" stroke-width="2.6" stroke-dasharray="3 3"/><line x1="83" y1="74" x2="128" y2="74" stroke="#d7eca0" stroke-width="5.5" stroke-linecap="round"/><circle cx="71" cy="92" r="4.6" fill="none" stroke="#14461c" stroke-width="2.6" stroke-dasharray="3 3"/><line x1="83" y1="92" x2="121" y2="92" stroke="#d7eca0" stroke-width="5.5" stroke-linecap="round"/><circle cx="71" cy="110" r="4.6" fill="none" stroke="#14461c" stroke-width="2.6" stroke-dasharray="3 3"/><line x1="83" y1="110" x2="114" y2="110" stroke="#d7eca0" stroke-width="5.5" stroke-linecap="round"/><line x1="60" y1="128" x2="138" y2="128" stroke="#14461c" stroke-width="2.4" stroke-dasharray="3.5 4.5" stroke-linecap="round"/><rect x="66" y="136" width="2" height="12" fill="#14461c"/><rect x="70.6" y="136" width="4" height="12" fill="#14461c"/><rect x="77.19999999999999" y="136" width="2" height="12" fill="#14461c"/><rect x="81.79999999999998" y="136" width="3" height="12" fill="#14461c"/><rect x="87.39999999999998" y="136" width="5" height="12" fill="#14461c"/><rect x="94.99999999999997" y="136" width="2" height="12" fill="#14461c"/><rect x="99.59999999999997" y="136" width="3" height="12" fill="#14461c"/><rect x="105.19999999999996" y="136" width="2" height="12" fill="#14461c"/><rect x="109.79999999999995" y="136" width="4" height="12" fill="#14461c"/><rect x="116.39999999999995" y="136" width="2" height="12" fill="#14461c"/><rect x="120.99999999999994" y="136" width="3" height="12" fill="#14461c"/><rect x="126.59999999999994" y="136" width="5" height="12" fill="#14461c"/><rect x="134.19999999999993" y="136" width="2" height="12" fill="#14461c"/><rect x="138.79999999999993" y="136" width="3" height="12" fill="#14461c"/></g><ellipse cx="140" cy="167" rx="22" ry="4.5" fill="#000" opacity=".16"/><clipPath id="bE"><circle cx="140" cy="142" r="25"/></clipPath><circle cx="140" cy="142" r="25" fill="#fbfbf6"/><g clip-path="url(#bE)"><polygon points="140.00,133.00 148.56,139.22 145.29,149.28 134.71,149.28 131.44,139.22" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="140.00" y1="133.00" x2="140.00" y2="125.75" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><polygon points="149.77,128.55 146.05,117.09 155.80,110.01 165.55,117.09 161.82,128.55" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="140.00" y1="125.75" x2="127.14" y2="124.30" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="140.00" y1="125.75" x2="152.86" y2="124.30" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="148.56" y1="139.22" x2="155.45" y2="136.98" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><polygon points="155.81,147.14 165.56,140.05 175.31,147.14 171.58,158.60 159.53,158.60" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="155.45" y1="136.98" x2="152.86" y2="124.30" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="155.45" y1="136.98" x2="160.80" y2="148.76" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="145.29" y1="149.28" x2="149.55" y2="155.15" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><polygon points="140.00,158.62 149.75,165.71 146.02,177.17 133.98,177.17 130.25,165.71" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="149.55" y1="155.15" x2="160.80" y2="148.76" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="149.55" y1="155.15" x2="140.00" y2="163.88" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="134.71" y1="149.28" x2="130.45" y2="155.15" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><polygon points="124.19,147.14 120.47,158.60 108.42,158.60 104.69,147.14 114.44,140.05" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="130.45" y1="155.15" x2="140.00" y2="163.88" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="130.45" y1="155.15" x2="119.20" y2="148.76" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="131.44" y1="139.22" x2="124.55" y2="136.98" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><polygon points="130.23,128.55 118.18,128.55 114.45,117.09 124.20,110.01 133.95,117.09" fill="#14461c" stroke="#14461c" stroke-width="1.50" stroke-linejoin="round"/><line x1="124.55" y1="136.98" x2="119.20" y2="148.76" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><line x1="124.55" y1="136.98" x2="127.14" y2="124.30" stroke="#14461c" stroke-width="2.00" stroke-linecap="round"/><ellipse cx="130.50" cy="129.50" rx="7.00" ry="3.50" transform="rotate(-35 130.50 129.50)" fill="#fff" opacity=".75"/><path d="M115,145.75 A25,25 0 0 0 157.5,160.75 A28.749999999999996,28.749999999999996 0 0 1 115,145.75z" fill="#e1e6dc" opacity=".9"/></g><circle cx="140" cy="142" r="25" fill="none" stroke="#14461c" stroke-width="4.33"/><path d="M38,45 Q39.98,54.02 49,56 Q39.98,57.98 38,67 Q36.02,57.98 27,56 Q36.02,54.02 38,45z" fill="#8fd400"/><path d="M164,37 Q165.26,42.74 171,44 Q165.26,45.26 164,51 Q162.74,45.26 157,44 Q162.74,42.74 164,37z" fill="#b9e04a"/><circle cx="30" cy="112" r="3.4" fill="#8fd400"/><circle cx="170" cy="90" r="2.8" fill="#d7eca0"/><circle cx="52" cy="150" r="2.6" fill="#d7eca0"/></svg>', ILL_404 = '<svg viewBox="0 0 260 190" class="ill4" aria-hidden="true"><defs><pattern id="net" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0h9M0 0v9" stroke="#a9ca6a" stroke-width="1.3" fill="none"/></pattern><clipPath id="pitch"><rect x="6" y="146" width="248" height="34" rx="12"/></clipPath></defs><ellipse cx="132" cy="96" rx="122" ry="84" style="fill:var(--tipbg)"/><g clip-path="url(#pitch)"><rect x="6" y="146" width="248" height="34" fill="#8fd400"/><rect x="6.0" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/><rect x="47.3" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/><rect x="88.6" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/><rect x="129.9" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/><rect x="171.2" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/><rect x="212.5" y="146" width="20.6" height="34" fill="#6fa800" opacity=".55"/></g><rect x="6" y="146" width="248" height="34" rx="12" fill="none" stroke="#14461c" stroke-width="4"/><path d="M156 146V70h72v76" fill="none" stroke="#14461c" stroke-width="3" stroke-linejoin="round"/><path d="M150 66L166 50H232L222 66M236 66l-12-16" fill="none" stroke="#14461c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M150 66L166 50H232L236 66V146H150z" fill="url(#net)" opacity=".9"/><path d="M150 146V66h86v80" fill="none" stroke="#14461c" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"/><path d="M150 146V66h86v80" fill="none" stroke="#fbfbf6" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><rect x="40" y="86" width="9" height="62" rx="3" fill="#fbfbf6" stroke="#14461c" stroke-width="3.5"/><rect x="19" y="30" width="92" height="54" rx="12" fill="#6fa800" stroke="#14461c" stroke-width="4"/><rect x="14" y="24" width="92" height="54" rx="12" fill="#8fd400" stroke="#14461c" stroke-width="4"/><rect x="21" y="31" width="78" height="40" rx="7" fill="none" stroke="#fff" stroke-width="2.4" opacity=".85"/><text x="60" y="63" text-anchor="middle" font-size="32" font-weight="900" fill="#14461c" font-family="system-ui,Arial,sans-serif" letter-spacing="1">404</text><circle cx="24" cy="34" r="1.8" fill="#14461c"/><circle cx="96" cy="34" r="1.8" fill="#14461c"/><circle cx="24" cy="68" r="1.8" fill="#14461c"/><circle cx="96" cy="68" r="1.8" fill="#14461c"/><path d="M70 150Q104 70 124 102" fill="none" stroke="#14461c" stroke-width="2.6" stroke-dasharray="1 7" stroke-linecap="round"/><ellipse cx="124" cy="150" rx="16" ry="3.6" fill="#000" opacity=".18"/><clipPath id="bN"><circle cx="124" cy="118" r="19"/></clipPath><circle cx="124" cy="118" r="19" fill="#fbfbf6"/><g clip-path="url(#bN)"><polygon points="124.00,111.16 130.51,115.89 128.02,123.53 119.98,123.53 117.49,115.89" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="124.00" y1="111.16" x2="124.00" y2="105.65" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><polygon points="131.43,107.78 128.60,99.07 136.01,93.69 143.41,99.07 140.58,107.78" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="124.00" y1="105.65" x2="114.23" y2="104.55" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="124.00" y1="105.65" x2="133.77" y2="104.55" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="130.51" y1="115.89" x2="135.75" y2="114.18" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><polygon points="136.02,121.90 143.43,116.52 150.83,121.90 148.00,130.61 138.85,130.61" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="135.75" y1="114.18" x2="133.77" y2="104.55" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="135.75" y1="114.18" x2="139.81" y2="123.14" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="128.02" y1="123.53" x2="131.26" y2="127.99" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><polygon points="124.00,130.64 131.41,136.02 128.58,144.73 119.42,144.73 116.59,136.02" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="131.26" y1="127.99" x2="139.81" y2="123.14" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="131.26" y1="127.99" x2="124.00" y2="134.62" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="119.98" y1="123.53" x2="116.74" y2="127.99" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><polygon points="111.98,121.90 109.15,130.61 100.00,130.61 97.17,121.90 104.57,116.52" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="116.74" y1="127.99" x2="124.00" y2="134.62" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="116.74" y1="127.99" x2="108.19" y2="123.14" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="117.49" y1="115.89" x2="112.25" y2="114.18" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><polygon points="116.57,107.78 107.42,107.78 104.59,99.07 111.99,93.69 119.40,99.07" fill="#14461c" stroke="#14461c" stroke-width="1.14" stroke-linejoin="round"/><line x1="112.25" y1="114.18" x2="108.19" y2="123.14" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><line x1="112.25" y1="114.18" x2="114.23" y2="104.55" stroke="#14461c" stroke-width="1.52" stroke-linecap="round"/><ellipse cx="116.78" cy="108.50" rx="5.32" ry="2.66" transform="rotate(-35 116.78 108.50)" fill="#fff" opacity=".75"/><path d="M105,120.85 A19,19 0 0 0 137.3,132.25 A21.849999999999998,21.849999999999998 0 0 1 105,120.85z" fill="#e1e6dc" opacity=".9"/></g><circle cx="124" cy="118" r="19" fill="none" stroke="#14461c" stroke-width="3.62"/><path d="M96 100h-12M98 112H80M96 124H84" stroke="#14461c" stroke-width="2.6" stroke-linecap="round" opacity=".55"/><path d="M210,19 Q211.62,26.38 219,28 Q211.62,29.62 210,37 Q208.38,29.62 201,28 Q208.38,26.38 210,19z" fill="#8fd400"/><path d="M30,120 Q31.08,124.92 36,126 Q31.08,127.08 30,132 Q28.92,127.08 24,126 Q28.92,124.92 30,120z" fill="#b9e04a"/><circle cx="124" cy="36" r="3" fill="#8fd400"/><circle cx="238" cy="104" r="2.6" fill="#d7eca0" /><circle cx="14" cy="84" r="2.4" fill="#d7eca0"/></svg>';
  const EMPTY = (text, btn) => `<div class="em">${ILL_E}<h3>${text}</h3>${btn ? '<div class="btn eb" data-go="#/">Browse categories</div>' : ''}</div>`;
  const FOOT = '<div class="foot">18+ &middot; Tips are opinions, not guarantees. Bet responsibly.</div>';
const SPN = '<svg class="spn" viewBox="0 0 36 36" aria-label="Loading">' + [0,1,2,3,4,5,6,7].map(i => `<line x1="18" y1="3.5" x2="18" y2="10.5" transform="rotate(${i * 45} 18 18)" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>`).join('') + '</svg>';
  // The spinner is only for the categories (home, the Categories list and opening a category); other pages keep the plain skeleton cards.
  // betPawa style: the content area is blank and one small spinner sits in the middle (it only appears if loading takes a moment)
  const skel = () => `<div class="lw"><div class="ld">${SPN}</div></div>`;
  const homeSkel = skel;

  const app = $('app');
  let cur = { seq: 0 };
  function page(html, onMount) { app.innerHTML = html; const sc = app.querySelector('.sc'); if (sc) sc.scrollTop = 0; if (onMount) onMount(); }
  function wire() {
    const pr = $('promo'); if (pr && PROMO && PROMO.cat) pr.addEventListener('click', () => { location.hash = '#/c/' + PROMO.cat; });
    app.querySelectorAll('[data-go]').forEach(e => e.addEventListener('click', () => { location.hash = e.getAttribute('data-go'); }));
    app.querySelectorAll('[data-back]').forEach(e => e.addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = '#/'; }));
    const nx = $('nx'); if (nx) nx.addEventListener('click', () => { if (nx.__go) return; nx.__go = 1; app.querySelectorAll('.top,.sc').forEach(e => { e.classList.remove('sl'); e.classList.add('slo'); }); setTimeout(() => { location.hash = lastOutside; }, 250); });
    const tg = $('tg'); if (tg) tg.addEventListener('click', () => { if (tg.__sw) return; tg.__sw = 1; setTimeout(() => { tg.__sw = 0; }, 800); themeSwap(tg, () => { THEME = THEME === 'light' ? 'dark' : 'light'; lsSet('kt_theme', THEME); applyTheme(); document.querySelectorAll('#tg').forEach(e => { e.innerHTML = ic(THEME === 'light' ? 'moon' : 'sun', '#a0e31a', 17); }); }); });
  }
  const failView = (m, retry) => { page(head('pawa<b>Tips</b>', TG()) + `<div class="sc"><div class="empty">${esc(m)}<div class="btn alt" id="retry" style="margin-top:14px">Try again</div></div></div>` + nav('home')); wire(); const r = $('retry'); if (r) r.onclick = retry; };

  // ---------- screens ----------
  let banT = null;
  const bannerHtml = list => (list && list.length) ? `<div class="bn" id="bn">${list.map((b, i) => `<img src="/b/${esc(b.id)}" alt="" class="${i === 0 ? 'on' : ''}" ${i === 0 ? '' : 'loading="lazy"'}>`).join('')}${list.length > 1 ? `<div class="dots">${list.map((b, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>` : '';
  function startBanners() {
    clearInterval(banT); const bn = $('bn'); if (!bn) return; const im = bn.querySelectorAll('img'), dt = bn.querySelectorAll('.dots i'); if (im.length < 2) return; let k = 0;
    banT = setInterval(() => { if (!document.body.contains(bn)) return clearInterval(banT); im[k].classList.remove('on'); dt[k].classList.remove('on'); k = (k + 1) % im.length; im[k].classList.add('on'); dt[k].classList.add('on'); }, 4500);
  }
  async function vHome(seq) {
    page(head('pawa<b>Tips</b>', TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">${homeSkel()}</div>` + nav('home')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const cats = d.categories.filter(c => !c.free);
    page(head('pawa<b>Tips</b>', TG() + `<div class="ibtn" data-go="#/history">${ic('hist', '#a0e31a', 17)}</div>`) + `<div class="sc">
${bannerHtml(d.banners)}
${d.free ? `<h2>Free tip <small data-go="#/free" style="cursor:pointer">See all</small></h2><div class="card"><div class="row"><span class="lg">${esc(d.free.league)} &middot; ${esc(d.free.time)}</span><span class="tag tf">FREE</span></div><div class="tm">${esc(d.free.match)}</div><div class="tip"><span>Tip</span><b>${esc(d.free.tip)} &middot; ${od(d.free.odds)}</b></div></div>` : ''}
<h2>Categories <small>Pay once per category</small></h2>${cats.length ? cats.map(CR).join('') : EMPTY('There are no categories yet.')}${d.footerNotice ? FOOT : ''}</div>` + nav('home')); wire(); startBanners();
  }
  async function vVip(seq) {
    page(head('VIP', TG()) + `<div class="sc">${skel(1)}</div>` + nav('crown')); wire();
    let d; try { d = await api('/home'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const v = d.categories.filter(c => c.vip);
    page(head('VIP', TG()) + `<div class="sc"><div style="height:10px"></div>${v.length ? v.map(CR).join('') : EMPTY('There are no VIP tips yet.', 1)}${d.footerNotice ? FOOT : ''}</div>` + nav('crown')); wire();
  }
  async function vFree(seq) {
    page(head('Free tips', TG()) + `<div class="sc">${skel()}</div>` + nav('gift')); wire();
    let d; try { d = await api('/free'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    page(head('Free tips', TG()) + `<div class="sc"><div style="height:10px"></div>${d.games.length ? d.games.map(g => `<div class="card"><div class="row"><span class="lg">${esc(g.category)} &middot; ${esc(g.league)} &middot; ${esc(g.time)}</span><span class="tag tf">FREE</span></div><div class="tm">${esc(g.match)}</div><div class="tip"><span>Tip</span><b>${esc(g.tip)} &middot; ${od(g.odds)}</b></div></div>`).join('') : EMPTY('There are no free tips today yet.', 1)}</div>` + nav('gift')); wire();
  }
  const fdate = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' });
  // The News page slides in from the right edge (and back out to the right) (still a full page); the bottom bar stays put. Not replayed for a theme toggle or the 60-second refresh.
  let noSlide = false, lastOutside = '#/', keepUnder = false;   // lastOutside: the page the X on News / the History sheet returns to
  async function vNews(seq) {
    const slide = !noSlide; noSlide = false;
    page(head('News', TG() + NX()) + `<div class="sc">${skel()}</div>`); wire();
    const t0 = Date.now(); if (slide) app.querySelectorAll('.top,.sc').forEach(e => e.classList.add('sl'));
    let d; try { d = await api('/news'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (slide && Date.now() - t0 < 320) await new Promise(r => setTimeout(r, 320 - (Date.now() - t0)));   // let the slide finish before the cards replace the skeleton
    if (seq !== cur.seq) return;
    page(head('News', TG() + NX()) + `<div class="sc"><div style="height:10px"></div>${d.news.length ? d.news.map(n => `<div class="nw" data-go="#/n/${esc(n.id)}">${n.img ? `<img src="/n/${esc(n.id)}?v=${n.img}" alt="" loading="lazy">` : ''}<div class="nb"><small>${esc(fdate(n.at))}</small><b>${esc(n.title)}</b><p>${esc(n.excerpt)}</p></div></div>`).join('') : EMPTY('There is no news yet.')}</div>`); wire();
  }
  async function vArticle(seq, id) {
    page(head('News', TG() + NX(), true) + `<div class="sc">${skel()}</div>`); wire();
    let d; try { d = await api('/news/' + id); } catch (e) { return seq === cur.seq && failView(e.message, () => { location.hash = '#/news'; }); }
    if (seq !== cur.seq) return; const a = d.article;
    page(head('News', TG() + NX(), true) + `<div class="sc">${a.img ? `<img class="ai" src="/n/${esc(a.id)}?v=${a.img}" alt="">` : ''}<div class="ab"><small>${esc(fdate(a.at))}</small><h1>${esc(a.title)}</h1><div class="at">${esc(a.body)}</div></div></div>`); wire();
  }
  async function vCategory(seq, id, yest) {
    page(head('&nbsp;', TG(), true) + `<div class="sc">${skel(1)}</div>` + nav('home')); wire();
    let d; try { d = await api('/category/' + encodeURIComponent(id) + (yest ? '?day=yesterday' : '')); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const c = d.category, n = d.games.length, title = esc(c.name) + (c.hot ? FL : '');
    let body = '', cta = '', right = TG();
    const segHtml = SEG(yest ? 'y' : 't');
    if (yest) {
      const t = d.summary || { won: 0, total: 0 };
      body = (t.total ? `<div class="sum"><div><div class="k">Yesterday's record</div><div class="big">${t.won} of ${t.total}</div></div></div>` : '')
        + (n ? RESULTS(d.games, d.day) : EMPTY('There are no tips in this category yet.', 1));
    } else if (!n) {
      body = EMPTY('There are no tips in this category yet.', 1);
    } else if (d.unlocked) {
      const open = d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : '';
      const ph = d.phone ? '0' + d.phone.slice(0, 3) + ' ' + d.phone.slice(3, 6) + ' ' + d.phone.slice(6) : '';
      right = `<div class="pill">${ic('check', '#a0e31a', 14)}${c.free ? 'Free' : 'Unlocked'}</div>`;
      body = (d.code ? `<div class="code" style="margin-top:10px;border-style:solid"><div class="row"><div class="lg">betPawa booking code</div>${ph ? `<div class="lg">Texted to ${esc(ph)}</div>` : ''}</div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${open}</div>` : '')
        + `<div class="tot"><span>Total odds (${n} game${n === 1 ? '' : 's'})</span><b>${od(d.totalOdds)}</b></div>` + d.games.map(g => GM(g, d.day, true)).join('')
        + (d.orderId ? `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div>` : '');
    } else {
      body = `<div class="sum"><div><div class="k">Total odds</div><div class="big">${od(d.totalOdds)}</div></div><div class="r"><b>${n} game${n === 1 ? '' : 's'}</b><span>First kick-off ${esc(d.firstKickoff || '')}</span></div></div>` + d.games.map(g => GM(g, d.day, false)).join('')
        + (d.hasCode ? `<div class="code"><div class="lg">betPawa booking code</div><div class="c" style="color:var(--m)">&bull;&bull;&bull;&bull;&bull;&bull;</div></div>` : '');
      cta = CTA(`Unlock all ${n} tip${n === 1 ? '' : 's'} &middot; ${ugx(c.price)}`);
    }
    if (yest && !c.free) { /* today's tips may still be locked: offer the unlock from the yesterday view too */
      try { const t = await api('/category/' + encodeURIComponent(id)); if (seq !== cur.seq) return; if (!t.unlocked && t.games.length) { d.todayGames = t.games.length; cta = CTA(`Unlock today's ${t.games.length} tip${t.games.length === 1 ? '' : 's'} &middot; ${ugx(c.price)}`); d.canUnlock = true; } } catch (_) {}
    }
    page(head(title, right, true) + `<div class="sc"><div class="sgw" id="sgw">${segHtml}</div>${body}</div>${cta}` + nav('home'), () => {
      wire();
      // Yesterday/Today slide away while scrolling down (more room for the games) and come back on any scroll up
      const scEl = app.querySelector('.sc'), sg = $('sgw'); if (scEl && sg) { let last = 0; scEl.addEventListener('scroll', () => { const t = scEl.scrollTop, dlt = t - last; if (t <= 24 || dlt < -4) sg.classList.remove('hide'); else if (dlt > 4) sg.classList.add('hide'); last = t; }, { passive: true }); }
      app.querySelectorAll('[data-seg]').forEach(e => e.addEventListener('click', () => { const y = e.getAttribute('data-seg') === 'y'; if (y !== !!yest) location.hash = '#/c/' + id + (y ? '?d=y' : ''); }));
      const cb = $('cta'); if (cb) cb.onclick = () => openSheet(c, d.games.length || d.todayGames || 0, () => { location.hash = '#/c/' + id; route(); });
      const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      const ag = $('again'); if (ag) ag.onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }
  function copyText(t) { const ok = () => toast('Copied ' + t); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => fallback()); else fallback(); function fallback() { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); ok(); } catch (_) { toast(t); } a.remove(); } }

  // ---------- unlock sheet (pay with mobile money) ----------
  let sheetEl = null, pollT = null, hsEl = null, recEl = null;
  function closeSheet() { clearTimeout(pollT); pollT = null; if (sheetEl) { sheetEl.remove(); sheetEl = null; } if (hsEl) { hsEl.remove(); hsEl = null; } if (recEl) { recEl.remove(); recEl = null; } }
  // The unlock sheet is laid out like betPawa's deposit pages: choose MTN or Airtel, then the number, the fixed amount and a green button, with the instructions underneath.
  const NETS = { mtn: { name: 'MTN', pre: /^0?(7[678]|39)\d/ }, airtel: { name: 'Airtel', pre: /^0?(7[045]|20)\d/ } };
  // The real MTN MoMo and Airtel Money logos (the owner's pictures, cropped square with their own background colour).
  const NLOGO = {
    mtn: '<img src="/net-mtn.png" alt="MTN MoMo" width="156" height="156" draggable="false">',
    airtel: '<img src="/net-airtel.png" alt="Airtel Money" width="156" height="156" draggable="false">'
  };
  const DOTS = '<span class="dts"><i>.</i><i>.</i><i>.</i></span>';   // one more dot every second, then back to one
  function openSheet(c, n, done) {
    closeSheet();
    sheetEl = document.createElement('div');
    const closeNow = () => { if (sheetEl.__busy) return; const el = sheetEl; el.querySelector('.sheet').classList.add('sdn'); $('dim').classList.add('fout'); setTimeout(() => { if (sheetEl === el) closeSheet(); }, 190); };
    const render = (inner) => { const first = !sheetEl.__shown; sheetEl.__shown = 1; sheetEl.innerHTML = `<div class="dim${first ? ' fin' : ''}" id="dim"></div><div class="sheet tall${first ? ' sup' : ''}"><div class="grab"></div><div class="pmx" id="pmx" aria-label="Close">${ic('x', 'currentColor', 16)}</div>${inner}</div>`; $('dim').onclick = closeNow; $('pmx').onclick = closeNow; };
    document.body.appendChild(sheetEl);
    const num = String(c.price).replace(/\B(?=(\d{3})+(?!\d))/g, ','), saved = (lsGet('kt_phone') || '').replace(/\D/g, '').slice(-9);
    let net = null, typed = saved;   // what was typed stays when going back to the network list
    const pick = () => {
      net = null;
      render(`<div class="pmt">Buying pawaTips</div><div class="pms">You can easily buy your pawaTips using Mobile Money.</div>
<div class="pmw"><b>${esc(c.name)}</b><span>${n} tip${n === 1 ? '' : 's'}</span><span>${ugx(c.price)}</span></div>
<div class="pml">Select your payment method</div>
${['mtn', 'airtel'].map(k => `<div class="pmc" data-net="${k}"><div class="nl" data-n="${k}">${NLOGO[k]}</div><div class="mid"><b>${NETS[k].name}</b><small>Pay ${ugx(c.price)}</small></div>${ic('next', 'currentColor', 18)}</div>`).join('')}`);
      sheetEl.querySelectorAll('[data-net]').forEach(e => e.onclick = () => { net = e.getAttribute('data-net'); form(''); });
    };
    const form = (err) => {
      render(`<div class="pmb" id="pmb">${ic('back', 'currentColor', 18)}<span>Use a different payment method</span></div>
<div class="pmt">Pay using ${NETS[net].name}</div><div class="pms">Simply enter your mobile money number below. Make sure that you have a mobile money account and enough funds to pay.</div>
<div class="pcard"><div class="pnum"><div class="nl s" data-n="${net}">${NLOGO[net]}</div><div class="pf2"><small>Your mobile number</small><div class="pin"><span>+256</span><input id="ph" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="12" placeholder="772 000 111" value="${esc(typed)}"></div></div></div>
<div class="perr" id="perr">${err ? esc(err) : ''}</div>
<div class="pam"><span>Amount</span><span class="mut">Fixed price</span></div><div class="pamf"><span class="cur">UGX</span><span class="val">${num}</span></div><div class="pmm">All ${n} tip${n === 1 ? '' : 's'} in ${esc(c.name)}</div>
<div class="btn dis" id="pay">Pay ${ugx(c.price)}</div></div>
<div class="pmn"><b>What happens next?</b>Confirm the payment request on your phone and your tips unlock here.</div>
<div class="pmn"><b>Note:</b>The tips, the betPawa booking code and the link are also texted to this number.</div>
<div class="pmk"><div class="ck"><i>${ic('check', '#112500', 12)}</i>All ${n} tip${n === 1 ? '' : 's'}, readable straight away</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>betPawa booking code and link</div><div class="ck"><i>${ic('check', '#112500', 12)}</i>A copy texted to your number</div></div>`);
      const ph = $('ph'), pay = $('pay'), pe = $('perr');
      const check = () => { const v = ph.value.replace(/\D/g, ''), okLen = /^0?7\d{8}$/.test(v) || /^0?(39|20)\d{7}$/.test(v), mine = NETS[net].pre.test(v); let m = ''; if (okLen && !mine) m = 'That looks like ' + (net === 'mtn' ? 'an Airtel' : 'an MTN') + ' number. Choose ' + (net === 'mtn' ? 'Airtel' : 'MTN') + ' instead, or use a ' + NETS[net].name + ' number.'; pe.textContent = m; pay.classList.toggle('dis', !(okLen && mine)); return okLen && mine; };
      ph.addEventListener('input', () => { typed = ph.value; check(); }); check(); $('pmb').onclick = () => { if (!sheetEl.__busy) pick(); };
      pay.onclick = () => { if (pay.classList.contains('dis') || sheetEl.__busy) return; start(ph.value.replace(/\D/g, '')); };
    };
    async function start(phone) {
      lsSet('kt_phone', phone); sheetEl.__busy = true; const pay = $('pay'); pay.classList.add('busy'); pay.innerHTML = 'Processing' + DOTS; $('ph').disabled = true; const pb = $('pmb'); if (pb) pb.style.opacity = '.4';
      let r; try { r = await api('/pay', { method: 'POST', body: { device: DEV, categoryId: c.id, phone } }); } catch (e) { sheetEl.__busy = false; return form(e.message); }
      poll(r.orderId, Date.now());
    }
    function waiting(id, msg) { render(`<div class="wait"><div class="spin"></div><b>${esc(msg || 'Check your phone')}</b><div class="lg">Approve the mobile money prompt on your phone. This page unlocks by itself once you do.</div><div class="wd">Waiting for confirmation${DOTS}</div></div>`); }
    function poll(id, t0) {
      waiting(id, 'Approve the payment on your phone');
      const tick = async () => {
        if (!sheetEl) return;
        let s; try { s = await api('/order/' + id); } catch (_) { pollT = setTimeout(tick, 3000); return; }
        if (s.status === 'paid') { sheetEl.__busy = false; closeSheet(); toast('Unlocked. The tips are also texted to your number.'); done(); return; }
        if (s.status === 'failed') { sheetEl.__busy = false; return form(s.message || 'The payment was not completed.'); }
        if (Date.now() - t0 > 4 * 60000) { sheetEl.__busy = false; return form('We did not get the payment confirmation. If money left your phone, your tips will still unlock and be texted to you.'); }
        pollT = setTimeout(tick, 2000);
      };
      pollT = setTimeout(tick, 2000);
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
    const shut = () => { if (box.__go) return; box.__go = 1; box.querySelector('.hsh').classList.add('dn'); box.querySelector('.dim').classList.add('dn'); setTimeout(() => { keepUnder = true; location.hash = lastOutside; }, 240); };
    box.innerHTML = `<div class="dim hdim"></div><div class="hsh"><div class="hh"><div class="ht">History</div><div class="hx" aria-label="Close">${ic('x', 'currentColor', 16)}</div></div><div class="hsc">${skel()}</div></div>`;
    box.querySelector('.hx').onclick = shut; box.querySelector('.dim').onclick = shut;
    const body = box.querySelector('.hsc');
    let d; try { d = await api('/history'); } catch (e) { if (seq !== cur.seq) return; body.innerHTML = `<div class="em"><h3>${esc(e.message)}</h3><div class="btn eb" id="retry">Try again</div></div>`; $('retry').onclick = route; return; }
    if (seq !== cur.seq) return;
    const stat = o => o.status === 'pending' ? 'waiting' : (o.games === 0 || o.decided < o.games) ? 'pending' : (o.won * 2 > o.decided ? 'won' : 'lost');
    const when = o => { const ms = o.createdAt, t = new Date(ms + 3 * 3600000), day = t.toISOString().slice(0, 10), now = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), y = new Date(Date.now() + 3 * 3600000 - 86400000).toISOString().slice(0, 10); return day === now ? 'Today ' + t.toISOString().slice(11, 16) : day === y ? 'Yesterday' : dLong(day); };
    const draw = () => {
      const list = d.orders.filter(o => HF === 'all' || stat(o) === HF);
      const cards = list.map(o => {
        const s = stat(o), bars = o.bar.length ? o.bar.map(b => `<i class="${b === 'l' ? 'l' : b === 'p' ? 'p' : ''}"></i>`).join('') : '<i class="p"></i>';
        const line = s === 'waiting' ? 'Waiting for payment' : s === 'pending' ? `${o.games} tip${o.games === 1 ? '' : 's'} &middot; pending` : `<b style="color:var(--g);font-size:13px">${o.won} of ${o.decided} won</b>`;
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
    const one = err => { render(`<div style="font-size:18px;font-weight:800">Recover my tips</div><div class="lbl">The number you paid with</div><div class="inp"><span class="pf">+256</span><input id="ph" type="tel" inputmode="numeric" maxlength="12" placeholder="772 000 111" value="${esc(phone)}"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="note">If this number has bought tips, we text it a 4-digit code.</div><div class="btn" id="go">Send me the code</div>`);
      $('go').onclick = async () => { const p = $('ph').value.replace(/\s/g, ''); if (!/^0?7\d{8}$/.test(p)) return one('Enter a valid MTN or Airtel number.'); phone = p; try { await api('/recover/request', { method: 'POST', body: { phone: p } }); } catch (e) { return one(e.message); } two(''); }; };
    const two = err => { render(`<div style="font-size:18px;font-weight:800">Enter the code</div><div class="note" style="text-align:left">If that number has bought tips, a 4-digit code is on its way. It works for 10 minutes.</div><div class="inp"><input id="cd" type="tel" inputmode="numeric" maxlength="4" placeholder="0000" style="letter-spacing:8px;font-size:22px;text-align:center"></div>${err ? `<div class="err">${esc(err)}</div>` : ''}<div class="btn" id="ok" style="margin-top:12px">Bring my tips back</div>`);
      $('ok').onclick = async () => { const code = $('cd').value.trim(); if (!/^\d{4}$/.test(code)) return two('Enter the 4-digit code.'); try { const r = await api('/recover/confirm', { method: 'POST', body: { phone, code, device: DEV } }); lsSet('kt_phone', phone); closeRec(); toast(r.restored ? 'Your tips are back on this phone.' : 'Done. Nothing new to restore.'); route(); } catch (e) { two(e.message); } }; };
    one('');
  }
  async function vOrder(seq, id) {
    page(head('&nbsp;', TG(), true) + `<div class="sc">${skel()}</div>` + nav('hist')); wire();
    let d; try { d = await api('/order/' + encodeURIComponent(id) + '/tips'); } catch (e) { return seq === cur.seq && failView(e.message, route); }
    if (seq !== cur.seq) return;
    const c = d.category, t = d.summary, n = d.games.length;
    page(head(esc(c.name) + (c.hot ? FL : ''), `<div class="pill">${esc(dLong(d.day))}</div>`, true) + `<div class="sc">`
      + (t.total ? `<div class="sum"><div><div class="k">Record</div><div class="big">${t.won} of ${t.total}</div></div><div class="r"><b>${Math.round(t.won * 100 / t.total)}% won</b><span>${n} tip${n === 1 ? '' : 's'}</span></div></div>` : '')
      + (d.code ? `<div class="code" style="border-style:solid"><div class="row"><div class="lg">betPawa booking code</div></div><div class="row"><div class="c">${esc(d.code)}</div><div class="small" id="cp">${ic('copy', '#112500', 14)}Copy</div></div>${d.link ? `<a class="btn alt" style="margin-top:8px" href="${esc(d.link)}" target="_blank" rel="noopener noreferrer">${ic('ext', 'currentColor', 16)}Open on betPawa</a>` : ''}</div>` : '')
      + `<div class="tot"><span>Total odds (${n} game${n === 1 ? '' : 's'})</span><b>${od(d.totalOdds)}</b></div>` + RESULTS(d.games, d.day)
      + `<div class="ln2" style="text-align:center"><span id="again" style="text-decoration:underline;cursor:pointer">Text me these tips again</span></div></div>` + nav('hist'), () => {
      wire(); const cp = $('cp'); if (cp) cp.onclick = () => copyText(d.code);
      $('again').onclick = async () => { try { await api('/order/' + d.orderId + '/resend', { method: 'POST', body: {} }); toast('Sent. The text is on its way.'); } catch (e) { toast(e.message); } };
    });
  }

  function route() {
    closeSheet(); clearInterval(banT); const seq = ++cur.seq, h = (location.hash || '#/').slice(1), q = h.indexOf('?'), p = q < 0 ? h : h.slice(0, q), qs = q < 0 ? '' : h.slice(q + 1);
    let m; if (!/^\/(news|n\/|history)/.test(p)) lastOutside = '#' + h;
    if (keepUnder) { keepUnder = false; if ('#' + h === lastOutside && app.firstElementChild) { startBanners(); return; } }
    if (!/^\/?(index\.html)?$/.test(location.pathname)) return v404(seq);
    if (p === '/' || p === '') vHome(seq);
    else if (p === '/vip') vVip(seq);
    else if (p === '/free') vFree(seq);
    else if (p === '/news') vNews(seq);
    else if ((m = /^\/n\/([a-f0-9-]{36})$/.exec(p))) vArticle(seq, m[1]);
    else if (p === '/history') vHistory(seq);
    else if ((m = /^\/c\/([A-Za-z0-9-]+)$/.exec(p))) vCategory(seq, m[1], /(^|&)d=y(&|$)/.test(qs));
    else if ((m = /^\/o\/([A-Za-z0-9-]+)$/.exec(p))) vOrder(seq, m[1]);
    else v404(seq);
  }
  function applyPromo() {
    const old = $('promo'); if (old) old.remove(); const n = app.querySelector('.nav'); if (!n || !PROMO || !PROMO.text) return;
    n.insertAdjacentHTML('beforebegin', promoHtml()); const el = $('promo'); if (el && PROMO.cat) el.addEventListener('click', () => { location.hash = '#/c/' + PROMO.cat; });
  }
  async function loadPromo() { try { const r = await api('/promo'); PROMO = r.promo || null; try { localStorage.setItem('kt_promo', JSON.stringify(PROMO)); } catch (_) {} applyPromo(); } catch (_) {} }
  window.addEventListener('hashchange', route);
  route(); loadPromo();
  // The start-up loader (#splash in index.html) shows 1.5 s and fades; the spinner then shows where the categories load.
  (function () {
    const sp = $('splash'), t0 = Date.now(); if (!sp) return;
    const done = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
    const tick = () => { const el = Date.now() - t0; if (el >= 1500) done(); else setTimeout(tick, 100); };
    tick();
  })();
  setInterval(() => { if (document.visibilityState === 'visible') loadPromo(); }, 60000);
  setInterval(() => { if (document.visibilityState === 'visible' && /^#?\/?$|^#\/(categories|free|news)$/.test(location.hash || '#/') && !sheetEl) { cur.seq++; noSlide = true; route(); } }, 60000);
})();
