//! Lawcal のバックエンド（Rust）。画面（TypeScript）から呼び出される処理をまとめている。
//!
//! - fonts.rs   … 日本語フォントの一覧
//! - import.rs  … 法令データ（Zip）の取り込み
//! - search.rs  … 法令名・本文の検索
//! - storage.rs … データの保存場所と読み書き

mod fonts;
mod import;
mod search;
mod storage;

use std::sync::{Arc, RwLock};
use storage::{LawIndex, LawMeta};
use tauri::{Emitter, State};

/// アプリ全体で共有する状態（読み込み済みの法令データ）
#[derive(Default)]
struct AppState {
    index: RwLock<Option<Arc<LawIndex>>>,
}

impl AppState {
    /// 法令データを返す。まだ読み込んでいなければ読み込む。
    fn index(&self) -> Result<Arc<LawIndex>, String> {
        if let Some(ix) = self.index.read().map_err(|_| "内部エラー")?.as_ref() {
            return Ok(ix.clone());
        }
        let mut slot = self.index.write().map_err(|_| "内部エラー")?;
        if let Some(ix) = slot.as_ref() {
            return Ok(ix.clone());
        }
        match LawIndex::load()? {
            Some(ix) => {
                let ix = Arc::new(ix);
                *slot = Some(ix.clone());
                Ok(ix)
            }
            None => Err("法令データが登録されていません。設定メニューから法令データを登録してください。".into()),
        }
    }
}

/// 重い処理を画面を止めずに実行する
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("内部エラー: {e}"))?
}

#[derive(serde::Serialize)]
struct Status {
    loaded: bool,
    count: usize,
    imported_at: String,
    data_dir: String,
    error: String,
}

/// 法令データの登録状況
#[tauri::command]
async fn get_status(state: State<'_, AppState>) -> Result<Status, String> {
    let data_dir = storage::data_dir().display().to_string();
    let has_data = storage::lawdata_dir().join("laws.json").exists();
    let (ix, error) = if has_data {
        match state.index() {
            Ok(ix) => (Some(ix), String::new()),
            Err(e) => (None, e),
        }
    } else {
        (None, String::new())
    };
    Ok(Status {
        loaded: ix.is_some(),
        count: ix.as_ref().map(|i| i.laws.len()).unwrap_or(0),
        imported_at: ix.as_ref().map(|i| i.imported_at.clone()).unwrap_or_default(),
        data_dir,
        error,
    })
}

/// 法令データ（Zip）を取り込む。進捗は "import-progress" イベントで通知する。
#[tauri::command]
async fn import_laws(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<usize, String> {
    let app2 = app.clone();
    let file = blocking(move || {
        import::import_zip(&path, &|p| {
            let _ = app2.emit("import-progress", p);
        })
    })
    .await?;
    let count = file.laws.len();
    // 既存データのファイルを閉じてから入れ替える
    {
        let mut slot = state.index.write().map_err(|_| "内部エラー")?;
        *slot = None;
        import::swap_in()?;
    }
    state.index()?; // 新しいデータを読み込んでおく
    Ok(count)
}

/// 検索
#[tauri::command]
async fn search_laws(
    state: State<'_, AppState>,
    query: search::SearchQuery,
) -> Result<search::SearchResult, String> {
    let ix = state.index()?;
    blocking(move || search::search(&ix, &query)).await
}

/// 法令のメタデータ（版の一覧など）
#[tauri::command]
async fn get_law(state: State<'_, AppState>, id: String) -> Result<LawMeta, String> {
    let ix = state.index()?;
    let i = ix.by_id.get(&id).ok_or("この法令は登録されている法令データにありません")?;
    Ok(ix.laws[*i].clone())
}

/// 法令の XML 本文
#[tauri::command]
async fn get_law_xml(state: State<'_, AppState>, key: String) -> Result<String, String> {
    let ix = state.index()?;
    blocking(move || ix.read_xml(&key)).await
}

/// 端末にインストールされている日本語フォントの一覧
#[tauri::command]
async fn list_fonts() -> Result<Vec<fonts::FontInfo>, String> {
    blocking(fonts::japanese_fonts).await
}

#[tauri::command]
async fn load_userdata() -> Result<String, String> {
    storage::load_userdata()
}

#[tauri::command]
async fn save_userdata(json: String) -> Result<(), String> {
    storage::save_userdata(&json)
}

#[tauri::command]
async fn export_backup(path: String, json: String) -> Result<(), String> {
    storage::export_backup(&path, &json)
}

#[tauri::command]
async fn read_backup(path: String) -> Result<String, String> {
    storage::read_backup(&path)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_status,
            import_laws,
            search_laws,
            get_law,
            get_law_xml,
            list_fonts,
            load_userdata,
            save_userdata,
            export_backup,
            read_backup
        ])
        .run(tauri::generate_context!())
        .expect("アプリを起動できませんでした");
}

/// 実データでの取込・検索の確認（`LAWCAL_ZIP` に Zip のパスを指定して `cargo test --release -- --ignored` で実行）
#[cfg(test)]
mod real_data_tests {
    use super::*;

    #[test]
    #[ignore]
    fn import_and_search_real_zip() {
        let zip = std::env::var("LAWCAL_ZIP").expect("LAWCAL_ZIP を指定してください");
        let t = std::time::Instant::now();
        let file = import::import_zip(&zip, &|_| {}).unwrap();
        import::swap_in().unwrap();
        println!("import: {} laws in {:?}", file.laws.len(), t.elapsed());
        let ix = LawIndex::load().unwrap().unwrap();
        for (text, target) in [("民法", "title"), ("個人情報", "body"), ("損害賠償 故意又は過失", "body"), ("第[一二三]条の二", "body")] {
            let q = search::SearchQuery { text: text.into(), target: target.into(), kinds: vec![], include_amend: false };
            let r = search::search(&ix, &q).unwrap();
            println!("{text}/{target}: {} hits in {}ms", r.total, r.elapsed_ms);
        }
        let t = std::time::Instant::now();
        let xml = ix.read_xml(&ix.laws[ix.by_id["129AC0000000089"]].versions[0].key).unwrap();
        println!("read 民法 xml {} bytes in {:?}", xml.len(), t.elapsed());
    }
}
