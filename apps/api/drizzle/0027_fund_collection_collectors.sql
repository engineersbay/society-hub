ALTER TABLE `payments` ADD `collector_id` char(36);--> statement-breakpoint
ALTER TABLE `payments` ADD `collector_name` varchar(120);--> statement-breakpoint
ALTER TABLE `fund_collections` ADD `accept_gpay` boolean NOT NULL DEFAULT true;--> statement-breakpoint
ALTER TABLE `fund_collections` ADD `accept_cash` boolean NOT NULL DEFAULT false;--> statement-breakpoint
CREATE TABLE `fund_collection_collectors` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`collection_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`is_deleted` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fund_collection_collectors_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
CREATE INDEX `fund_collection_collectors_tenant_collection_idx` ON `fund_collection_collectors` (`tenant_id`,`collection_id`);--> statement-breakpoint
ALTER TABLE `fund_receipts` ADD `donor_kind` enum('flat','external') NOT NULL DEFAULT 'external';--> statement-breakpoint
ALTER TABLE `fund_receipts` ADD `flat_id` char(36);--> statement-breakpoint
ALTER TABLE `fund_receipts` ADD `donor_label` varchar(80);
