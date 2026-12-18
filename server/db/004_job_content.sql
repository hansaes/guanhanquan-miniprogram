ALTER TABLE jobs ADD COLUMN intro text NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN min_age integer;
ALTER TABLE jobs ADD COLUMN max_age integer;

-- 将能够明确识别的历史年龄要求转换为可筛选范围。
UPDATE jobs SET min_age = 0, max_age = 100 WHERE COALESCE(trim(age_limit), '') IN ('', '不限', '年龄不限', '无');
WITH parsed AS (
  SELECT id, regexp_match(age_limit, '^\s*([0-9]+)\s*岁?\s*[-–—~至到]\s*([0-9]+)\s*岁?\s*$') AS bounds FROM jobs WHERE min_age IS NULL
)
UPDATE jobs j SET min_age = p.bounds[1]::integer, max_age = p.bounds[2]::integer
FROM parsed p WHERE j.id = p.id AND p.bounds IS NOT NULL AND p.bounds[1]::integer BETWEEN 0 AND 100 AND p.bounds[2]::integer BETWEEN p.bounds[1]::integer AND 100;
WITH parsed AS (
  SELECT id, regexp_match(age_limit, '^\s*(不超|不超过)?\s*([0-9]+)\s*(周岁|虚岁|岁)?\s*(及以下|以下|以内)?\s*$') AS bounds FROM jobs WHERE min_age IS NULL
)
UPDATE jobs j SET min_age = 0, max_age = p.bounds[2]::integer
FROM parsed p WHERE j.id = p.id AND p.bounds IS NOT NULL AND p.bounds[2]::integer BETWEEN 1 AND 100;
WITH parsed AS (
  SELECT id, regexp_match(age_limit, '^\s*([0-9]+)\s*岁?\s*(及以上|以上)\s*$') AS bounds FROM jobs WHERE min_age IS NULL
)
UPDATE jobs j SET min_age = p.bounds[1]::integer, max_age = 100
FROM parsed p WHERE j.id = p.id AND p.bounds IS NOT NULL AND p.bounds[1]::integer BETWEEN 1 AND 100;
ALTER TABLE jobs ADD CONSTRAINT jobs_age_range CHECK (
  (min_age IS NULL AND max_age IS NULL) OR
  (min_age IS NOT NULL AND max_age IS NOT NULL AND min_age >= 0 AND max_age <= 100 AND min_age <= max_age)
);
