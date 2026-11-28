CREATE TABLE `file_blobs` (
  `blob_path` varchar(500) NOT NULL,
  `content_type` varchar(120) NOT NULL,
  `byte_size` int NOT NULL,
  `data` mediumblob NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_by` char(36),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `updated_by` char(36),
  `is_deleted` boolean NOT NULL DEFAULT false,
  CONSTRAINT `file_blobs_blob_path` PRIMARY KEY(`blob_path`)
);
--> statement-breakpoint
CREATE INDEX `file_blobs_deleted_idx` ON `file_blobs` (`is_deleted`);
