export const PALETTE = [
  '#FF5D73', '#4CC9F0', '#B5E48C', '#FFD166', '#C77DFF', '#06D6A0',
  '#F78C6B', '#7AA2FF', '#FF9EE6', '#9EF0FF', '#F4A261', '#80ED99',
];

export function colorFor(index) {
  return PALETTE[index % PALETTE.length];
}

export function hexToRgb(hex = '#ffffff') {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
