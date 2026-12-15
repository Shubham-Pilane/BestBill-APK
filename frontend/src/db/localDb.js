import initSqlJs from 'sql.js';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { App } from '@capacitor/app';

let db = null;
let SQL = null;
let saveTimeout = null;

// Convert base64 to Uint8Array
const base64ToUint8 = (base64) => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

// Convert Uint8Array to base64
const uint8ToBase64 = (uint8Array) => {
  let binary = '';
  const len = uint8Array.byteLength;
  const chunk = 8192;
  for (let i = 0; i < len; i += chunk) {
    const slice = uint8Array.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
};

// Check if running on native device
const isNative = () => {
  return window.Capacitor && window.Capacitor.isNativePlatform();
};

// Load database file
const loadDbFile = async () => {
  if (isNative()) {
    try {
      const file = await Filesystem.readFile({
        path: 'bestbill.db',
        directory: Directory.Data
      });
      console.log('[LOCAL DB] Loaded SQLite database file from Directory.Data');
      return base64ToUint8(file.data);
    } catch (e1) {
      try {
        const file2 = await Filesystem.readFile({
          path: 'bestbill.db',
          directory: Directory.Documents
        });
        console.log('[LOCAL DB] Loaded SQLite database file from Directory.Documents');
        return base64ToUint8(file2.data);
      } catch (e2) {}
    }
  }

  // Fallback to LocalStorage
  const base64 = localStorage.getItem('bestbill_db');
  if (base64) {
    console.log('[LOCAL DB] Loaded database from LocalStorage fallback');
    return base64ToUint8(base64);
  }
  return null;
};

// Save database file (saves to LocalStorage immediately & writes to file)
const saveDbFile = () => {
  if (!db) return;
  try {
    const data = db.export();
    const base64 = uint8ToBase64(data);
    
    // Safely write to localStorage without blocking native file persistence if quota exceeded
    try {
      localStorage.setItem('bestbill_db', base64);
    } catch (lsErr) {
      console.warn('[LOCAL DB LS QUOTA WARNING]', lsErr.message);
    }
    
    if (isNative()) {
      Filesystem.writeFile({
        path: 'bestbill.db',
        data: base64,
        directory: Directory.Data,
        recursive: true
      }).catch(() => {
        Filesystem.writeFile({
          path: 'bestbill.db',
          data: base64,
          directory: Directory.Documents,
          recursive: true
        }).catch(err => console.error('[LOCAL DB FS SAVE ERR]', err));
      });
    }
  } catch (err) {
    console.error('[LOCAL DB SAVE ERR]', err.message);
  }
};

// Core Tables Initialization DDL
const DDL_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'owner',
    hotel_id INTEGER,
    app_language TEXT DEFAULT 'en',
    print_lang_kot TEXT DEFAULT 'en',
    print_lang_bill TEXT DEFAULT 'en',
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS hotels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER REFERENCES users(id),
    name TEXT NOT NULL,
    phone TEXT,
    location TEXT,
    logo_url TEXT,
    upi_id TEXT,
    subscription_amount REAL DEFAULT 0,
    subscription_valid_until TIMESTAMP,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    gst_percentage REAL DEFAULT 0,
    cgst_percentage REAL DEFAULT 0,
    sgst_percentage REAL DEFAULT 0,
    is_service_stopped BOOLEAN DEFAULT 0,
    printer_size TEXT DEFAULT '58mm',
    billing_method TEXT DEFAULT 'qz',
    fssai_number TEXT,
    email TEXT,
    allow_negative_stock BOOLEAN DEFAULT 0
);

CREATE TABLE IF NOT EXISTS master_menu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    category_name TEXT,
    description TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    marathi_name TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    is_deleted BOOLEAN DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    master_id INTEGER REFERENCES master_menu(id) ON DELETE SET NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    description TEXT,
    is_available BOOLEAN DEFAULT 1,
    lang TEXT DEFAULT 'en',
    marathi_name TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    is_deleted BOOLEAN DEFAULT 0,
    is_pinned BOOLEAN DEFAULT 0,
    item_number INTEGER
);

CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    table_number TEXT NOT NULL,
    capacity INTEGER DEFAULT 4,
    status TEXT DEFAULT 'available',
    floor TEXT DEFAULT 'Floor 1',
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    UNIQUE (hotel_id, floor, table_number)
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_id INTEGER REFERENCES tables(id) ON DELETE CASCADE,
    room_id INTEGER,
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    owner_message TEXT,
    guest_note TEXT,
    is_delivered BOOLEAN DEFAULT 0,
    source TEXT DEFAULT 'admin',
    is_prepared BOOLEAN DEFAULT 0,
    waiter_name TEXT,
    kot_sent_at TIMESTAMP,
    kot_number INTEGER,
    removed_items_json TEXT DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS kot_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    kot_number INTEGER NOT NULL,
    kot_date TEXT NOT NULL,
    table_name TEXT,
    waiter_name TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS internal_passwords (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER UNIQUE NOT NULL,
    billing_history_password TEXT DEFAULT '',
    delete_password TEXT DEFAULT '',
    updated_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_number INTEGER,
    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    total_amount REAL DEFAULT 0,
    gst REAL DEFAULT 0,
    cgst REAL DEFAULT 0,
    sgst REAL DEFAULT 0,
    round_off REAL DEFAULT 0,
    final_amount REAL DEFAULT 0,
    discount_percentage REAL DEFAULT 0,
    discount_type TEXT DEFAULT 'percentage',
    discount_amount REAL DEFAULT 0,
    is_paid BOOLEAN DEFAULT 0,
    payment_method TEXT,
    cash_amount REAL DEFAULT 0,
    online_amount REAL DEFAULT 0,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id INTEGER REFERENCES menu_items(id),
    quantity INTEGER NOT NULL,
    printed_quantity INTEGER DEFAULT 0,
    is_manual BOOLEAN DEFAULT 0,
    custom_name TEXT,
    custom_price REAL,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    UNIQUE (order_id, menu_item_id)
);

CREATE TABLE IF NOT EXISTS subscription_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    months_added INTEGER NOT NULL,
    valid_from TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    valid_until TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS inventory_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    updated_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS inventory_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    category_id INTEGER REFERENCES inventory_categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    current_stock REAL DEFAULT 0,
    minimum_stock REAL DEFAULT 0,
    purchase_rate REAL DEFAULT 0,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    updated_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    gst_number TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
    invoice_number TEXT,
    invoice_date DATE,
    total_amount REAL DEFAULT 0,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_entry_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_entry_id INTEGER REFERENCES purchase_entries(id) ON DELETE CASCADE,
    inventory_item_id INTEGER REFERENCES inventory_items(id) ON DELETE CASCADE,
    quantity REAL NOT NULL,
    rate REAL NOT NULL,
    amount REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    inventory_item_id INTEGER REFERENCES inventory_items(id) ON DELETE CASCADE,
    transaction_type TEXT NOT NULL,
    quantity REAL NOT NULL,
    reference_type TEXT,
    reference_id INTEGER,
    remarks TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES menu_items(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    UNIQUE (hotel_id, product_id)
);

CREATE TABLE IF NOT EXISTS recipe_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
    inventory_item_id INTEGER REFERENCES inventory_items(id) ON DELETE CASCADE,
    quantity_required REAL NOT NULL,
    UNIQUE (recipe_id, inventory_item_id)
);

