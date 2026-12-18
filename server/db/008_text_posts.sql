-- Free-text recruitment posts do not require a trade category.
-- Existing structured posts retain their category and foreign-key validation.
ALTER TABLE jobs ALTER COLUMN category_id DROP NOT NULL;
