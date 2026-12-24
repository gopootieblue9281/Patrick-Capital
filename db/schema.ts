import {integer,sqliteTable,text} from "drizzle-orm/sqlite-core";
export const vault=sqliteTable("vault",{
 id:integer("id").primaryKey(), salt:text("salt").notNull(), verifier:text("verifier").notNull(), version:integer("version").notNull(), payload:text("payload").notNull(), epoch:integer("epoch").notNull()
});
export const tickets=sqliteTable("tickets",{
 digest:text("digest").primaryKey(),expires:integer("expires").notNull(),seen:integer("seen").notNull(),epoch:integer("epoch").notNull(), remembered:integer("remembered").notNull()
});
export const attempts=sqliteTable("attempts",{
 slot:text("slot").primaryKey(), until:integer("until").notNull(),n:integer("n").notNull()
});
export const marketFeed=sqliteTable("market_feed",{
 id:integer("id").primaryKey(), keyBox:text("key_box").notNull(), quotes:text("quotes").notNull(), tag:text("tag").notNull()
});
// Public issuer data is cached independently of private portfolios and valuations.
export const fundDisclosures=sqliteTable("fund_disclosures",{
 id:integer("id").primaryKey(), checked:integer("checked").notNull(), payload:text("payload").notNull()
});