CREATE TABLE IF NOT EXISTS credits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    bill_id INTEGER REFERENCES bills(id) ON DELETE CASCADE,
    party_type TEXT NOT NULL,
    vendor_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
    customer_name TEXT,
    customer_phone TEXT,
    amount REAL NOT NULL,
    status TEXT DEFAULT 'pending',
    settled_at TIMESTAMP,
    settlement_payment_method TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    updated_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS cancelled_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    order_number TEXT NOT NULL,
    table_id INTEGER,
    table_number TEXT NOT NULL,
    floor TEXT,
    cancel_date TIMESTAMP DEFAULT (datetime('now', 'localtime')),
    total_quantity INTEGER DEFAULT 0,
    total_amount REAL DEFAULT 0,
    kot_status TEXT DEFAULT 'Not Printed',
    billing_status TEXT DEFAULT 'Not Settled',
    items_json TEXT,
    cancelled_by TEXT DEFAULT 'Staff',
    cancellation_reason TEXT,
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER REFERENCES hotels(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT,
    amount REAL NOT NULL,
    expense_date DATE DEFAULT (date('now', 'localtime')),
    payment_method TEXT DEFAULT 'Cash',
    description TEXT,
    created_by TEXT DEFAULT 'Owner',
    created_at TIMESTAMP DEFAULT (datetime('now', 'localtime'))
);
`;

// Helper: convert PG parameterized query placeholders ($1, $2, etc) to (?)
function sanitizeQuery(sql) {
  let cleaned = sql.replace(/\$(\d+)/g, '?');
  
  // Replace time intervals
  cleaned = cleaned
    .replace(/NOW\(\) - INTERVAL '2 days'/gi, "datetime('now', '-2 days')")
    .replace(/NOW\(\) - INTERVAL '1 year'/gi, "datetime('now', '-1 year')")
    .replace(/NOW\(\)/gi, "datetime('now', 'localtime')")
    .replace(/CURRENT_TIMESTAMP/gi, "(datetime('now', 'localtime'))")
    .replace(/CURRENT_DATE/gi, "date('now', 'localtime')");

  if (cleaned.includes('?::interval') || cleaned.includes('?::timestamp')) {
    cleaned = cleaned
      .replace(/\+\s*\?::interval/gi, "+ ?")
      .replace(/::timestamp/gi, "");
  }
  
  return cleaned;
}

// Immediate sync save (flushes DB to storage)
export const saveDbFileNow = async () => {
  if (saveTimeout) clearTimeout(saveTimeout);
  if (!db) return;
  try {
    const data = db.export();
    const base64 = uint8ToBase64(data);
    try {
      localStorage.setItem('bestbill_db', base64);
    } catch (lsErr) {
      console.warn('[LOCAL DB LS QUOTA WARNING]', lsErr.message);
    }
    if (isNative()) {
      try {
        await Filesystem.writeFile({
          path: 'bestbill.db',
          data: base64,
          directory: Directory.Data,
          recursive: true
        });
      } catch (e1) {
        try {
          await Filesystem.writeFile({
            path: 'bestbill.db',
            data: base64,
            directory: Directory.Documents,
            recursive: true
          });
        } catch (e2) {}
      }
    }
  } catch (err) {
    console.error('[LOCAL DB] Immediate save failed:', err.message);
  }
};

// Lifecycle listeners for instant state persistence
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => saveDbFileNow());
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveDbFileNow();
  });
  if (isNative() && window.Capacitor) {
    try {
      App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          console.log('[LOCAL DB] App paused/backgrounded -> Flushing DB immediately');
          saveDbFileNow();
        }
      });
    } catch (e) {
      console.warn('Capacitor App listener note:', e);
    }
  }
}

// Seed default hotel, user, tables and menu items if fresh DB
const ensureDefaultSeedData = () => {
  // Fresh install: database starts empty so new hotel can register
};

export const initDb = async () => {
  if (db) return db;

  try {
    console.log('[LOCAL DB] Initializing sql.js...');
    SQL = await initSqlJs({
      locateFile: (file) => `/sql-wasm.wasm`
    });

    const fileBuffer = await loadDbFile();
    if (fileBuffer) {
      db = new SQL.Database(fileBuffer);
      console.log('[LOCAL DB] Existing database initialized. Running DDL schema check...');
    } else {
      db = new SQL.Database();
      console.log('[LOCAL DB] Fresh database initialized. Running DDL schema...');
    }
    
    // Always execute DDL schema check to auto-create missing tables (cancel_orders, expenses, etc.)
    db.run(DDL_SCHEMA);
    try {
      db.run("ALTER TABLE orders ADD COLUMN removed_items_json TEXT DEFAULT '[]';");
    } catch (e) {}
    try {
      db.run("ALTER TABLE orders ADD COLUMN kot_number INTEGER;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE menu_items ADD COLUMN lang TEXT DEFAULT 'en';");
    } catch (e) {}
    try {
      db.run("ALTER TABLE hotels ADD COLUMN settle_without_print BOOLEAN DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE menu_items ADD COLUMN marathi_name TEXT;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE categories ADD COLUMN marathi_name TEXT;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE menu_items ADD COLUMN is_pinned BOOLEAN DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE users ADD COLUMN app_language TEXT DEFAULT 'en';");
      db.run("ALTER TABLE users ADD COLUMN print_lang_kot TEXT DEFAULT 'en';");
      db.run("ALTER TABLE users ADD COLUMN print_lang_bill TEXT DEFAULT 'en';");
    } catch (e) {}
    try {
      db.run("ALTER TABLE order_items ADD COLUMN is_manual BOOLEAN DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE order_items ADD COLUMN custom_name TEXT;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE order_items ADD COLUMN custom_price REAL;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE hotels ADD COLUMN cgst_percentage REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE hotels ADD COLUMN sgst_percentage REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN cgst REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN sgst REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN round_off REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN cash_amount REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN online_amount REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN discount_type TEXT DEFAULT 'percentage';");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN discount_amount REAL DEFAULT 0;");
    } catch (e) {}
    try {
      db.run("ALTER TABLE bills ADD COLUMN bill_number INTEGER;");
    } catch (e) {}

    // Backfill contiguous daily sequence (1 to N) for existing bills
    try {
      const unnumberedBills = db.exec(`
        SELECT b.id, b.created_at, COALESCE(t.hotel_id, 1) as hotel_id
        FROM bills b
        LEFT JOIN orders o ON b.order_id = o.id
        LEFT JOIN tables t ON o.table_id = t.id
        WHERE b.bill_number IS NULL OR b.bill_number = 0
        ORDER BY b.created_at ASC, b.id ASC
      `);
      if (unnumberedBills.length > 0 && unnumberedBills[0].values && unnumberedBills[0].values.length > 0) {
        const existingBills = db.exec(`
          SELECT b.id, b.created_at, b.bill_number, COALESCE(t.hotel_id, 1) as hotel_id
          FROM bills b
          LEFT JOIN orders o ON b.order_id = o.id
          LEFT JOIN tables t ON o.table_id = t.id
          WHERE b.bill_number IS NOT NULL AND b.bill_number > 0
        `);
        const dailyCounters = {};
        if (existingBills.length > 0 && existingBills[0].values) {
          for (const eb of existingBills[0].values) {
            let dateKey = 'unknown';
            if (eb[1]) {
              const d = new Date(String(eb[1]).replace(' ', 'T'));
              if (!isNaN(d.getTime())) {
                dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              }
            }
            const groupKey = `${eb[3] || 1}_${dateKey}`;
            if (!dailyCounters[groupKey] || eb[2] > dailyCounters[groupKey]) {
              dailyCounters[groupKey] = eb[2];
            }
          }
        }
        for (const row of unnumberedBills[0].values) {
          const bId = row[0];
          const bCreatedAt = row[1];
          const hId = row[2] || 1;
          let dateKey = 'unknown';
          if (bCreatedAt) {
            const d = new Date(String(bCreatedAt).replace(' ', 'T'));
            if (!isNaN(d.getTime())) {
              dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            }
          }
          const groupKey = `${hId}_${dateKey}`;
          dailyCounters[groupKey] = (dailyCounters[groupKey] || 0) + 1;
          db.run("UPDATE bills SET bill_number = ? WHERE id = ?", [dailyCounters[groupKey], bId]);
        }
      }
    } catch (backfillErr) {
      console.warn('[LOCAL DB] Backfill bill_number note:', backfillErr);
    }

    try {
      db.run("ALTER TABLE menu_items ADD COLUMN item_number INTEGER;");
    } catch (e) {}

    // Default sequential item_number (1 to N) only for active unnumbered menu items
    // Preserves user-edited or duplicate item numbers assigned across multiple items
    try {
      db.run("UPDATE menu_items SET item_number = NULL WHERE is_deleted = 1;");
      const unnumberedMenuRes = db.exec(`
        SELECT id, COALESCE(hotel_id, 1) as hotel_id
        FROM menu_items
        WHERE (is_deleted = 0 OR is_deleted IS NULL)
          AND (item_number IS NULL OR item_number <= 0)
        ORDER BY id ASC
      `);
      if (unnumberedMenuRes.length > 0 && unnumberedMenuRes[0].values && unnumberedMenuRes[0].values.length > 0) {
        const maxPerHotel = {};
        const maxRes = db.exec(`
          SELECT COALESCE(hotel_id, 1) as hotel_id, COALESCE(MAX(item_number), 0) as max_num
          FROM menu_items
          WHERE (is_deleted = 0 OR is_deleted IS NULL) AND item_number IS NOT NULL AND item_number > 0
          GROUP BY COALESCE(hotel_id, 1)
        `);
        if (maxRes.length > 0 && maxRes[0].values) {
          for (const row of maxRes[0].values) {
            maxPerHotel[row[0]] = Number(row[1] || 0);
          }
        }
        for (const row of unnumberedMenuRes[0].values) {
          const itemId = row[0];
          const hId = row[1] || 1;
          maxPerHotel[hId] = (maxPerHotel[hId] || 0) + 1;
          db.run("UPDATE menu_items SET item_number = ? WHERE id = ?", [maxPerHotel[hId], itemId]);
        }
      }
    } catch (menuNumErr) {
      console.warn('[LOCAL DB] Backfill item_number note:', menuNumErr);
    }
    saveDbFileNow();
    
    // Enable Foreign Keys & Seed Defaults
    db.run('PRAGMA foreign_keys = ON;');
    ensureDefaultSeedData();
    return db;
  } catch (err) {
    console.error('[LOCAL DB INIT ERROR]', err);
    throw err;
  }
};

// Database Query Adapter
export const query = async (text, params = []) => {
  if (!db) {
    await initDb();
  }

  return new Promise((resolve, reject) => {
    try {
      const sanitizedSql = sanitizeQuery(text);
      
      // Map true/false/undefined
      const safeParams = params.map(p => {
        if (p === true) return 1;
        if (p === false) return 0;
        if (p === undefined) return null;
        // Map intervals
        if (typeof p === 'string' && p.endsWith(' months')) {
          const val = parseInt(p.split(' ')[0]) || 1;
          return `+${val} month`;
        }
        return p;
      });

      const isSelect = sanitizedSql.trim().toUpperCase().startsWith('SELECT') || 
                       sanitizedSql.toUpperCase().includes('RETURNING');

      if (isSelect) {
        const stmt = db.prepare(sanitizedSql);
        stmt.bind(safeParams);
        
        const rows = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject());
        }
        stmt.free();

        // Emulate RETURNING clause by fetching inserted/updated row if RETURNING yielded empty or partial rows
        let returningRows = rows;
        if (sanitizedSql.toUpperCase().includes('RETURNING')) {
          const upperSql = sanitizedSql.toUpperCase();
          let tableName = null;
          
          if (upperSql.includes('INTO ')) {
            const match = upperSql.match(/INTO\s+([a-zA-Z0-9_]+)/i);
            if (match) tableName = match[1].toLowerCase();
          } else if (upperSql.includes('UPDATE ')) {
            const match = upperSql.match(/UPDATE\s+([a-zA-Z0-9_]+)/i);
            if (match) tableName = match[1].toLowerCase();
          }

          const lastIdRes = db.exec('SELECT last_insert_rowid() as id');
          const lastId = lastIdRes[0]?.values[0]?.[0];

          if (tableName && lastId) {
            try {
              const fullRowRes = db.exec(`SELECT * FROM ${tableName} WHERE id = ${lastId}`);
              if (fullRowRes.length > 0 && fullRowRes[0].values.length > 0) {
                const columns = fullRowRes[0].columns;
                const values = fullRowRes[0].values[0];
                const fullRow = {};
                columns.forEach((col, idx) => {
                  fullRow[col] = values[idx];
                });
                returningRows = [fullRow];
              }
            } catch (e) {
              console.warn('[LOCAL DB] RETURNING fallback fetch note:', e.message);
            }
          }

          if (returningRows.length === 0 && lastId) {
            returningRows = [{ id: lastId }];
          }
        }

        // Auto save on write queries even if they use RETURNING
        const upperSql = sanitizedSql.trim().toUpperCase();
        if (upperSql.startsWith('INSERT') || upperSql.startsWith('UPDATE') || upperSql.startsWith('DELETE') || upperSql.startsWith('REPLACE') || upperSql.includes('RETURNING')) {
          saveDbFile();
        }

        resolve({
          rows: returningRows,
          rowCount: returningRows.length
        });
      } else {
        db.run(sanitizedSql, safeParams);
        
        let rowCount = 0;
        try {
          const changesRes = db.exec('SELECT changes()');
          rowCount = changesRes[0]?.values[0]?.[0] || 0;
        } catch (e) {}

        // Auto save on writes
        saveDbFile();

        resolve({
          rows: [],
          rowCount
        });
      }
    } catch (err) {
      console.error('[LOCAL DB QUERY ERROR] Failed query:', text, err);
      reject(err);
    }
  });
};

// Mock Transaction Client
export const getClient = async () => {
  return {
    query: (text, params) => query(text, params),
    release: () => {}
  };
};

export const getDbInstance = () => db;

// Permanently erase local SQLite database and cached account session data
export const clearAllLocalData = async () => {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }

  if (db) {
    try {
      db.close();
    } catch (e) {
      console.warn('[LOCAL DB] Error closing DB during wipe:', e);
    }
    db = null;
  }

  if (isNative()) {
    for (const directory of [Directory.Data, Directory.Documents]) {
      try {
        await Filesystem.deleteFile({
          path: 'bestbill.db',
          directory
        });
      } catch (e) {
        // Ignore if file does not exist in this directory
      }
    }
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('bestbill_db');
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    localStorage.removeItem('LAST_SUPABASE_PING_DATE');
  }

  console.log('[LOCAL DB] All local account and database records wiped.');
};

export const getLocalDateString = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getActiveHotelId = () => {
  try {
    if (typeof localStorage !== 'undefined') {
      const user = JSON.parse(localStorage.getItem('user') || 'null');
      if (user?.hotel_id) return Number(user.hotel_id);
      if (user?.id && (user?.role === 'owner' || user?.role === 'hotel')) return Number(user.id);
    }
  } catch (e) {}
  return 1;
};

let kotLockPromise = Promise.resolve();

/**
 * Generate the next sequential daily KOT number (1..N per local calendar date).
 * Resets automatically to 1 when kotDate changes and records in kot_logs + active order.
 */
export const generateNextKotNumber = ({
  hotelId = null,
  orderId = null,
  tableName = null,
  waiterName = null,
  date = null
} = {}) => {
  const run = async () => {
    await initDb();
    const resolvedHotelId = Number(hotelId || getActiveHotelId() || 1);
    const kotDate = date || getLocalDateString();

    const maxRes = await query(
      `SELECT COALESCE(MAX(kot_number), 0) AS max_kot
       FROM kot_logs
       WHERE hotel_id = $1 AND kot_date = $2`,
      [resolvedHotelId, kotDate]
    );
    const nextKotNumber = (Number(maxRes.rows[0]?.max_kot) || 0) + 1;

    let resolvedOrderId = orderId ? Number(orderId) : null;
    if (!resolvedOrderId && tableName) {
      const cleanTable = String(tableName).replace(/^Table\s+/i, '').trim();
      const orderRes = await query(
        `SELECT o.id
         FROM orders o
         JOIN tables t ON o.table_id = t.id
         WHERE t.hotel_id = $1
           AND o.status = 'active'
           AND (LOWER(TRIM(t.table_number)) = LOWER($2) OR LOWER('Table ' || TRIM(t.table_number)) = LOWER($3))
         ORDER BY o.id DESC
         LIMIT 1`,
        [resolvedHotelId, cleanTable, String(tableName).trim()]
      );
      resolvedOrderId = orderRes.rows[0]?.id || null;
    }

    await query(
      `INSERT INTO kot_logs (hotel_id, order_id, kot_number, kot_date, table_name, waiter_name)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [resolvedHotelId, resolvedOrderId, nextKotNumber, kotDate, tableName || null, waiterName || null]
    );

    if (resolvedOrderId) {
      await query(
        `UPDATE orders SET kot_number = $1 WHERE id = $2`,
        [nextKotNumber, resolvedOrderId]
      );
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kot-number-generated', {
        detail: { kotNumber: nextKotNumber, kotDate, orderId: resolvedOrderId, tableName }
      }));
    }

    return { kotNumber: nextKotNumber, kotDate, orderId: resolvedOrderId };
  };

  kotLockPromise = kotLockPromise.then(run, run);
  return kotLockPromise;
};

