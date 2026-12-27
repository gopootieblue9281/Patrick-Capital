declare namespace Cloudflare {
  interface Env {
    SETUP_OWNER_EMAIL?: string;
    STRATEGY_LEDGER?: string;
    INCOME_HISTORY?: string;
    DIVIDEND_SUPPLEMENT?: string;
    DIVIDEND_BROKERS?: string;
    SECURITY_BOOK?: string;
    CLOSED_STOCK_ARCHIVE?: string;
    ANNUAL_HISTORY?: string;
    MASSIVE_PRIMARY?: string;
    MASSIVE_BACKUP?: string;
    MASSIVE_WRAP_KEY?: string;
    BROKER_IMPORT_DRAFT?: string;
    BTC_IMPORT_DRAFT?: string;
    FULL_ASSET_HISTORY?: string;
    FULL_ASSET_DETAILS?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
