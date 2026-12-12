-- Butter and sugar join the pantry staples (Cole, 2026-12-12). New lists get them
-- from DEFAULT_STAPLES; a list whose staples were already edited gets them added here.
UPDATE "ShoppingList"
SET "staples" = (
  SELECT jsonb_agg(DISTINCT v)
  FROM jsonb_array_elements_text("staples" || '["butter","sugar","granulated sugar","brown sugar"]'::jsonb) AS v
)
WHERE "staples" IS NOT NULL;
