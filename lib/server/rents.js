// Average monthly private rent by London borough, all property types.
// Source: ONS Price Index of Private Rents, July 2025 (as reported by Time Out),
// uplifted 2.2% for London rent growth in the 12 months to June 2026 (ONS).
const RAW = {
  'barking and dagenham': 1633, barnet: 1872, bexley: 1485, brent: 1999, bromley: 1634,
  camden: 2804, croydon: 1525, ealing: 2041, enfield: 1724, greenwich: 1873,
  hackney: 2557, 'hammersmith and fulham': 2759, haringey: 2175, harrow: 1717,
  havering: 1522, hillingdon: 1536, hounslow: 1886, islington: 2697,
  'kensington and chelsea': 3616, kingston: 1813, lambeth: 2401, lewisham: 1778,
  merton: 2058, newham: 1851, redbridge: 1682, richmond: 2222, southwark: 2353,
  sutton: 1521, 'tower hamlets': 2364, 'waltham forest': 1751, wandsworth: 2519,
  westminster: 3251,
  'city of london': 3251, // not published; Westminster used as proxy
};
const UPLIFT = 1.022;
export const LONDON_AVERAGE = Math.round(2252 * UPLIFT);
export const RENT_SOURCE = 'ONS borough average (all property types), mid-2026 estimate';

export function boroughAverage(borough) {
  if (!borough) return null;
  const key = borough
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/^royal borough of /, '')
    .replace(/^london borough of /, '')
    .replace(/ upon thames$/, '')
    .trim();
  const v = RAW[key];
  return v ? Math.round(v * UPLIFT) : null;
}
