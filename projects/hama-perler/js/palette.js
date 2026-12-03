// Hama bead palettes.
// RGB values: github.com/maxcleme/beadcolors (MIT License, (c) 2020 maxcleme), raw/hama*.csv.
// Mini and Maxi use the same values as Midi; they only offer fewer colours.
(function (H) {
  'use strict';

  const RGB = '1:e5ecf1 2:e4e4c5 3:e9c704 4:d14803 5:b4060e 6:ea8aa5 7:712297 8:0239a3 9:025bc3 ' +
    '10:027643 11:19cda7 12:3e271a 13:c02435 14:e4aa32 15:487ed5 16:37b876 17:838f98 18:141315 ' +
    '19:d8d2ce 20:8d2a0f 21:be6c21 22:91020a 24:683e9a 25:87593d 26:e8a498 27:dcb18e 28:1e2c1c ' +
    '29:bf0142 30:4e0c1b 31:489ab9 32:ff208d 33:ff3956 34:e5ef13 35:ff2833 36:2353b0 37:06b73c ' +
    '38:fd8600 39:f1f21c 40:fe630b 41:2659b2 42:0cbd51 43:e7e45a 44:f96160 45:8e69cd 46:51aee4 ' +
    '47:80df96 48:d67ad1 49:0facd1 55:faf8ed 56:edbf9f 57:c4d0e3 60:f0981e 61:d99350 62:48474a ' +
    '63:42312f 64:efebe4 70:a5b3c0 71:445059 72:f097b0 73:59aef5 74:5b55bd 75:b78c6d 76:8a5937 ' +
    '77:ced1c8 78:f7c1aa 79:f87633 82:91175a 83:037a9f 84:687836 95:dd9ba3 96:b491ad 97:8aafc2 ' +
    '98:94cca4 101:a9c39b 102:356b2d 103:ffe660 104:bcd122 105:ffac78 106:ccc5ed 107:6a87c1 ' +
    '108:2a2536 109:8a847f 110:838956 111:835854 112:ad8a82 113:5f887b 114:9a2c31 115:6e975f ' +
    '116:222838 117:777169 118:612932 119:4167b4';

  // code: [Norwegian name, English name]
  const NAMES = {
    1: ['Hvit', 'White'], 2: ['Krem', 'Cream'], 3: ['Gul', 'Yellow'], 4: ['Oransje', 'Orange'],
    5: ['Rød', 'Red'], 6: ['Rosa', 'Pink'], 7: ['Lilla', 'Purple'], 8: ['Blå', 'Blue'],
    9: ['Lyseblå', 'Light Blue'], 10: ['Grønn', 'Green'], 11: ['Lysegrønn', 'Light Green'],
    12: ['Brun', 'Brown'], 13: ['Transparent rød', 'Transparent Red'],
    14: ['Transparent gul', 'Transparent Yellow'], 15: ['Transparent blå', 'Transparent Blue'],
    16: ['Transparent grønn', 'Transparent Green'], 17: ['Grå', 'Grey'], 18: ['Svart', 'Black'],
    19: ['Klar', 'Clear'], 20: ['Rødbrun', 'Reddish Brown'], 21: ['Lysebrun', 'Light Brown'],
    22: ['Mørkerød', 'Dark Red'], 24: ['Transparent lilla', 'Translucent Purple'],
    25: ['Transparent brun', 'Translucent Brown'], 26: ['Matt rosa', 'Matt Rose'],
    27: ['Beige', 'Beige'], 28: ['Mørkegrønn', 'Dark Green'], 29: ['Vinrød', 'Claret'],
    30: ['Burgunder', 'Burgundy'], 31: ['Turkis', 'Turquoise'], 32: ['Neon fuchsia', 'Neon Fuchsia'],
    33: ['Cerise', 'Cerise'], 34: ['Neon gul', 'Neon Yellow'], 35: ['Neon rød', 'Neon Red'],
    36: ['Neon blå', 'Neon Blue'], 37: ['Neon grønn', 'Neon Green'], 38: ['Neon oransje', 'Neon Orange'],
    39: ['Fluor. gul', 'Fluorescent Yellow'], 40: ['Fluor. oransje', 'Fluorescent Orange'],
    41: ['Fluor. blå', 'Fluorescent Blue'], 42: ['Fluor. grønn', 'Fluorescent Green'],
    43: ['Pastell gul', 'Pastel Yellow'], 44: ['Pastell rød', 'Pastel Red'],
    45: ['Pastell lilla', 'Pastel Purple'], 46: ['Pastell blå', 'Pastel Blue'],
    47: ['Pastell grønn', 'Pastel Green'], 48: ['Pastell rosa', 'Pastel Pink'], 49: ['Asurblå', 'Azure'],
    55: ['Selvlysende grønn', 'Glow Green'], 56: ['Selvlysende rød', 'Glow Red'],
    57: ['Selvlysende blå', 'Glow Blue'], 60: ['Bamsebrun', 'Teddybear Brown'], 61: ['Gull', 'Gold'],
    62: ['Sølv', 'Silver'], 63: ['Bronse', 'Bronze'], 64: ['Perlemor', 'Pearl'],
    70: ['Lysegrå', 'Light Grey'], 71: ['Mørkegrå', 'Dark Grey'], 72: ['Transparent rosa', 'Translucent Pink'],
    73: ['Transparent aqua', 'Translucent Aqua'], 74: ['Transparent syrin', 'Translucent Lilac'],
    75: ['Sandbrun', 'Tan'], 76: ['Nougat', 'Nougat'], 77: ['Gråhvit', 'Cloudy White'],
    78: ['Lys fersken', 'Light Peach'], 79: ['Aprikos', 'Apricot'], 82: ['Plomme', 'Plum'],
    83: ['Petrolblå', 'Petrol Blue'], 84: ['Olivengrønn', 'Olive Green'], 95: ['Pastell rosé', 'Pastel Rose'],
    96: ['Pastell syrin', 'Pastel Lilac'], 97: ['Pastell isblå', 'Pastel Ice Blue'],
    98: ['Pastell mint', 'Pastel Mint'], 101: ['Eukalyptus', 'Eucalyptus'], 102: ['Skoggrønn', 'Forest Green'],
    103: ['Lys gul', 'Light Yellow'], 104: ['Lime', 'Lime'], 105: ['Lys aprikos', 'Light Apricot'],
    106: ['Lys lavendel', 'Light Lavender'], 107: ['Lavendel', 'Lavender'], 108: ['Aubergine', 'Aubergine'],
    109: ['Skygrå', 'Cloudy Grey'], 110: ['Matcha', 'Matcha'], 111: ['Mørk blush', 'Dark Blush'],
    112: ['Blush', 'Blush'], 113: ['Aqua', 'Aqua'], 114: ['Kirsebærrød', 'Cherry Red'],
    115: ['Klar grønn', 'Bright Green'], 116: ['Midnattsblå', 'Midnight Blue'], 117: ['Gråbrun', 'Taupe Grey'],
    118: ['Mørk vinrød', 'Maroon Red'], 119: ['Himmelblå', 'Sky Blue'],
  };

  const GROUPS = [
    { id: 'std', name: 'Vanlige farger', on: true },
    { id: 'pastel', name: 'Pastell', on: true },
    { id: 'new', name: 'Nyere farger (101–119)', on: false },
    { id: 'trans', name: 'Transparente', on: false },
    { id: 'neon', name: 'Neon og fluoriserende', on: false },
    { id: 'special', name: 'Selvlysende, metallic og perlemor', on: false },
  ];

  function groupOf(code) {
    if (code >= 101) return 'new';
    if ([13, 14, 15, 16, 19, 24, 25, 72, 73, 74].includes(code)) return 'trans';
    if (code === 32 || (code >= 34 && code <= 42)) return 'neon';
    if ([55, 56, 57, 61, 62, 63, 64].includes(code)) return 'special';
    if ((code >= 43 && code <= 48) || (code >= 95 && code <= 98)) return 'pastel';
    return 'std';
  }

  const MINI = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 26, 27, 28,
    29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 42, 43, 44, 45, 46, 47, 48, 49, 60, 70, 71, 75, 76, 77, 78, 79, 82,
    83, 84, 95, 96, 97, 98, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116,
    117, 118, 119];
  const MAXI = [1, 3, 5, 7, 9, 10, 17, 18, 20, 26, 32, 34, 35, 36, 37, 38, 43, 44, 45, 46, 47, 48, 60, 70, 79];

  const ALL = RGB.split(' ').map((s) => {
    const [c, hex] = s.split(':');
    const code = +c;
    const n = parseInt(hex, 16);
    return {
      code,
      label: String(code).padStart(2, '0'),
      name: NAMES[code][0],
      en: NAMES[code][1],
      rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255],
      hex: '#' + hex,
      group: groupOf(code),
    };
  });

  // Bead sizes. pitch = distance between peg centres in mm.
  // Board presets: Midi large square (29x29, 841 pegs) and small square (14x14, 196 pegs) are
  // confirmed; Mini 57x57 and Maxi 8x8 are best guesses, the user can type their own size.
  const TYPES = {
    midi: { name: 'Midi (5 mm)', pitch: 5, codes: ALL.map((c) => c.code),
      boards: [{ n: 29, name: 'Stort kvadratisk brett, 29 × 29' }, { n: 14, name: 'Lite kvadratisk brett, 14 × 14' }] },
    mini: { name: 'Mini (2,5 mm)', pitch: 2.5, codes: MINI,
      boards: [{ n: 57, name: 'Stort kvadratisk brett, ca. 57 × 57' }] },
    maxi: { name: 'Maxi (10 mm)', pitch: 10, codes: MAXI,
      boards: [{ n: 8, name: 'Lite kvadratisk brett, 8 × 8' }] },
  };

  H.palette = { ALL, GROUPS, TYPES, groupOf, byCode: new Map(ALL.map((c) => [c.code, c])) };
})(globalThis.Hama = globalThis.Hama || {});
