-- Blocks still titled as they started, from the handle ("Send hana_shop a treat"), name the creator
-- the way her page does once she has set a name (renamedBlockTitle in @tsunagu/core does the same
-- whenever she changes it). Titles she wrote herself are left alone. Titles are at most 60 characters.
UPDATE "blocks" b SET "title" = left(CASE b."type"
    WHEN 'tip' THEN 'Send ' || u."display_name" || ' a treat'
    WHEN 'ask' THEN 'Ask ' || u."display_name" || ' anything'
    ELSE u."display_name" || '''s club' END, 60)
  FROM "users" u
  WHERE b."user_id" = u."id" AND u."handle" IS NOT NULL AND u."display_name" <> '' AND u."display_name" <> u."handle"
    AND b."status" <> 'archived'
    AND ((b."type" = 'tip' AND b."title" = left('Send ' || u."handle" || ' a treat', 60))
      OR (b."type" = 'ask' AND b."title" = left('Ask ' || u."handle" || ' anything', 60))
      OR (b."type" = 'membership' AND b."title" = left(u."handle" || '''s club', 60)));
