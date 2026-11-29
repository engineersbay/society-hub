CREATE TABLE `profile_change_requests` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`resident_id` char(36),
	`flat_id` char(36),
	`kind` enum('profile','household_add','household_update','household_remove') NOT NULL,
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`proposed_json` text NOT NULL,
	`review_note` varchar(500),
	`reviewed_by` char(36),
	`reviewed_at` datetime(3),
	`pending_key` char(1),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `profile_change_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `profile_change_requests_tenant_status_idx` ON `profile_change_requests` (`tenant_id`,`status`);
--> statement-breakpoint
CREATE INDEX `profile_change_requests_tenant_user_idx` ON `profile_change_requests` (`tenant_id`,`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_change_requests_pending_profile_uidx` ON `profile_change_requests` (`tenant_id`,`user_id`,`kind`,`pending_key`);