/**
 * Read latest kot_number mapped by order_id from orders/kot_logs.
 */
export const getOrderKotNumbersMap = async (orderIds = []) => {
  if (!Array.isArray(orderIds) || orderIds.length === 0) return {};
  await initDb();
  const cleanIds = orderIds.map(Number).filter(n => Number.isFinite(n) && n > 0);
  if (cleanIds.length === 0) return {};

  const placeholders = cleanIds.map((_, idx) => `$${idx + 1}`).join(', ');
  const res = await query(
    `SELECT o.id AS order_id,
            COALESCE(
              o.kot_number,
              (SELECT kl.kot_number FROM kot_logs kl WHERE kl.order_id = o.id ORDER BY kl.id DESC LIMIT 1)
            ) AS kot_number
     FROM orders o
     WHERE o.id IN (${placeholders})`,
    cleanIds
  );

  const map = {};
  for (const row of res.rows) {
    if (row.kot_number) {
      map[row.order_id] = Number(row.kot_number);
    }
  }
  return map;
};

/**
 * Fill missing marathi_name on print/display items using local menu_items table.
 */
export const enrichItemsWithMarathiNames = async (items = []) => {
  if (!Array.isArray(items) || items.length === 0) return items;
  const needsLookup = items.some(it => !it?.marathi_name || !String(it.marathi_name).trim());
  if (!needsLookup) return items;

  try {
    await initDb();
    const hotelId = getActiveHotelId();
    const res = await query(
      `SELECT id, name, marathi_name
       FROM menu_items
       WHERE (hotel_id = $1 OR $1 = 1) AND marathi_name IS NOT NULL AND TRIM(marathi_name) != ''`,
      [hotelId]
    );

    const byId = new Map();
    const byName = new Map();
    for (const row of res.rows) {
      if (row.id != null) byId.set(Number(row.id), row.marathi_name);
      if (row.name) byName.set(String(row.name).trim().toLowerCase(), row.marathi_name);
    }

    return items.map(item => {
      if (item?.marathi_name && String(item.marathi_name).trim()) return item;
      const itemId = item?.menu_item_id || item?.id;
      const found =
        (itemId != null && byId.get(Number(itemId))) ||
        (item?.name && byName.get(String(item.name).trim().toLowerCase())) ||
        null;
      return found ? { ...item, marathi_name: found } : item;
    });
  } catch (e) {
    console.warn('[LOCAL DB] enrichItemsWithMarathiNames failed:', e);
    return items;
  }
};

