-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "auth_session" (
    "id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "persistent" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "ip" VARCHAR(255),
    "user_agent" TEXT,

    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_user_wallet" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "address" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_user_wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_user" (
    "id" SERIAL NOT NULL,
    "username" VARCHAR(255) NOT NULL,
    "password" VARCHAR(255) NOT NULL,
    "password_configured" BOOLEAN NOT NULL DEFAULT true,
    "username_change_month" VARCHAR(7),
    "username_change_count" INTEGER NOT NULL DEFAULT 0,
    "credentials_revision" INTEGER NOT NULL DEFAULT 0,
    "email" VARCHAR(255),
    "display_name" VARCHAR(80),
    "avatar" VARCHAR(500),
    "bio" TEXT,
    "role" VARCHAR(20) NOT NULL DEFAULT 'USER',
    "status" SMALLINT NOT NULL DEFAULT 1,
    "points_balance" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_api_key" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "public_id" VARCHAR(32) NOT NULL,
    "secret_hash" VARCHAR(255) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "expires_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_api_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "points_transaction" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "reference_id" VARCHAR(128),
    "description" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "points_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_article" (
    "public_id" VARCHAR(36) NOT NULL,
    "id" SERIAL NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" VARCHAR(500),
    "cover" VARCHAR(500),
    "content" TEXT NOT NULL,
    "status" SMALLINT NOT NULL DEFAULT 0,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "blog_article_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_level" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "rank" SMALLINT NOT NULL,
    "price_points" INTEGER NOT NULL,
    "validity_days" INTEGER,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_grant" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,
    "source" VARCHAR(32) NOT NULL,
    "points_cost" INTEGER,
    "granted_by_user_id" INTEGER,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_user_id" INTEGER,

    CONSTRAINT "membership_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections_project" (
    "public_id" VARCHAR(36) NOT NULL,
    "id" SERIAL NOT NULL,
    "project_name" VARCHAR(128) NOT NULL,
    "avatar" VARCHAR(500),
    "weight" INTEGER NOT NULL,
    "status" SMALLINT NOT NULL,
    "read_access_mode" VARCHAR(32) NOT NULL DEFAULT 'PUBLIC',
    "download_access_mode" VARCHAR(32) NOT NULL DEFAULT 'FOLLOW_READ',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections_project_menu" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "parent_id" INTEGER,
    "label" VARCHAR(64) NOT NULL,
    "icon" VARCHAR(64),
    "url" VARCHAR(2048),
    "is_external" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_project_menu_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections_project_home" (
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_project_home_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections_project_version" (
    "public_id" VARCHAR(36) NOT NULL,
    "id" SERIAL NOT NULL,
    "project_id" INTEGER NOT NULL,
    "version" VARCHAR(64) NOT NULL,
    "description" TEXT,
    "weight" INTEGER NOT NULL,
    "status" SMALLINT NOT NULL,
    "document_revision" INTEGER NOT NULL DEFAULT 0,
    "documentation_state_json" TEXT,
    "release_id" VARCHAR(36),
    "release_hash" CHAR(64),
    "release_manifest_json" TEXT,
    "manifest_version" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_project_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections_category" (
    "id" SERIAL NOT NULL,
    "project_version_id" INTEGER NOT NULL,
    "category_name" VARCHAR(64) NOT NULL,
    "weight" INTEGER NOT NULL,
    "status" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docs_note_info" (
    "public_id" VARCHAR(36) NOT NULL,
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" SERIAL NOT NULL,
    "category_id" INTEGER NOT NULL,
    "author_id" INTEGER,
    "note_title" VARCHAR(255) NOT NULL,
    "tags_json" TEXT,
    "weight" INTEGER NOT NULL,
    "status" SMALLINT NOT NULL,
    "content_revision" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "docs_note_info_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "docs_note_content" (
    "id" SERIAL NOT NULL,
    "note_info_id" INTEGER NOT NULL,
    "evidence_id" UUID,
    "content" TEXT NOT NULL,
    "version_note" VARCHAR(255),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "status" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "docs_note_content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "files_file_management" (
    "id" SERIAL NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "file_path" VARCHAR(500) NOT NULL,
    "file_size" BIGINT NOT NULL,
    "business_type" VARCHAR(50) NOT NULL,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "create_time" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "files_file_management_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_config" (
    "id" SERIAL NOT NULL,
    "config_key" VARCHAR(100) NOT NULL,
    "config_value" VARCHAR(500) NOT NULL,
    "description" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_homepage" (
    "id" SERIAL NOT NULL,
    "content" TEXT NOT NULL,
    "status" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "system_homepage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_installation" (
    "id" INTEGER NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "schema_revision" INTEGER NOT NULL,
    "installation_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "installed_at" TIMESTAMPTZ(3),

    CONSTRAINT "system_installation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_credential" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" SERIAL NOT NULL,
    "project_version_id" INTEGER NOT NULL,
    "note_content_id" INTEGER,
    "issuer_user_id" INTEGER,
    "subject_type" VARCHAR(32) NOT NULL DEFAULT 'PROJECT_VERSION',
    "subject_id" UUID NOT NULL,
    "subject_hash" CHAR(64) NOT NULL,
    "subject_manifest_version" INTEGER NOT NULL,
    "network" VARCHAR(20) NOT NULL,
    "signer_address" VARCHAR(64) NOT NULL,
    "memo" TEXT NOT NULL,
    "transaction_signature" VARCHAR(128),
    "status" SMALLINT NOT NULL DEFAULT 0,
    "slot" BIGINT,
    "block_time" TIMESTAMPTZ(3),
    "fee_lamports" BIGINT,
    "finalized_at" TIMESTAMPTZ(3),
    "last_verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_credential_attempt" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" SERIAL NOT NULL,
    "credential_id" INTEGER NOT NULL,
    "issuer_user_id" INTEGER,
    "signer_address" VARCHAR(64) NOT NULL,
    "memo" TEXT NOT NULL,
    "message_hash" CHAR(64) NOT NULL,
    "recent_blockhash" VARCHAR(100) NOT NULL,
    "last_valid_block_height" BIGINT NOT NULL,
    "transaction_signature" VARCHAR(128),
    "status" SMALLINT NOT NULL DEFAULT 0,
    "failure_code" VARCHAR(64),
    "failure_message" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "finalized_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_credential_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "article_membership" (
    "article_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    CONSTRAINT "article_membership_pkey" PRIMARY KEY ("article_id","membership_level_id")
);

-- CreateTable
CREATE TABLE "project_read_membership" (
    "project_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    CONSTRAINT "project_read_membership_pkey" PRIMARY KEY ("project_id","membership_level_id")
);

-- CreateTable
CREATE TABLE "project_download_membership" (
    "project_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    CONSTRAINT "project_download_membership_pkey" PRIMARY KEY ("project_id","membership_level_id")
);

-- CreateTable
CREATE TABLE "files_file_reference" (
    "id" SERIAL NOT NULL,
    "file_id" INTEGER NOT NULL,
    "source_type" VARCHAR(32) NOT NULL,
    "source_id" INTEGER NOT NULL,
    "project_id" INTEGER,
    "usage" VARCHAR(32) NOT NULL,

    CONSTRAINT "files_file_reference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_user_deletion_record" (
    "id" SERIAL NOT NULL,
    "public_id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "user_snapshot_json" TEXT NOT NULL,
    "actor_snapshot_json" TEXT NOT NULL,
    "summary_json" TEXT NOT NULL,
    "user_created_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_user_deletion_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_installation" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "version" VARCHAR(128) NOT NULL,
    "digest" VARCHAR(128) NOT NULL,
    "manifest_json" TEXT NOT NULL,
    "config_ciphertext" TEXT NOT NULL DEFAULT '',
    "access_bindings_json" TEXT NOT NULL DEFAULT '{}',
    "installed" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "source" VARCHAR(255),
    "error" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_installation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_package" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "version" VARCHAR(128) NOT NULL,
    "digest" VARCHAR(128) NOT NULL,
    "manifest_json" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_owned_table" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "descriptor_json" TEXT NOT NULL,

    CONSTRAINT "plugin_owned_table_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_migration" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "digest" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_migration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_operation" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "action" VARCHAR(128) NOT NULL,
    "status" VARCHAR(128) NOT NULL DEFAULT 'RUNNING',
    "phase" VARCHAR(128) NOT NULL,
    "payload_json" TEXT NOT NULL DEFAULT '{}',
    "error" VARCHAR(255),
    "actor_user_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_operation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_task" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "task_key" VARCHAR(255) NOT NULL,
    "kind" VARCHAR(128) NOT NULL,
    "handler" VARCHAR(128) NOT NULL,
    "payload_json" TEXT NOT NULL DEFAULT 'null',
    "status" VARCHAR(128) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_at" TIMESTAMPTZ(3) NOT NULL,
    "error" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_point_receipt" (
    "id" SERIAL NOT NULL,
    "plugin_id" VARCHAR(128) NOT NULL,
    "source_key" VARCHAR(255) NOT NULL,
    "user_id" INTEGER,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_point_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_session_token_hash" ON "auth_session"("token_hash");

-- CreateIndex
CREATE INDEX "idx_auth_session_expires_at" ON "auth_session"("expires_at");

-- CreateIndex
CREATE INDEX "idx_auth_session_user_id" ON "auth_session"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_user_wallet_address_binding" ON "auth_user_wallet"("address");

-- CreateIndex
CREATE INDEX "idx_auth_user_wallet_user_created" ON "auth_user_wallet"("user_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_user_username" ON "auth_user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_user_email" ON "auth_user"("email");

-- CreateIndex
CREATE INDEX "idx_auth_user_role_status" ON "auth_user"("role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uq_mcp_api_key_public_id" ON "mcp_api_key"("public_id");

-- CreateIndex
CREATE INDEX "idx_mcp_api_key_user_status" ON "mcp_api_key"("user_id", "status");

-- CreateIndex
CREATE INDEX "idx_mcp_api_key_status_expires" ON "mcp_api_key"("status", "expires_at");

-- CreateIndex
CREATE INDEX "idx_points_transaction_user_created" ON "points_transaction"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_points_transaction_reference" ON "points_transaction"("type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_blog_article_public_id" ON "blog_article"("public_id");

-- CreateIndex
CREATE INDEX "idx_blog_article_public" ON "blog_article"("status", "is_deleted", "published_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_membership_level_rank" ON "membership_level"("rank");

-- CreateIndex
CREATE INDEX "idx_membership_level_status_rank" ON "membership_level"("status", "rank");

-- CreateIndex
CREATE INDEX "idx_membership_grant_user_active" ON "membership_grant"("user_id", "revoked_at", "expires_at");

-- CreateIndex
CREATE INDEX "idx_membership_grant_level" ON "membership_grant"("membership_level_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_collections_project_public_id" ON "collections_project"("public_id");

-- CreateIndex
CREATE INDEX "idx_collections_project_menu_project_id" ON "collections_project_menu"("project_id");

-- CreateIndex
CREATE INDEX "idx_collections_project_menu_parent_id" ON "collections_project_menu"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_collections_project_home_project_id" ON "collections_project_home"("project_id");

-- CreateIndex
CREATE INDEX "idx_collections_project_home_project_id" ON "collections_project_home"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_collections_project_version_public_id" ON "collections_project_version"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_collections_project_version_release_id" ON "collections_project_version"("release_id");

-- CreateIndex
CREATE INDEX "idx_collections_project_version_project_id" ON "collections_project_version"("project_id");

-- CreateIndex
CREATE INDEX "idx_collections_category_project_version_id" ON "collections_category"("project_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_docs_note_info_public_id" ON "docs_note_info"("public_id");

-- CreateIndex
CREATE INDEX "idx_docs_note_info_category_id" ON "docs_note_info"("category_id");

-- CreateIndex
CREATE INDEX "idx_docs_note_info_author_id" ON "docs_note_info"("author_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_docs_note_content_evidence_id" ON "docs_note_content"("evidence_id");

-- CreateIndex
CREATE INDEX "idx_docs_note_content_note_info_id" ON "docs_note_content"("note_info_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_system_config_key" ON "system_config"("config_key");

-- CreateIndex
CREATE UNIQUE INDEX "uq_system_installation_id" ON "system_installation"("installation_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_release_credential_transaction_signature" ON "release_credential"("transaction_signature");

-- CreateIndex
CREATE INDEX "idx_release_credential_note_content" ON "release_credential"("note_content_id");

-- CreateIndex
CREATE INDEX "idx_release_credential_network_status" ON "release_credential"("network", "status");

-- CreateIndex
CREATE INDEX "idx_release_credential_signer" ON "release_credential"("signer_address");

-- CreateIndex
CREATE UNIQUE INDEX "uq_release_credential_subject_network" ON "release_credential"("subject_type", "subject_id", "network");

-- CreateIndex
CREATE INDEX "idx_release_credential_attempt_status" ON "release_credential_attempt"("credential_id", "status");

-- CreateIndex
CREATE INDEX "idx_release_credential_attempt_signature" ON "release_credential_attempt"("transaction_signature");

-- CreateIndex
CREATE INDEX "idx_article_membership_level" ON "article_membership"("membership_level_id");

-- CreateIndex
CREATE INDEX "idx_project_read_membership_level" ON "project_read_membership"("membership_level_id");

-- CreateIndex
CREATE INDEX "idx_project_download_membership_level" ON "project_download_membership"("membership_level_id");

-- CreateIndex
CREATE INDEX "idx_file_reference_source" ON "files_file_reference"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "idx_file_reference_project" ON "files_file_reference"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_file_reference_source_usage" ON "files_file_reference"("file_id", "source_type", "source_id", "usage");

-- CreateIndex
CREATE UNIQUE INDEX "uq_auth_user_deletion_public_id" ON "auth_user_deletion_record"("public_id");

-- CreateIndex
CREATE INDEX "idx_auth_user_deletion_deleted_at" ON "auth_user_deletion_record"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_installation_plugin_id_key" ON "plugin_installation"("plugin_id");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_package_digest_key" ON "plugin_package"("digest");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_owned_table_name_key" ON "plugin_owned_table"("name");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_migration_plugin_id_key_key" ON "plugin_migration"("plugin_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_task_task_key_key" ON "plugin_task"("task_key");

-- CreateIndex
CREATE INDEX "plugin_task_status_run_at_idx" ON "plugin_task"("status", "run_at");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_point_receipt_plugin_id_source_key_key" ON "plugin_point_receipt"("plugin_id", "source_key");

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "auth_user_wallet" ADD CONSTRAINT "auth_user_wallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mcp_api_key" ADD CONSTRAINT "mcp_api_key_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "points_transaction" ADD CONSTRAINT "points_transaction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_grant" ADD CONSTRAINT "membership_grant_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_grant" ADD CONSTRAINT "membership_grant_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_grant" ADD CONSTRAINT "membership_grant_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "auth_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_grant" ADD CONSTRAINT "membership_grant_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "auth_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections_project_menu" ADD CONSTRAINT "collections_project_menu_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections_project_menu" ADD CONSTRAINT "collections_project_menu_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "collections_project_menu"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections_project_home" ADD CONSTRAINT "collections_project_home_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections_project_version" ADD CONSTRAINT "collections_project_version_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "collections_category" ADD CONSTRAINT "collections_category_project_version_id_fkey" FOREIGN KEY ("project_version_id") REFERENCES "collections_project_version"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "docs_note_info" ADD CONSTRAINT "docs_note_info_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "auth_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "docs_note_info" ADD CONSTRAINT "docs_note_info_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "collections_category"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "docs_note_content" ADD CONSTRAINT "docs_note_content_note_info_id_fkey" FOREIGN KEY ("note_info_id") REFERENCES "docs_note_info"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "release_credential" ADD CONSTRAINT "release_credential_project_version_id_fkey" FOREIGN KEY ("project_version_id") REFERENCES "collections_project_version"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "release_credential" ADD CONSTRAINT "release_credential_note_content_id_fkey" FOREIGN KEY ("note_content_id") REFERENCES "docs_note_content"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "release_credential" ADD CONSTRAINT "release_credential_issuer_user_id_fkey" FOREIGN KEY ("issuer_user_id") REFERENCES "auth_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "release_credential_attempt" ADD CONSTRAINT "release_credential_attempt_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "release_credential"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "release_credential_attempt" ADD CONSTRAINT "release_credential_attempt_issuer_user_id_fkey" FOREIGN KEY ("issuer_user_id") REFERENCES "auth_user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "article_membership" ADD CONSTRAINT "article_membership_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "blog_article"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "article_membership" ADD CONSTRAINT "article_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_read_membership" ADD CONSTRAINT "project_read_membership_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_read_membership" ADD CONSTRAINT "project_read_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_download_membership" ADD CONSTRAINT "project_download_membership_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_download_membership" ADD CONSTRAINT "project_download_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "files_file_reference" ADD CONSTRAINT "files_file_reference_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files_file_management"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "files_file_reference" ADD CONSTRAINT "files_file_reference_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
