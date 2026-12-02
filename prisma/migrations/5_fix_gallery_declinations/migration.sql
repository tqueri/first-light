-- Data fix: the ESA scraper parsed declinations with the character class [+-−], a range that includes the
-- digits, so the first digit of every northern declination was taken for a sign ("+31° 19′ 35″" became 1.33°).
-- Recompute dec_deg from the text ESA publishes (dec_dms), which was stored as scraped.
UPDATE "gallery_images" AS g
SET "dec_deg" = (CASE WHEN s.m[1] IN ('-', '−') THEN -1 ELSE 1 END)
              * (s.m[2]::float8 + s.m[3]::float8 / 60 + s.m[4]::float8 / 3600)
FROM (
  SELECT "id", regexp_match("dec_dms", '^\s*([-+−]?)\s*(\d+)\D+(\d+)\D+([\d.]+)') AS m
  FROM "gallery_images"
  WHERE "dec_dms" IS NOT NULL
) AS s
WHERE g."id" = s."id" AND s.m IS NOT NULL;