export const enrichCategoriesWithMarathiNames = async (categories = []) => {
  if (!Array.isArray(categories) || categories.length === 0) return categories;
  const needsLookup = categories.some(c => !c?.marathi_name || !String(c.marathi_name).trim());
  if (!needsLookup) return categories;

  try {
    await initDb();
    const hotelId = getActiveHotelId();
    const res = await query(
      `SELECT id, name, marathi_name
       FROM categories
       WHERE (hotel_id = $1 OR $1 = 1) AND marathi_name IS NOT NULL AND TRIM(marathi_name) != ''`,
      [hotelId]
    );

    const byId = new Map();
    const byName = new Map();
    for (const row of res.rows) {
      if (row.id != null) byId.set(Number(row.id), row.marathi_name);
      if (row.name) byName.set(String(row.name).trim().toLowerCase(), row.marathi_name);
    }

    return categories.map(cat => {
      if (cat?.marathi_name && String(cat.marathi_name).trim()) return cat;
      const found =
        (cat?.id != null && byId.get(Number(cat.id))) ||
        (cat?.name && byName.get(String(cat.name).trim().toLowerCase())) ||
        null;
      return found ? { ...cat, marathi_name: found } : cat;
    });
  } catch (e) {
    console.warn('[LOCAL DB] enrichCategoriesWithMarathiNames failed:', e);
    return categories;
  }
};

