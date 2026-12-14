import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  customType,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType() {
    return "bytea";
  },
  toDriver(value: Buffer): Buffer {
    return value;
  },
  fromDriver(value: Buffer | Uint8Array): Buffer {
    return Buffer.isBuffer(value) ? value : Buffer.from(value);
  },
});

export const ITEM_KINDS = [
  "focus_items",
  "captures",
  "learning_paths",
  "learning_steps",
  "learning_logs",
  "notes",
  "papers",
  "research_questions",
  "experiments",
  "datasets",
  "dataset_versions",
  "models",
  "model_versions",
  "projects",
  "architecture_records",
  "development_logs",
  "milestones",
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

export const ATTACHMENT_PARENT_KINDS = [
  "notes",
  "papers",
  "experiments",
  "dataset_versions",
  "model_versions",
  "projects",
  "architecture_records",
  "development_logs",
] as const;

export type AttachmentParentKind = (typeof ATTACHMENT_PARENT_KINDS)[number];

export const FILE_STATES = ["staged", "ready", "pending_delete"] as const;
export type FileState = (typeof FILE_STATES)[number];

export const owners = pgTable(
  "owners",
  {
    id: smallint("id").primaryKey(),
    passwordHash: text("password_hash").notNull(),
    timeZone: text("time_zone").notNull().default("Asia/Shanghai"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("owners_single_row", sql`${table.id} = 1`)],
);

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: bytea("token_hash").primaryKey(),
    ownerId: smallint("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("sessions_expires_at_idx").on(table.expiresAt),
    index("sessions_owner_id_idx").on(table.ownerId),
  ],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey(),
    kind: text("kind").$type<ItemKind>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("items_kind_idx").on(table.kind)],
);

export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey(),
    storageKey: text("storage_key").notNull().unique(),
    originalName: text("original_name").notNull(),
    mediaType: text("media_type").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    state: text("state").$type<FileState>().notNull(),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("files_item_id_idx").on(table.itemId), index("files_state_idx").on(table.state)],
);
