import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  customType,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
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

export const TIMELINE_ACTIONS = [
  "created",
  "completed",
  "reopened",
  "archived",
  "restored",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type TimelineAction = (typeof TIMELINE_ACTIONS)[number];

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

export const focusItems = pgTable(
  "focus_items",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    localDate: date("local_date", { mode: "string" }).notNull(),
    slot: smallint("slot").notNull(),
    title: text("title").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("focus_items_local_date_slot_unique").on(table.localDate, table.slot),
    index("focus_items_local_date_idx").on(table.localDate, table.slot),
    check("focus_items_slot_range", sql`${table.slot} BETWEEN 1 AND 3`),
  ],
);

export const captures = pgTable(
  "captures",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("captures_archived_created_idx").on(table.archivedAt, table.createdAt)],
);

export const itemLinks = pgTable(
  "item_links",
  {
    sourceId: uuid("source_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.sourceId, table.targetId] }),
    index("item_links_target_idx").on(table.targetId, table.sourceId),
    check("item_links_no_self", sql`${table.sourceId} <> ${table.targetId}`),
  ],
);

export const timelineEvents = pgTable(
  "timeline_events",
  {
    id: uuid("id").primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    action: text("action").$type<TimelineAction>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("timeline_events_order_idx").on(table.occurredAt, table.id),
    index("timeline_events_item_idx").on(table.itemId),
  ],
);

export const toolFavorites = pgTable("tool_favorites", {
  toolKey: text("tool_key").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const learningPaths = pgTable(
  "learning_paths",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    goal: text("goal"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("learning_paths_updated_idx").on(table.updatedAt, table.itemId)],
);

export const learningSteps = pgTable(
  "learning_steps",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    pathId: uuid("path_id")
      .notNull()
      .references(() => learningPaths.itemId, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("learning_steps_path_position_unique").on(table.pathId, table.position),
    index("learning_steps_path_idx").on(table.pathId, table.position),
    check("learning_steps_position_positive", sql`${table.position} > 0`),
  ],
);

export const learningLogs = pgTable(
  "learning_logs",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => learningSteps.itemId, { onDelete: "restrict" }),
    localDate: date("local_date", { mode: "string" }).notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("learning_logs_date_idx").on(table.localDate, table.itemId),
    index("learning_logs_step_idx").on(table.stepId),
  ],
);

export const notes = pgTable(
  "notes",
  {
    itemId: uuid("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => learningSteps.itemId, { onDelete: "restrict" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("notes_updated_idx").on(table.updatedAt, table.itemId),
    index("notes_step_idx").on(table.stepId),
  ],
);
