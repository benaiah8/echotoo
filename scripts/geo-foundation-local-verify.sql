-- LOCAL TEST ONLY. Read-only checks against the imported reference data.
SELECT relname,
       pg_relation_size(oid) AS heap_bytes,
       pg_indexes_size(oid) AS index_bytes,
       pg_total_relation_size(oid) AS total_bytes
FROM pg_class
WHERE relname IN ('geo_places', 'geo_admin1_regions', 'geo_country_boundaries')
ORDER BY relname;

SELECT count(*) AS invalid_boundaries
FROM public.geo_country_boundaries
WHERE NOT ST_IsValid(boundary);

SELECT count(*) AS synthesized_admin1
FROM public.geo_admin1_regions
WHERE name = admin1_code;

SELECT iso_a2, name, ST_NumGeometries(boundary) AS parts
FROM public.geo_country_boundaries
WHERE iso_a2 IN ('FR', 'AU', 'BR', 'KZ', 'NO', 'XK', 'TW', 'ET', 'US', 'FJ')
ORDER BY iso_a2;

SELECT geoname_id, name, country_code, admin1_code, admin1_name, timezone, population
FROM public.geo_places
WHERE (country_code = 'ET' AND name IN ('Addis Ababa', 'Hawassa'))
   OR (country_code = 'US' AND admin1_code = 'NV' AND name IN ('Las Vegas', 'Henderson', 'Reno'))
   OR (country_code = 'US' AND admin1_code = 'NY' AND name = 'New York')
ORDER BY country_code, name;

WITH vegas AS (
  SELECT point FROM public.geo_places WHERE geoname_id = 5506956
)
SELECT p.name, p.admin1_code, round(ST_Distance(p.point, vegas.point))::bigint AS meters,
       ST_DWithin(p.point, vegas.point, 50000) AS within_50km
FROM public.geo_places p
CROSS JOIN vegas
WHERE (p.country_code = 'US' AND p.admin1_code = 'NV' AND p.name IN ('Henderson', 'Reno'))
   OR (p.country_code = 'US' AND p.admin1_code = 'NY' AND p.name = 'New York')
ORDER BY meters;

SELECT p.name, p.country_code, b.iso_a2,
       ST_Covers(b.boundary, p.point::geometry) AS inside_own_country
FROM public.geo_places p
JOIN public.geo_country_boundaries b ON b.iso_a2 = p.country_code
WHERE p.geoname_id IN (
  SELECT geoname_id FROM public.geo_places
  WHERE (country_code = 'ET' AND name IN ('Addis Ababa', 'Hawassa'))
     OR geoname_id = 5506956
     OR (country_code = 'FJ' AND name = 'Suva')
     OR (country_code = 'US' AND admin1_code = 'NY' AND name = 'New York')
);

SELECT 'el_paso' AS sample, b.iso_a2
FROM public.geo_country_boundaries b
WHERE ST_Covers(b.boundary, ST_SetSRID(ST_MakePoint(-106.48, 31.78), 4326))
UNION ALL
SELECT 'juarez', b.iso_a2
FROM public.geo_country_boundaries b
WHERE ST_Covers(b.boundary, ST_SetSRID(ST_MakePoint(-106.48, 31.70), 4326))
ORDER BY 1;

SELECT name, country_code, round(ST_Distance(
  point, ST_GeogFromText('SRID=4326;POINT(-116.5 40)')
))::bigint AS meters
FROM public.geo_places
WHERE ST_DWithin(point, ST_GeogFromText('SRID=4326;POINT(-116.5 40)'), 150000)
ORDER BY meters
LIMIT 5;

SELECT name, count(DISTINCT country_code) AS countries
FROM public.geo_places
WHERE lower(name) = 'springfield'
GROUP BY name;
