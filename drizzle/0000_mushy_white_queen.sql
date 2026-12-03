CREATE TABLE `accounts` (
	`userId` text NOT NULL,
	`type` text NOT NULL,
	`provider` text NOT NULL,
	`providerAccountId` text NOT NULL,
	`refresh_token` text,
	`access_token` text,
	`expires_at` integer,
	`token_type` text,
	`scope` text,
	`id_token` text,
	`session_state` text,
	PRIMARY KEY(`provider`, `providerAccountId`),
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `daily_bars` (
	`instrument_id` integer NOT NULL,
	`date` text NOT NULL,
	`open` real NOT NULL,
	`high` real NOT NULL,
	`low` real NOT NULL,
	`close` real NOT NULL,
	`volume` real NOT NULL,
	PRIMARY KEY(`instrument_id`, `date`),
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `dividends` (
	`instrument_id` integer NOT NULL,
	`ex_date` text NOT NULL,
	`amount` real NOT NULL,
	PRIMARY KEY(`instrument_id`, `ex_date`),
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `equity_history` (
	`scenario_id` text NOT NULL,
	`day` integer NOT NULL,
	`equity` real NOT NULL,
	`benchmark_equity` real,
	PRIMARY KEY(`scenario_id`, `day`),
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `fundamentals` (
	`instrument_id` integer NOT NULL,
	`report_date` text NOT NULL,
	`eps_ttm` real,
	`bps` real,
	PRIMARY KEY(`instrument_id`, `report_date`),
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`dataset` text DEFAULT 'real' NOT NULL,
	`currency` text NOT NULL,
	`date` text NOT NULL,
	`jpy_per_unit` real NOT NULL,
	PRIMARY KEY(`dataset`, `currency`, `date`)
);
--> statement-breakpoint
CREATE TABLE `index_memberships` (
	`instrument_id` integer NOT NULL,
	`index_code` text NOT NULL,
	`from_date` text,
	`to_date` text,
	PRIMARY KEY(`instrument_id`, `index_code`),
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `instruments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dataset` text DEFAULT 'real' NOT NULL,
	`symbol` text NOT NULL,
	`provider_symbol` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`market` text NOT NULL,
	`currency` text NOT NULL,
	`sector` text,
	`first_date` text,
	`last_date` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `instruments_provider_symbol_unique` ON `instruments` (`provider_symbol`);--> statement-breakpoint
CREATE TABLE `invite_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`used_by` text,
	`used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`scenario_id` text NOT NULL,
	`day` integer NOT NULL,
	`kind` text NOT NULL,
	`order_id` text,
	`instrument_id` integer,
	`account` text,
	`action` text,
	`side` text,
	`qty` real,
	`price` real,
	`gross` real,
	`fees` real,
	`tax` real,
	`realized_pnl` real,
	`note` text,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ledger_scenario_idx` ON `ledger` (`scenario_id`,`day`);--> statement-breakpoint
CREATE TABLE `leveraged_positions` (
	`scenario_id` text NOT NULL,
	`account` text NOT NULL,
	`instrument_id` integer NOT NULL,
	`side` text NOT NULL,
	`qty` real NOT NULL,
	`entry_price` real NOT NULL,
	`mark` real NOT NULL,
	`accrued` real NOT NULL,
	PRIMARY KEY(`scenario_id`, `account`, `instrument_id`),
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`scenario_id` text NOT NULL,
	`instrument_id` integer NOT NULL,
	`side` text NOT NULL,
	`account` text DEFAULT 'cash' NOT NULL,
	`action` text,
	`type` text NOT NULL,
	`limit_price` real,
	`amount` real,
	`fraction` real,
	`placed_day` integer NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`closed_day` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `orders_scenario_idx` ON `orders` (`scenario_id`,`status`);--> statement-breakpoint
CREATE TABLE `positions` (
	`scenario_id` text NOT NULL,
	`instrument_id` integer NOT NULL,
	`qty` real NOT NULL,
	`cost_basis` real NOT NULL,
	PRIMARY KEY(`scenario_id`, `instrument_id`),
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `scenario_instruments` (
	`scenario_id` text NOT NULL,
	`instrument_id` integer NOT NULL,
	`base_price_jpy` real NOT NULL,
	`base_fx` real,
	PRIMARY KEY(`scenario_id`, `instrument_id`),
	FOREIGN KEY (`scenario_id`) REFERENCES `scenarios`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`mode` text NOT NULL,
	`dataset` text DEFAULT 'real' NOT NULL,
	`show_real` integer DEFAULT false NOT NULL,
	`start_date` text NOT NULL,
	`current_day` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`cash` real NOT NULL,
	`tax_realized` real DEFAULT 0 NOT NULL,
	`tax_paid` real DEFAULT 0 NOT NULL,
	`futures_tax_realized` real DEFAULT 0 NOT NULL,
	`futures_tax_paid` real DEFAULT 0 NOT NULL,
	`margin_call` integer DEFAULT false NOT NULL,
	`force_close` integer DEFAULT false NOT NULL,
	`final_value` real,
	`benchmark_value` real,
	`score` real,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scenarios_user_idx` ON `scenarios` (`user_id`);--> statement-breakpoint
CREATE INDEX `scenarios_ranking_idx` ON `scenarios` (`dataset`,`mode`,`status`,`finished_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `scenarios_one_active_ranked` ON `scenarios` (`user_id`,`dataset`) WHERE mode = 'ranked' and status = 'active';--> statement-breakpoint
CREATE TABLE `sessions` (
	`sessionToken` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `splits` (
	`instrument_id` integer NOT NULL,
	`date` text NOT NULL,
	`numerator` real NOT NULL,
	`denominator` real NOT NULL,
	PRIMARY KEY(`instrument_id`, `date`),
	FOREIGN KEY (`instrument_id`) REFERENCES `instruments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`email` text,
	`emailVerified` integer,
	`image` text,
	`nickname` text,
	`is_insider` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `verificationTokens` (
	`identifier` text NOT NULL,
	`token` text NOT NULL,
	`expires` integer NOT NULL,
	PRIMARY KEY(`identifier`, `token`)
);
