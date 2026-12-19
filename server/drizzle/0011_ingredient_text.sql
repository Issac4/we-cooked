ALTER TABLE `recipes` ADD `ingredient_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Fill it for existing recipes the same way ingredientText() in recipes/service.ts does:
-- one line per section name, then one per item as "name note", skipping empty lines.
UPDATE `recipes` SET `ingredient_text` = coalesce((
	SELECT group_concat(`line`, char(10) ORDER BY `s`, `i`) FROM (
		SELECT sec.key AS `s`, -1 AS `i`, trim(coalesce(sec.value ->> 'name', '')) AS `line`
		FROM json_each(`recipes`.`ingredients`) AS sec
		UNION ALL
		SELECT sec.key, item.key, trim(coalesce(item.value ->> 'name', '') || ' ' || coalesce(item.value ->> 'note', ''))
		FROM json_each(`recipes`.`ingredients`) AS sec, json_each(sec.value, '$.items') AS item
	) WHERE `line` <> ''
), '');
