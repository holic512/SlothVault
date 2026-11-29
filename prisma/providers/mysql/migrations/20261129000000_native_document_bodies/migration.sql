-- Existing rows are Markdown, even if their bytes look like native JSON.
-- The row upgrade replaces content and advances its marker together. New rows use v1.
ALTER TABLE `blog_article` ADD COLUMN `document_version` INTEGER NOT NULL DEFAULT 1;
UPDATE `blog_article` SET `document_version` = 0;

ALTER TABLE `collections_project_home` ADD COLUMN `document_version` INTEGER NOT NULL DEFAULT 1;
UPDATE `collections_project_home` SET `document_version` = 0;

ALTER TABLE `docs_note_content` ADD COLUMN `document_version` INTEGER NOT NULL DEFAULT 1;
UPDATE `docs_note_content` SET `document_version` = 0;

ALTER TABLE `system_homepage` ADD COLUMN `document_version` INTEGER NOT NULL DEFAULT 1;
UPDATE `system_homepage` SET `document_version` = 0;
