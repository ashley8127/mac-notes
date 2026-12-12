/* MacNotes — curated 5-color palettes for bookcase theming.
   Each palette: {id, name, colors:[5 hex]}. The first color is the deep
   anchor (shelf header / spine), the rest run light→mid for covers. */
(function () {
  'use strict';
  window.MACNOTES_PALETTES = [
    { id: 'space-cadet', name: 'Space Cadet', colors: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
    { id: 'pastel-pink', name: 'Hồng pastel', colors: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
    { id: 'mint', name: 'Bạc hà', colors: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
    { id: 'lavender', name: 'Oải hương', colors: ['#6C5B9E', '#A99BD1', '#EAE6F7', '#C9BEE8', '#8B7BC0'] },
    { id: 'peach', name: 'Đào chín', colors: ['#C96F4A', '#F2B183', '#FDEEE3', '#F8CBA8', '#E58E63'] },
    { id: 'sage', name: 'Xanh xô thơm', colors: ['#5B7553', '#9DB89A', '#E9F1E6', '#BFD3B8', '#7C9A74'] },
    { id: 'sky', name: 'Trời xanh', colors: ['#3A6EA5', '#8FB8DD', '#E4F0FA', '#B7D4EE', '#5E93C4'] },
    { id: 'butter', name: 'Bơ vàng', colors: ['#B98A2F', '#EFD08A', '#FBF3DC', '#F5E2AC', '#D9B45C'] },
    { id: 'lilac', name: 'Tử đinh hương', colors: ['#9B5FA6', '#C79BD1', '#F4EAF7', '#DEC2E6', '#B07FBC'] },
    { id: 'rose', name: 'Hoa hồng', colors: ['#A63D57', '#DE8FA3', '#FBE9ED', '#F2C2CE', '#C65F7C'] },
    { id: 'teal', name: 'Xanh mòng két', colors: ['#1F6F78', '#63A8B0', '#E0F2F3', '#9CC9CE', '#3E8A93'] },
    { id: 'warm-beige', name: 'Be ấm', colors: ['#8A6D4B', '#C4A882', '#F5EDE1', '#DCC7A8', '#A98A64'] },
  ];
  window.MACNOTES_PALETTE_BY_ID = function (id) {
    return window.MACNOTES_PALETTES.find(function (p) { return p.id === id; }) || window.MACNOTES_PALETTES[1];
  };
})();
