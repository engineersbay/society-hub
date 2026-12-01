ALTER TABLE `flats` ADD `maintenance_paise` int;--> statement-breakpoint
ALTER TABLE `flats` ADD `maintenance_paid_through_ym` varchar(7);--> statement-breakpoint
ALTER TABLE `bills` ADD `covers_through_ym` varchar(7);
