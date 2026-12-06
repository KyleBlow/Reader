use tauri_plugin_sql::{Migration, MigrationKind};

/// Returns the app version from Cargo.toml. Used by the UI to verify the bridge to Rust works.
#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// Database schema; see the note at the top of the file about editing it pre-release.
const SCHEMA_V1: &str = include_str!("../migrations/0001_init.sql");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::new()
                .add_migrations(
                    "sqlite:reader.db",
                    vec![Migration {
                        version: 1,
                        description: "create books and positions",
                        sql: SCHEMA_V1,
                        kind: MigrationKind::Up,
                    }],
                )
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![app_version])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
