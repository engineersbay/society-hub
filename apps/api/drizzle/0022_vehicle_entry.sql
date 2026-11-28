-- Gate security role and plate lookup index.
ALTER TABLE `user_roles` MODIFY COLUMN `role` ENUM(
  'superadmin',
  'chairperson',
  'admin',
  'secretary',
  'treasurer',
  'cashier',
  'committee',
  'security',
  'resident',
  'tenant'
) NOT NULL;
--> statement-breakpoint
ALTER TABLE `invitations` MODIFY COLUMN `role` ENUM(
  'superadmin',
  'chairperson',
  'admin',
  'secretary',
  'treasurer',
  'cashier',
  'committee',
  'security',
  'resident',
  'tenant'
) NOT NULL;
--> statement-breakpoint
CREATE INDEX `resident_vehicles_tenant_plate_idx`
  ON `resident_vehicles` (`tenant_id`, `registration_number`);