export const normalizePaymentMethod = (method) => {
  const lower = String(method || 'cash').trim().toLowerCase();
  if (lower === 'online') return 'upi';
  if (['cash', 'upi', 'partial', 'credit'].includes(lower)) return lower;
  return 'cash';
};

export const getBillCreditInfo = async (billId) => {
  if (!billId) return null;
  try {
    await initDb();
    const res = await query(
      `SELECT id, party_type, vendor_id, customer_name, customer_phone, amount, status
       FROM credits
       WHERE bill_id = $1
       ORDER BY id DESC
       LIMIT 1`,
      [Number(billId)]
    );
    return res.rows[0] || null;
  } catch (e) {
    console.warn('[LOCAL DB] getBillCreditInfo failed:', e);
    return null;
  }
};

export const updateBillPaymentDetailsInDb = async (billId, payload = {}, updatedRow = null) => {
  if (!billId || !payload?.payment_method) return null;
  try {
    await initDb();
    const bid = Number(billId);
    const existingRes = await query(
      `SELECT id, final_amount, total_amount, is_paid
       FROM bills
       WHERE id = $1
       LIMIT 1`,
      [bid]
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;

    const finalAmount = Number(
      updatedRow?.final_amount ?? existing.final_amount ?? existing.total_amount ?? 0
    );
    const method = normalizePaymentMethod(payload.payment_method);

    let cashAmount = 0;
    let onlineAmount = 0;
    if (method === 'cash') {
      cashAmount = finalAmount;
    } else if (method === 'upi') {
      onlineAmount = finalAmount;
    } else if (method === 'partial') {
      cashAmount = Math.max(0, Number(payload.cash_amount || 0));
      onlineAmount = Math.max(0, Number(payload.online_amount || 0));
    }

    const nextIsPaid = 1;
    await query(
      `UPDATE bills
       SET payment_method = $1,
           cash_amount = $2,
           online_amount = $3,
           is_paid = $4
       WHERE id = $5`,
      [method, cashAmount, onlineAmount, nextIsPaid, bid]
    );

    if (method === 'credit') {
      const creditDetails = payload.credit_details || payload.creditDetails || {};
      const existingCreditRes = await query(
        `SELECT id, party_type, vendor_id, customer_name, customer_phone
         FROM credits
         WHERE bill_id = $1
         ORDER BY id DESC
         LIMIT 1`,
        [bid]
      );
      const existingCredit = existingCreditRes.rows[0];
      if (existingCredit) {
        const nextPartyType = creditDetails.partyType || creditDetails.party_type || existingCredit.party_type || 'customer';
        const nextVendorId =
          nextPartyType === 'vendor'
            ? (creditDetails.vendorId ?? creditDetails.vendor_id ?? existingCredit.vendor_id ?? null)
            : null;
        const nextCustomerName =
          nextPartyType === 'customer'
            ? (creditDetails.customerName ?? creditDetails.customer_name ?? existingCredit.customer_name ?? 'Credit Customer')
            : null;
        const nextCustomerPhone =
          nextPartyType === 'customer'
            ? (creditDetails.customerPhone ?? creditDetails.customer_phone ?? existingCredit.customer_phone ?? '')
            : null;

        await query(
          `UPDATE credits
           SET amount = $1,
               status = 'pending',
               settled_at = NULL,
               settlement_payment_method = NULL,
               party_type = $2,
               vendor_id = $3,
               customer_name = $4,
               customer_phone = $5,
               updated_at = datetime('now', 'localtime')
           WHERE id = $6`,
          [finalAmount, nextPartyType, nextVendorId, nextCustomerName, nextCustomerPhone, existingCredit.id]
        );
      } else {
        const hotelId = Number(getActiveHotelId() || 1);
        const partyType = creditDetails.partyType || creditDetails.party_type || 'customer';
        const vendorId = partyType === 'vendor' ? (creditDetails.vendorId || creditDetails.vendor_id || null) : null;
        const customerName = partyType === 'customer' ? (creditDetails.customerName || creditDetails.customer_name || 'Credit Customer') : null;
        const customerPhone = partyType === 'customer' ? (creditDetails.customerPhone || creditDetails.customer_phone || '') : null;

        await query(
          `INSERT INTO credits (hotel_id, bill_id, party_type, vendor_id, customer_name, customer_phone, amount, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
          [hotelId, bid, partyType, vendorId, customerName, customerPhone, finalAmount]
        );
      }
    } else {
      await query(
        `DELETE FROM credits
         WHERE bill_id = $1 AND status = 'pending'`,
        [bid]
      );
    }

    await saveDbFileNow();
    return {
      payment_method: method,
      cash_amount: cashAmount,
      online_amount: onlineAmount,
      is_paid: nextIsPaid
    };
  } catch (e) {
    console.warn('[LOCAL DB] updateBillPaymentDetailsInDb failed:', e);
    return null;
  }
};
