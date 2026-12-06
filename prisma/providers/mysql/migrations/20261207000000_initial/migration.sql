-- CreateTable
CREATE TABLE `auth_session` (
    `id` CHAR(36) NOT NULL,
    `user_id` INTEGER NOT NULL,
    `token_hash` VARCHAR(128) NOT NULL,
    `persistent` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `ip` VARCHAR(255) NULL,
    `user_agent` TEXT NULL,

    UNIQUE INDEX `uq_auth_session_token_hash`(`token_hash`),
    INDEX `idx_auth_session_expires_at`(`expires_at`),
    INDEX `idx_auth_session_user_id`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_user_wallet` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `address` VARCHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_auth_user_wallet_address_binding`(`address`),
    INDEX `idx_auth_user_wallet_user_created`(`user_id`, `created_at`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_user` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `username` VARCHAR(255) NOT NULL,
    `password` VARCHAR(255) NOT NULL,
    `password_configured` BOOLEAN NOT NULL DEFAULT true,
    `username_change_month` VARCHAR(7) NULL,
    `username_change_count` INTEGER NOT NULL DEFAULT 0,
    `credentials_revision` INTEGER NOT NULL DEFAULT 0,
    `email` VARCHAR(255) NULL,
    `display_name` VARCHAR(80) NULL,
    `avatar` VARCHAR(500) NULL,
    `bio` TEXT NULL,
    `role` VARCHAR(20) NOT NULL DEFAULT 'USER',
    `status` SMALLINT NOT NULL DEFAULT 1,
    `points_balance` INTEGER NOT NULL DEFAULT 0,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_auth_user_username`(`username`),
    UNIQUE INDEX `uq_auth_user_email`(`email`),
    INDEX `idx_auth_user_role_status`(`role`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mcp_api_key` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `public_id` VARCHAR(32) NOT NULL,
    `secret_hash` VARCHAR(255) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `expires_at` DATETIME(3) NULL,
    `last_used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_mcp_api_key_public_id`(`public_id`),
    INDEX `idx_mcp_api_key_user_status`(`user_id`, `status`),
    INDEX `idx_mcp_api_key_status_expires`(`status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `points_transaction` (
    `attribution_json` VARCHAR(2048) NOT NULL DEFAULT '{}',
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `amount` INTEGER NOT NULL,
    `balance_after` INTEGER NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `reference_id` VARCHAR(128) NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_points_transaction_user_created`(`user_id`, `created_at`),
    INDEX `idx_points_transaction_reference`(`type`, `reference_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `blog_article` (
    `public_id` VARCHAR(36) NOT NULL,
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(255) NOT NULL,
    `summary` VARCHAR(500) NULL,
    `cover` VARCHAR(500) NULL,
    `content` LONGTEXT NOT NULL,
    `status` SMALLINT NOT NULL DEFAULT 0,
    `published_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_blog_article_public_id`(`public_id`),
    INDEX `idx_blog_article_public`(`status`, `is_deleted`, `published_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_level` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(80) NOT NULL,
    `rank` SMALLINT NOT NULL,
    `price_points` INTEGER NOT NULL,
    `validity_days` INTEGER NULL,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_membership_level_rank`(`rank`),
    INDEX `idx_membership_level_status_rank`(`status`, `rank`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_grant` (
    `attribution_json` VARCHAR(2048) NOT NULL DEFAULT '{}',
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `membership_level_id` INTEGER NOT NULL,
    `source` VARCHAR(32) NOT NULL,
    `points_cost` INTEGER NULL,
    `granted_by_user_id` INTEGER NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,
    `revoked_by_user_id` INTEGER NULL,

    INDEX `idx_membership_grant_user_active`(`user_id`, `revoked_at`, `expires_at`),
    INDEX `idx_membership_grant_level`(`membership_level_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `collections_project` (
    `public_id` VARCHAR(36) NOT NULL,
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_name` VARCHAR(128) NOT NULL,
    `avatar` VARCHAR(500) NULL,
    `weight` INTEGER NOT NULL,
    `status` SMALLINT NOT NULL,
    `read_access_mode` VARCHAR(32) NOT NULL DEFAULT 'PUBLIC',
    `download_access_mode` VARCHAR(32) NOT NULL DEFAULT 'FOLLOW_READ',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_collections_project_public_id`(`public_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `collections_project_menu` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_id` INTEGER NOT NULL,
    `parent_id` INTEGER NULL,
    `label` VARCHAR(64) NOT NULL,
    `icon` VARCHAR(64) NULL,
    `url` VARCHAR(2048) NULL,
    `is_external` BOOLEAN NOT NULL DEFAULT false,
    `weight` INTEGER NOT NULL DEFAULT 0,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    INDEX `idx_collections_project_menu_project_id`(`project_id`),
    INDEX `idx_collections_project_menu_parent_id`(`parent_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `collections_project_home` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_id` INTEGER NOT NULL,
    `content` LONGTEXT NOT NULL,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_collections_project_home_project_id`(`project_id`),
    INDEX `idx_collections_project_home_project_id`(`project_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `collections_project_version` (
    `public_id` VARCHAR(36) NOT NULL,
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_id` INTEGER NOT NULL,
    `version` VARCHAR(64) NOT NULL,
    `description` TEXT NULL,
    `weight` INTEGER NOT NULL,
    `status` SMALLINT NOT NULL,
    `document_revision` INTEGER NOT NULL DEFAULT 0,
    `documentation_state_json` LONGTEXT NULL,
    `release_id` CHAR(36) NULL,
    `release_hash` CHAR(64) NULL,
    `release_manifest_json` LONGTEXT NULL,
    `manifest_version` INTEGER NULL,
    `published_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_collections_project_version_public_id`(`public_id`),
    UNIQUE INDEX `uq_collections_project_version_release_id`(`release_id`),
    INDEX `idx_collections_project_version_project_id`(`project_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `collections_category` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_version_id` INTEGER NOT NULL,
    `category_name` VARCHAR(64) NOT NULL,
    `weight` INTEGER NOT NULL,
    `status` SMALLINT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    INDEX `idx_collections_category_project_version_id`(`project_version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `docs_note_info` (
    `public_id` VARCHAR(36) NOT NULL,
    `attribution_json` VARCHAR(2048) NOT NULL DEFAULT '{}',
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `category_id` INTEGER NOT NULL,
    `author_id` INTEGER NULL,
    `note_title` VARCHAR(255) NOT NULL,
    `tags_json` TEXT NULL,
    `weight` INTEGER NOT NULL,
    `status` SMALLINT NOT NULL,
    `content_revision` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_docs_note_info_public_id`(`public_id`),
    INDEX `idx_docs_note_info_category_id`(`category_id`),
    INDEX `idx_docs_note_info_author_id`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `docs_note_content` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `note_info_id` INTEGER NOT NULL,
    `evidence_id` CHAR(36) NULL,
    `content` LONGTEXT NOT NULL,
    `version_note` VARCHAR(255) NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `status` SMALLINT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_docs_note_content_evidence_id`(`evidence_id`),
    INDEX `idx_docs_note_content_note_info_id`(`note_info_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `files_file_management` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `original_name` VARCHAR(255) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `file_path` VARCHAR(500) NOT NULL,
    `file_size` BIGINT NOT NULL,
    `business_type` VARCHAR(50) NOT NULL,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `create_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_config` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `config_key` VARCHAR(100) NOT NULL,
    `config_value` VARCHAR(500) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_system_config_key`(`config_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_homepage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `content` LONGTEXT NOT NULL,
    `status` SMALLINT NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_installation` (
    `id` INTEGER NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `status` VARCHAR(32) NOT NULL,
    `schema_revision` INTEGER NOT NULL,
    `installation_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `installed_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_system_installation_id`(`installation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `release_credential` (
    `attribution_json` VARCHAR(2048) NOT NULL DEFAULT '{}',
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `project_version_id` INTEGER NOT NULL,
    `note_content_id` INTEGER NULL,
    `issuer_user_id` INTEGER NULL,
    `subject_type` VARCHAR(32) NOT NULL DEFAULT 'PROJECT_VERSION',
    `subject_id` CHAR(36) NOT NULL,
    `subject_hash` CHAR(64) NOT NULL,
    `subject_manifest_version` INTEGER NOT NULL,
    `network` VARCHAR(20) NOT NULL,
    `signer_address` VARCHAR(64) NOT NULL,
    `memo` TEXT NOT NULL,
    `transaction_signature` VARCHAR(128) NULL,
    `status` SMALLINT NOT NULL DEFAULT 0,
    `slot` BIGINT NULL,
    `block_time` DATETIME(3) NULL,
    `fee_lamports` BIGINT NULL,
    `finalized_at` DATETIME(3) NULL,
    `last_verified_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_release_credential_transaction_signature`(`transaction_signature`),
    INDEX `idx_release_credential_note_content`(`note_content_id`),
    INDEX `idx_release_credential_network_status`(`network`, `status`),
    INDEX `idx_release_credential_signer`(`signer_address`),
    UNIQUE INDEX `uq_release_credential_subject_network`(`subject_type`, `subject_id`, `network`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `release_credential_attempt` (
    `attribution_json` VARCHAR(2048) NOT NULL DEFAULT '{}',
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `credential_id` INTEGER NOT NULL,
    `issuer_user_id` INTEGER NULL,
    `signer_address` VARCHAR(64) NOT NULL,
    `memo` TEXT NOT NULL,
    `message_hash` CHAR(64) NOT NULL,
    `recent_blockhash` VARCHAR(100) NOT NULL,
    `last_valid_block_height` BIGINT NOT NULL,
    `transaction_signature` VARCHAR(128) NULL,
    `status` SMALLINT NOT NULL DEFAULT 0,
    `failure_code` VARCHAR(64) NULL,
    `failure_message` VARCHAR(500) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `submitted_at` DATETIME(3) NULL,
    `finalized_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `idx_release_credential_attempt_status`(`credential_id`, `status`),
    INDEX `idx_release_credential_attempt_signature`(`transaction_signature`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `article_membership` (
    `article_id` INTEGER NOT NULL,
    `membership_level_id` INTEGER NOT NULL,

    INDEX `idx_article_membership_level`(`membership_level_id`),
    PRIMARY KEY (`article_id`, `membership_level_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_read_membership` (
    `project_id` INTEGER NOT NULL,
    `membership_level_id` INTEGER NOT NULL,

    INDEX `idx_project_read_membership_level`(`membership_level_id`),
    PRIMARY KEY (`project_id`, `membership_level_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_download_membership` (
    `project_id` INTEGER NOT NULL,
    `membership_level_id` INTEGER NOT NULL,

    INDEX `idx_project_download_membership_level`(`membership_level_id`),
    PRIMARY KEY (`project_id`, `membership_level_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `files_file_reference` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `file_id` INTEGER NOT NULL,
    `source_type` VARCHAR(32) NOT NULL,
    `source_id` INTEGER NOT NULL,
    `project_id` INTEGER NULL,
    `usage` VARCHAR(32) NOT NULL,

    INDEX `idx_file_reference_source`(`source_type`, `source_id`),
    INDEX `idx_file_reference_project`(`project_id`),
    UNIQUE INDEX `uq_file_reference_source_usage`(`file_id`, `source_type`, `source_id`, `usage`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_user_deletion_record` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `public_id` VARCHAR(191) NOT NULL,
    `username` VARCHAR(255) NOT NULL,
    `user_snapshot_json` TEXT NOT NULL,
    `actor_snapshot_json` TEXT NOT NULL,
    `summary_json` TEXT NOT NULL,
    `user_created_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uq_auth_user_deletion_public_id`(`public_id`),
    INDEX `idx_auth_user_deletion_deleted_at`(`deleted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_installation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `version` VARCHAR(128) NOT NULL,
    `digest` VARCHAR(128) NOT NULL,
    `manifest_json` LONGTEXT NOT NULL,
    `config_ciphertext` LONGTEXT NOT NULL DEFAULT (''),
    `access_bindings_json` LONGTEXT NOT NULL DEFAULT ('{}'),
    `installed` BOOLEAN NOT NULL DEFAULT true,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `generation` INTEGER NOT NULL DEFAULT 1,
    `source` VARCHAR(255) NULL,
    `error` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `plugin_installation_plugin_id_key`(`plugin_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_package` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `version` VARCHAR(128) NOT NULL,
    `digest` VARCHAR(128) NOT NULL,
    `manifest_json` LONGTEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `plugin_package_digest_key`(`digest`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_owned_table` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `name` VARCHAR(128) NOT NULL,
    `descriptor_json` LONGTEXT NOT NULL,

    UNIQUE INDEX `plugin_owned_table_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_migration` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `key` VARCHAR(128) NOT NULL,
    `digest` VARCHAR(128) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `plugin_migration_plugin_id_key_key`(`plugin_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_operation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `action` VARCHAR(128) NOT NULL,
    `status` VARCHAR(128) NOT NULL DEFAULT 'RUNNING',
    `phase` VARCHAR(128) NOT NULL,
    `payload_json` LONGTEXT NOT NULL DEFAULT ('{}'),
    `error` VARCHAR(255) NULL,
    `actor_user_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_task` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `task_key` VARCHAR(255) NOT NULL,
    `kind` VARCHAR(128) NOT NULL,
    `handler` VARCHAR(128) NOT NULL,
    `payload_json` LONGTEXT NOT NULL DEFAULT ('null'),
    `status` VARCHAR(128) NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `run_at` DATETIME(3) NOT NULL,
    `error` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `plugin_task_task_key_key`(`task_key`),
    INDEX `plugin_task_status_run_at_idx`(`status`, `run_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plugin_point_receipt` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(128) NOT NULL,
    `source_key` VARCHAR(255) NOT NULL,
    `user_id` INTEGER NULL,
    `amount` INTEGER NOT NULL,
    `balance_after` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `plugin_point_receipt_plugin_id_source_key_key`(`plugin_id`, `source_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `auth_session` ADD CONSTRAINT `auth_session_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `auth_user_wallet` ADD CONSTRAINT `auth_user_wallet_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `mcp_api_key` ADD CONSTRAINT `mcp_api_key_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `points_transaction` ADD CONSTRAINT `points_transaction_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `membership_grant` ADD CONSTRAINT `membership_grant_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `membership_grant` ADD CONSTRAINT `membership_grant_membership_level_id_fkey` FOREIGN KEY (`membership_level_id`) REFERENCES `membership_level`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `membership_grant` ADD CONSTRAINT `membership_grant_granted_by_user_id_fkey` FOREIGN KEY (`granted_by_user_id`) REFERENCES `auth_user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `membership_grant` ADD CONSTRAINT `membership_grant_revoked_by_user_id_fkey` FOREIGN KEY (`revoked_by_user_id`) REFERENCES `auth_user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `collections_project_menu` ADD CONSTRAINT `collections_project_menu_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `collections_project_menu` ADD CONSTRAINT `collections_project_menu_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `collections_project_menu`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `collections_project_home` ADD CONSTRAINT `collections_project_home_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `collections_project_version` ADD CONSTRAINT `collections_project_version_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `collections_category` ADD CONSTRAINT `collections_category_project_version_id_fkey` FOREIGN KEY (`project_version_id`) REFERENCES `collections_project_version`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `docs_note_info` ADD CONSTRAINT `docs_note_info_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `auth_user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `docs_note_info` ADD CONSTRAINT `docs_note_info_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `collections_category`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `docs_note_content` ADD CONSTRAINT `docs_note_content_note_info_id_fkey` FOREIGN KEY (`note_info_id`) REFERENCES `docs_note_info`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `release_credential` ADD CONSTRAINT `release_credential_project_version_id_fkey` FOREIGN KEY (`project_version_id`) REFERENCES `collections_project_version`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `release_credential` ADD CONSTRAINT `release_credential_note_content_id_fkey` FOREIGN KEY (`note_content_id`) REFERENCES `docs_note_content`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `release_credential` ADD CONSTRAINT `release_credential_issuer_user_id_fkey` FOREIGN KEY (`issuer_user_id`) REFERENCES `auth_user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `release_credential_attempt` ADD CONSTRAINT `release_credential_attempt_credential_id_fkey` FOREIGN KEY (`credential_id`) REFERENCES `release_credential`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `release_credential_attempt` ADD CONSTRAINT `release_credential_attempt_issuer_user_id_fkey` FOREIGN KEY (`issuer_user_id`) REFERENCES `auth_user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `article_membership` ADD CONSTRAINT `article_membership_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `blog_article`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `article_membership` ADD CONSTRAINT `article_membership_membership_level_id_fkey` FOREIGN KEY (`membership_level_id`) REFERENCES `membership_level`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_read_membership` ADD CONSTRAINT `project_read_membership_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_read_membership` ADD CONSTRAINT `project_read_membership_membership_level_id_fkey` FOREIGN KEY (`membership_level_id`) REFERENCES `membership_level`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_download_membership` ADD CONSTRAINT `project_download_membership_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `project_download_membership` ADD CONSTRAINT `project_download_membership_membership_level_id_fkey` FOREIGN KEY (`membership_level_id`) REFERENCES `membership_level`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `files_file_reference` ADD CONSTRAINT `files_file_reference_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `files_file_management`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `files_file_reference` ADD CONSTRAINT `files_file_reference_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `collections_project`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
