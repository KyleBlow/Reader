import { Injectable } from "@angular/core";
import Database from "@tauri-apps/plugin-sql";
import type { ImportedBook } from "./book-file.service";

/** A book's row in the database, plus where the reader left off. */
export interface StoredBook {
  id: number;
  /** Last page the reader was on (1 if never opened before). */
  lastPage: number;
}

/**
 * All SQLite access goes through here (plan section 4). The schema is migration
 * version 1 in src-tauri/src/lib.rs.
 */
@Injectable({ providedIn: "root" })
export class StorageService {
  private db: Promise<Database> | null = null;

  /**
   * Finds the book by content hash, adding it on first sight, and returns its
   * saved position. Re-picking the same file therefore resumes where you left off.
   */
  public async registerBook(book: ImportedBook): Promise<StoredBook> {
    const db = await this.database();
    await db.execute(
      "INSERT OR IGNORE INTO books (hash, title, file_path, added_at) VALUES ($1, $2, $3, $4)",
      [book.hash, book.originalName, book.storedPath, Date.now()],
    );
    const rows = await db.select<{ id: number; page: number | null }[]>(
      `SELECT books.id AS id, positions.page AS page
       FROM books LEFT JOIN positions ON positions.book_id = books.id
       WHERE books.hash = $1`,
      [book.hash],
    );
    return { id: rows[0].id, lastPage: rows[0].page ?? 1 };
  }

  public async savePage(bookId: number, page: number): Promise<void> {
    const db = await this.database();
    await db.execute(
      `INSERT INTO positions (book_id, page, updated_at) VALUES ($1, $2, $3)
       ON CONFLICT(book_id) DO UPDATE SET page = excluded.page, updated_at = excluded.updated_at`,
      [bookId, page, Date.now()],
    );
  }

  /** Opens the database once; the plugin runs pending migrations on first load. */
  private database(): Promise<Database> {
    return (this.db ??= Database.load("sqlite:reader.db"));
  }
}
