ALTER TABLE `societies` ADD `accept_offline_upi` boolean NOT NULL DEFAULT true;--> statement-breakpoint
ALTER TABLE `societies` ADD `accept_bank_transfer` boolean NOT NULL DEFAULT true;--> statement-breakpoint
ALTER TABLE `societies` ADD `accept_office_payment` boolean NOT NULL DEFAULT true;--> statement-breakpoint
ALTER TABLE `societies` ADD `accept_online` boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE `bills` ADD `collection_id` char(36);--> statement-breakpoint
ALTER TABLE `payments` ADD `import_key` varchar(200);--> statement-breakpoint
CREATE INDEX `bills_tenant_collection_idx` ON `bills` (`tenant_id`,`collection_id`);--> statement-breakpoint
CREATE INDEX `payments_tenant_import_key_idx` ON `payments` (`tenant_id`,`import_key`);--> statement-breakpoint
CREATE TABLE `fund_collections` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`fy_start_year` int NOT NULL,
	`title` varchar(200) NOT NULL,
	`notes` text,
	`per_flat_paise` int,
	`target_paise` int,
	`status` enum('open','closed') NOT NULL DEFAULT 'open',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fund_collections_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
CREATE INDEX `fund_collections_tenant_fy_idx` ON `fund_collections` (`tenant_id`,`fy_start_year`);--> statement-breakpoint
CREATE TABLE `fund_receipts` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`collection_id` char(36) NOT NULL,
	`amount_paise` int NOT NULL,
	`donor_name` varchar(200),
	`note` varchar(500),
	`received_on` date NOT NULL,
	`import_key` varchar(200),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fund_receipts_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
CREATE INDEX `fund_receipts_tenant_collection_idx` ON `fund_receipts` (`tenant_id`,`collection_id`);--> statement-breakpoint
CREATE INDEX `fund_receipts_tenant_import_key_idx` ON `fund_receipts` (`tenant_id`,`import_key`);--> statement-breakpoint
CREATE TABLE `fund_reductions` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`fy_start_year` int NOT NULL,
	`collection_id` char(36),
	`kind` enum('security','team_payment','amc','mandir_puja','pujari_salary','other') NOT NULL,
	`title` varchar(200) NOT NULL,
	`amount_paise` int NOT NULL,
	`spent_on` date NOT NULL,
	`note` varchar(500),
	`payee_user_id` char(36),
	`payee_name` varchar(200),
	`import_key` varchar(200),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fund_reductions_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
CREATE INDEX `fund_reductions_tenant_fy_idx` ON `fund_reductions` (`tenant_id`,`fy_start_year`);--> statement-breakpoint
CREATE INDEX `fund_reductions_tenant_payee_idx` ON `fund_reductions` (`tenant_id`,`payee_user_id`);--> statement-breakpoint
CREATE INDEX `fund_reductions_tenant_import_key_idx` ON `fund_reductions` (`tenant_id`,`import_key`);--> statement-breakpoint
CREATE TABLE `fund_years` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`fy_start_year` int NOT NULL,
	`opening_balance_paise` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fund_years_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
CREATE UNIQUE INDEX `fund_years_tenant_fy_uidx` ON `fund_years` (`tenant_id`,`fy_start_year`);
