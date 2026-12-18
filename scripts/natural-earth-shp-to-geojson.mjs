/**
 * Convert the official Natural Earth 10m admin-0 shapefile to GeoJSON.
 * The disposable PostGIS image does not include GDAL, and its Debian 11
 * apt archives no longer serve gdal-bin. This reader keeps shells and holes
 * using the shapefile ring orientation so country polygons stay intact.
 *
 * node scripts/natural-earth-shp-to-geojson.mjs <shp> <dbf> <out.geojson>
 */
import { readFileSync, writeFileSync } from "node:fs";

const [shpPath, dbfPath, outPath] = process.argv.slice(2);
if (!shpPath || !dbfPath || !outPath) {
  throw new Error("Usage: node scripts/natural-earth-shp-to-geojson.mjs countries.shp countries.dbf countries.geojson");
}

const shp = readFileSync(shpPath);
if (shp.readInt32BE(0) !== 9994) throw new Error("not a shapefile");
const fileShapeType = shp.readInt32LE(32);
if (fileShapeType !== 5) throw new Error(`expected polygon shapefile, got type ${fileShapeType}`);

const shapes = [];
let offset = 100;
while (offset + 8 <= shp.length) {
  const contentBytes = shp.readInt32BE(offset + 4) * 2;
  const start = offset + 8;
  const shapeType = shp.readInt32LE(start);
  if (shapeType === 0) shapes.push(null);
  else if (shapeType !== 5) throw new Error(`unexpected record shape ${shapeType}`);
  else shapes.push(readPolygon(shp, start));
  offset = start + contentBytes;
}

const rows = readDbf(readFileSync(dbfPath), ["ISO_A2", "ISO_A2_EH", "ADM0_A3", "NAME", "NAME_LONG"]);
if (rows.length !== shapes.length) {
  throw new Error(`dbf rows ${rows.length} do not match shapes ${shapes.length}`);
}

const features = [];
const isoNotes = [];
rows.forEach((properties, index) => {
  const rings = shapes[index];
  if (!rings) {
    isoNotes.push(`${properties.NAME || index}: null shape`);
    return;
  }
  features.push({
    type: "Feature",
    properties,
    geometry: polygonGeometry(rings),
  });
  const iso = String(properties.ISO_A2 ?? "").trim();
  if (!/^[A-Za-z]{2}$/.test(iso)) {
    isoNotes.push(`${properties.NAME}: ISO_A2=${iso || "(empty)"} ISO_A2_EH=${properties.ISO_A2_EH} ADM0_A3=${properties.ADM0_A3}`);
  }
});

writeFileSync(
  outPath,
  JSON.stringify({ type: "FeatureCollection", features })
);
console.log(JSON.stringify({ features: features.length, isoNotes }, null, 2));

function readPolygon(buffer, start) {
  const numParts = buffer.readInt32LE(start + 36);
  const numPoints = buffer.readInt32LE(start + 40);
  const parts = [];
  for (let index = 0; index < numParts; index += 1) {
    parts.push(buffer.readInt32LE(start + 44 + index * 4));
  }
  const pointsStart = start + 44 + numParts * 4;
  const points = [];
  for (let index = 0; index < numPoints; index += 1) {
    points.push([
      buffer.readDoubleLE(pointsStart + index * 16),
      buffer.readDoubleLE(pointsStart + index * 16 + 8),
    ]);
  }
  return parts.map((part, index) => points.slice(part, parts[index + 1] ?? numPoints));
}

function readDbf(buffer, wanted) {
  const count = buffer.readUInt32LE(4);
  const headerSize = buffer.readUInt16LE(8);
  const recordSize = buffer.readUInt16LE(10);
  const fields = [];
  let cursor = 32;
  while (cursor < headerSize - 1 && buffer[cursor] !== 0x0d) {
    const name = buffer.subarray(cursor, cursor + 11).toString("ascii").replace(/\0+$/, "").trim();
    fields.push({ name, length: buffer[cursor + 16] });
    cursor += 32;
  }
  const rows = [];
  for (let index = 0; index < count; index += 1) {
    let fieldOffset = headerSize + index * recordSize + 1;
    const properties = {};
    for (const field of fields) {
      if (wanted.includes(field.name)) {
        properties[field.name] = buffer
          .subarray(fieldOffset, fieldOffset + field.length)
          .toString("utf8")
          .replace(/\0/g, "")
          .trim();
      }
      fieldOffset += field.length;
    }
    rows.push(properties);
  }
  return rows;
}

function polygonGeometry(rings) {
  const shells = [];
  const holes = [];
  for (const ring of rings) {
    if (signedArea(ring) < 0) shells.push(ring);
    else holes.push(ring);
  }
  if (shells.length === 0) shells.push(...holes.splice(0));
  const polygons = shells.map((shell) => [shell]);
  for (const hole of holes) {
    const probe = hole[0];
    let host = polygons.find((polygon) => pointInRing(probe, polygon[0]));
    if (!host) host = polygons[0];
    host?.push(hole);
  }
  if (polygons.length === 1) return { type: "Polygon", coordinates: polygons[0] };
  return { type: "MultiPolygon", coordinates: polygons };
}

function signedArea(ring) {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    sum += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  }
  return sum / 2;
}

function pointInRing(point, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [xi, yi] = ring[index];
    const [xj, yj] = ring[previous];
    const intersects = yi > point[1] !== yj > point[1]
      && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}
