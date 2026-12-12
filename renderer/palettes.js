/* MacNotes — curated 5-color palettes for bookcase theming.
   Each palette: {id, name, colors:[5 hex]}. The first color is the deep
   anchor (shelf header / spine), the rest run light→mid for covers.
   Cover titles render white, flipping to dark above luminance 0.72
   (see luminance() in app.js), so colors avoid the 0.58–0.72 band
   where neither text color reads well. Ids are referenced by saved
   bookcase data — never rename or recolor an existing palette. */
(function () {
  'use strict';
  window.MACNOTES_PALETTES = [
    { id: 'space-cadet', name: 'Space Cadet', colors: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
    { id: 'pastel-pink', name: 'Pastel Pink', colors: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
    { id: 'mint', name: 'Mint', colors: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
    { id: 'lavender', name: 'Lavender', colors: ['#6C5B9E', '#A99BD1', '#EAE6F7', '#C9BEE8', '#8B7BC0'] },
    { id: 'peach', name: 'Peach Sorbet', colors: ['#C96F4A', '#F2B183', '#FDEEE3', '#F8CBA8', '#E58E63'] },
    { id: 'sage', name: 'Sage', colors: ['#5B7553', '#9DB89A', '#E9F1E6', '#BFD3B8', '#7C9A74'] },
    { id: 'sky', name: 'Sky Blue', colors: ['#3A6EA5', '#8FB8DD', '#E4F0FA', '#B7D4EE', '#5E93C4'] },
    { id: 'butter', name: 'Butter Yellow', colors: ['#B98A2F', '#EFD08A', '#FBF3DC', '#F5E2AC', '#D9B45C'] },
    { id: 'lilac', name: 'Lilac', colors: ['#9B5FA6', '#C79BD1', '#F4EAF7', '#DEC2E6', '#B07FBC'] },
    { id: 'rose', name: 'Rose', colors: ['#A63D57', '#DE8FA3', '#FBE9ED', '#F2C2CE', '#C65F7C'] },
    { id: 'teal', name: 'Teal', colors: ['#1F6F78', '#63A8B0', '#E0F2F3', '#9CC9CE', '#3E8A93'] },
    { id: 'warm-beige', name: 'Warm Beige', colors: ['#8A6D4B', '#C4A882', '#F5EDE1', '#DCC7A8', '#A98A64'] },
    { id: 'sunset-glow', name: 'Sunset Glow', colors: ['#7C2D4E', '#F6B17A', '#FDE8D7', '#F8C3A5', '#C7516B'] },
    { id: 'forest-canopy', name: 'Forest Canopy', colors: ['#1E3D2F', '#B5D09A', '#EFF6E4', '#C9DDB4', '#3E6B4F'] },
    { id: 'ocean-deep', name: 'Ocean Deep', colors: ['#0B2E4F', '#9CC8D8', '#E6F4F8', '#B9DCE6', '#1D6F8E'] },
    { id: 'candy-shop', name: 'Candy Shop', colors: ['#8E3A7A', '#F6A8D8', '#FFF0F7', '#BFE3F2', '#3E9C8F'] },
    { id: 'vintage-paper', name: 'Vintage Paper', colors: ['#5C4033', '#E0BE8F', '#F7EEDD', '#CFC7A3', '#A85B3F'] },
    { id: 'midnight', name: 'Midnight', colors: ['#171A33', '#E3C878', '#ECECF6', '#BFC3E2', '#4A4E7A'] },
    { id: 'cherry-blossom', name: 'Cherry Blossom', colors: ['#6E3550', '#F4B8C8', '#FFF2F5', '#F9D3DE', '#5F8560'] },
    { id: 'matcha-latte', name: 'Matcha Latte', colors: ['#3F5A36', '#C9D6A3', '#F4F6E8', '#E3E7C8', '#6B8F3E'] },
    { id: 'coral-reef', name: 'Coral Reef', colors: ['#0F4C5C', '#F8B09E', '#EAF6F4', '#FBD0C2', '#D95D43'] },
    { id: 'autumn-leaves', name: 'Autumn Leaves', colors: ['#6B3410', '#EDBE74', '#FBF0DC', '#F0B48C', '#9C4A1F'] },
    { id: 'winter-frost', name: 'Winter Frost', colors: ['#33566E', '#B9D6E8', '#F2F8FB', '#D6E8F2', '#5E8FB0'] },
    { id: 'grape-soda', name: 'Grape Soda', colors: ['#4B2A6B', '#D2B4EE', '#F3EAFB', '#EFA8D0', '#7B4FA6'] },
  ];
  window.MACNOTES_PALETTE_BY_ID = function (id) {
    return window.MACNOTES_PALETTES.find(function (p) { return p.id === id; }) || window.MACNOTES_PALETTES[1];
  };
})();
