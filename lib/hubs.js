// Candidate meeting hubs — well-connected stations with plenty of venues nearby.
export const HUBS = [
  { name: "King's Cross St Pancras", lat: 51.5308, lng: -0.1238 },
  { name: 'Euston', lat: 51.5282, lng: -0.1337 },
  { name: 'Camden Town', lat: 51.5392, lng: -0.1426 },
  { name: 'Kentish Town', lat: 51.5507, lng: -0.1406 },
  { name: 'Mornington Crescent', lat: 51.5343, lng: -0.1387 },
  { name: 'Angel', lat: 51.5322, lng: -0.1058 },
  { name: 'Highbury & Islington', lat: 51.546, lng: -0.104 },
  { name: 'Finsbury Park', lat: 51.5642, lng: -0.1065 },
  { name: 'Old Street', lat: 51.5263, lng: -0.0873 },
  { name: 'Shoreditch High Street', lat: 51.5233, lng: -0.0752 },
  { name: 'Liverpool Street', lat: 51.5178, lng: -0.0823 },
  { name: 'Bank', lat: 51.5133, lng: -0.0886 },
  { name: 'Aldgate East', lat: 51.5152, lng: -0.0722 },
  { name: 'Whitechapel', lat: 51.5195, lng: -0.0597 },
  { name: 'Bethnal Green', lat: 51.527, lng: -0.0549 },
  { name: 'Dalston Junction', lat: 51.5461, lng: -0.0752 },
  { name: 'Hackney Central', lat: 51.5471, lng: -0.056 },
  { name: 'Stratford', lat: 51.5416, lng: -0.0034 },
  { name: 'Canary Wharf', lat: 51.5054, lng: -0.0235 },
  { name: 'Canada Water', lat: 51.4982, lng: -0.0502 },
  { name: 'Bermondsey', lat: 51.4979, lng: -0.0637 },
  { name: 'London Bridge', lat: 51.5052, lng: -0.0864 },
  { name: 'Borough', lat: 51.5011, lng: -0.0943 },
  { name: 'Elephant & Castle', lat: 51.4943, lng: -0.1001 },
  { name: 'Peckham Rye', lat: 51.47, lng: -0.0694 },
  { name: 'Brixton', lat: 51.4627, lng: -0.1145 },
  { name: 'Clapham Common', lat: 51.4618, lng: -0.1384 },
  { name: 'Clapham Junction', lat: 51.4643, lng: -0.1704 },
  { name: 'Vauxhall', lat: 51.4861, lng: -0.1253 },
  { name: 'Waterloo', lat: 51.5036, lng: -0.1143 },
  { name: 'Farringdon', lat: 51.5203, lng: -0.1053 },
  { name: 'Barbican', lat: 51.5204, lng: -0.0979 },
  { name: 'Holborn', lat: 51.5174, lng: -0.1201 },
  { name: 'Tottenham Court Road', lat: 51.5165, lng: -0.131 },
  { name: 'Warren Street', lat: 51.5247, lng: -0.1384 },
  { name: 'Oxford Circus', lat: 51.5152, lng: -0.1419 },
  { name: 'Bond Street', lat: 51.5142, lng: -0.1494 },
  { name: 'Marble Arch', lat: 51.5136, lng: -0.1586 },
  { name: 'Baker Street', lat: 51.5226, lng: -0.1571 },
  { name: 'Paddington', lat: 51.5154, lng: -0.1755 },
  { name: 'Notting Hill Gate', lat: 51.5094, lng: -0.1967 },
  { name: "Shepherd's Bush", lat: 51.5046, lng: -0.2187 },
  { name: 'Hammersmith', lat: 51.4927, lng: -0.2245 },
  { name: 'South Kensington', lat: 51.4941, lng: -0.1738 },
  { name: 'Sloane Square', lat: 51.4924, lng: -0.1565 },
  { name: 'Victoria', lat: 51.4965, lng: -0.1447 },
  { name: 'Green Park', lat: 51.5067, lng: -0.1428 },
  { name: 'Piccadilly Circus', lat: 51.5098, lng: -0.1342 },
  { name: 'Leicester Square', lat: 51.5113, lng: -0.1281 },
  { name: 'Covent Garden', lat: 51.5129, lng: -0.1243 },
  { name: 'Charing Cross', lat: 51.508, lng: -0.1247 },
  { name: 'Westminster', lat: 51.501, lng: -0.1254 },
];

export function matchHub(query) {
  const q = query.trim().toLowerCase().replace(/ station$/, '');
  if (q.length < 3) return null;
  return (
    HUBS.find((h) => h.name.toLowerCase() === q) ||
    HUBS.find((h) => h.name.toLowerCase().startsWith(q)) ||
    null
  );
}
