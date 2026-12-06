-- CreateTable
CREATE TABLE "auth_session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "persistent" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    "ip" TEXT,
    "user_agent" TEXT,
    CONSTRAINT "auth_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "auth_user_wallet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auth_user_wallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "auth_user" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "password_configured" BOOLEAN NOT NULL DEFAULT true,
    "username_change_month" TEXT,
    "username_change_count" INTEGER NOT NULL DEFAULT 0,
    "credentials_revision" INTEGER NOT NULL DEFAULT 0,
    "email" TEXT,
    "display_name" TEXT,
    "avatar" TEXT,
    "bio" TEXT,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "status" INTEGER NOT NULL DEFAULT 1,
    "points_balance" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "mcp_api_key" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "public_id" TEXT NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "expires_at" DATETIME,
    "last_used_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mcp_api_key_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "points_transaction" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "reference_id" TEXT,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "points_transaction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "blog_article" (
    "public_id" TEXT NOT NULL,
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "cover" TEXT,
    "content" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 0,
    "published_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "membership_level" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "price_points" INTEGER NOT NULL,
    "validity_days" INTEGER,
    "status" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "membership_grant" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "points_cost" INTEGER,
    "granted_by_user_id" INTEGER,
    "granted_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME,
    "revoked_at" DATETIME,
    "revoked_by_user_id" INTEGER,
    CONSTRAINT "membership_grant_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_user" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "membership_grant_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "membership_grant_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "auth_user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "membership_grant_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "auth_user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "collections_project" (
    "public_id" TEXT NOT NULL,
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_name" TEXT NOT NULL,
    "avatar" TEXT,
    "weight" INTEGER NOT NULL,
    "status" INTEGER NOT NULL,
    "read_access_mode" TEXT NOT NULL DEFAULT 'PUBLIC',
    "download_access_mode" TEXT NOT NULL DEFAULT 'FOLLOW_READ',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "collections_project_menu" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_id" INTEGER NOT NULL,
    "parent_id" INTEGER,
    "label" TEXT NOT NULL,
    "icon" TEXT,
    "url" TEXT,
    "is_external" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "status" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "collections_project_menu_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "collections_project_menu_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "collections_project_menu" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "collections_project_home" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_id" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "collections_project_home_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "collections_project_version" (
    "public_id" TEXT NOT NULL,
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_id" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "description" TEXT,
    "weight" INTEGER NOT NULL,
    "status" INTEGER NOT NULL,
    "document_revision" INTEGER NOT NULL DEFAULT 0,
    "documentation_state_json" TEXT,
    "release_id" TEXT,
    "release_hash" TEXT,
    "release_manifest_json" TEXT,
    "manifest_version" INTEGER,
    "published_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "collections_project_version_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "collections_category" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_version_id" INTEGER NOT NULL,
    "category_name" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "status" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "collections_category_project_version_id_fkey" FOREIGN KEY ("project_version_id") REFERENCES "collections_project_version" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "docs_note_info" (
    "public_id" TEXT NOT NULL,
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "category_id" INTEGER NOT NULL,
    "author_id" INTEGER,
    "note_title" TEXT NOT NULL,
    "tags_json" TEXT,
    "weight" INTEGER NOT NULL,
    "status" INTEGER NOT NULL,
    "content_revision" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "docs_note_info_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "auth_user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "docs_note_info_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "collections_category" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "docs_note_content" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "note_info_id" INTEGER NOT NULL,
    "evidence_id" TEXT,
    "content" TEXT NOT NULL,
    "version_note" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "status" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" DATETIME,
    CONSTRAINT "docs_note_content_note_info_id_fkey" FOREIGN KEY ("note_info_id") REFERENCES "docs_note_info" ("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "files_file_management" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "original_name" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "file_size" BIGINT NOT NULL,
    "business_type" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "create_time" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "system_config" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "config_key" TEXT NOT NULL,
    "config_value" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "system_homepage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "content" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "system_installation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "schema_revision" INTEGER NOT NULL,
    "installation_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "installed_at" DATETIME
);

-- CreateTable
CREATE TABLE "release_credential" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_version_id" INTEGER NOT NULL,
    "note_content_id" INTEGER,
    "issuer_user_id" INTEGER,
    "subject_type" TEXT NOT NULL DEFAULT 'PROJECT_VERSION',
    "subject_id" TEXT NOT NULL,
    "subject_hash" TEXT NOT NULL,
    "subject_manifest_version" INTEGER NOT NULL,
    "network" TEXT NOT NULL,
    "signer_address" TEXT NOT NULL,
    "memo" TEXT NOT NULL,
    "transaction_signature" TEXT,
    "status" INTEGER NOT NULL DEFAULT 0,
    "slot" BIGINT,
    "block_time" DATETIME,
    "fee_lamports" BIGINT,
    "finalized_at" DATETIME,
    "last_verified_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "release_credential_project_version_id_fkey" FOREIGN KEY ("project_version_id") REFERENCES "collections_project_version" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "release_credential_note_content_id_fkey" FOREIGN KEY ("note_content_id") REFERENCES "docs_note_content" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
    CONSTRAINT "release_credential_issuer_user_id_fkey" FOREIGN KEY ("issuer_user_id") REFERENCES "auth_user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "release_credential_attempt" (
    "attribution_json" TEXT NOT NULL DEFAULT '{}',
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "credential_id" INTEGER NOT NULL,
    "issuer_user_id" INTEGER,
    "signer_address" TEXT NOT NULL,
    "memo" TEXT NOT NULL,
    "message_hash" TEXT NOT NULL,
    "recent_blockhash" TEXT NOT NULL,
    "last_valid_block_height" BIGINT NOT NULL,
    "transaction_signature" TEXT,
    "status" INTEGER NOT NULL DEFAULT 0,
    "failure_code" TEXT,
    "failure_message" TEXT,
    "expires_at" DATETIME NOT NULL,
    "submitted_at" DATETIME,
    "finalized_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "release_credential_attempt_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "release_credential" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "release_credential_attempt_issuer_user_id_fkey" FOREIGN KEY ("issuer_user_id") REFERENCES "auth_user" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "article_membership" (
    "article_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    PRIMARY KEY ("article_id", "membership_level_id"),
    CONSTRAINT "article_membership_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "blog_article" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "article_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "project_read_membership" (
    "project_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    PRIMARY KEY ("project_id", "membership_level_id"),
    CONSTRAINT "project_read_membership_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "project_read_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "project_download_membership" (
    "project_id" INTEGER NOT NULL,
    "membership_level_id" INTEGER NOT NULL,

    PRIMARY KEY ("project_id", "membership_level_id"),
    CONSTRAINT "project_download_membership_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "project_download_membership_membership_level_id_fkey" FOREIGN KEY ("membership_level_id") REFERENCES "membership_level" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "files_file_reference" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "file_id" INTEGER NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" INTEGER NOT NULL,
    "project_id" INTEGER,
    "usage" TEXT NOT NULL,
    CONSTRAINT "files_file_reference_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files_file_management" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "files_file_reference_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "collections_project" ("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "auth_user_deletion_record" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "public_id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "user_snapshot_json" TEXT NOT NULL,
    "actor_snapshot_json" TEXT NOT NULL,
    "summary_json" TEXT NOT NULL,
    "user_created_at" DATETIME NOT NULL,
    "deleted_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_installation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "manifest_json" TEXT NOT NULL,
    "config_ciphertext" TEXT NOT NULL DEFAULT '',
    "access_bindings_json" TEXT NOT NULL DEFAULT '{}',
    "installed" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT,
    "error" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_package" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "manifest_json" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_owned_table" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "descriptor_json" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "plugin_migration" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_operation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "phase" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL DEFAULT '{}',
    "error" TEXT,
    "actor_user_id" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_task" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "task_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "handler" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL DEFAULT 'null',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_at" DATETIME NOT NULL,
    "error" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "plugin_point_receipt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "plugin_id" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "user_id" INTEGER,
    "amount" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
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
