//! データの保存場所と、法令データ・ユーザーデータの読み書きを担当するモジュール。
//!
//! フォルダ構成（すべて EXE と同じフォルダの `data` 配下）:
//! ```text
//! data\
//!   lawdata\laws.zip        … 取り込んだ e-Gov の Zip（そのまま保存し、表示時に1件ずつ読む）
//!   lawdata\laws.json       … 法令一覧（検索・表示用のメタデータ）
//!   lawdata\fulltext.txt    … 全文検索用のプレーンテキスト
//!   userdata.json           … ブックマーク・マーカー・メモ・履歴・設定
//! ```

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

/// データフォルダ（EXE と同じ場所の `data`）。無ければ作成する。
pub fn data_dir() -> PathBuf {
    let exe = std::env::current_exe().expect("EXE の場所を取得できません");
    let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default().join("data");
    let _ = fs::create_dir_all(&dir);
    dir
}

/// 法令データ（取込済み）のフォルダ
pub fn lawdata_dir() -> PathBuf {
    data_dir().join("lawdata")
}

/// ユーザーデータ（ブックマーク等）のファイル
pub fn userdata_path() -> PathBuf {
    data_dir().join("userdata.json")
}

/// 法令の1つの版（現行版・未施行版）
#[derive(Serialize, Deserialize, Clone)]
pub struct LawVersion {
    /// Zip 内のフォルダ名（例: 324AC0000000183_20260812_508AC0000000064）
    pub key: String,
    /// 施行日（和暦表記、CSV のまま）
    pub enforce: String,
    /// 施行日備考
    pub enforce_note: String,
    /// 直近の改正法令名・番号
    pub amend_name: String,
    pub amend_num: String,
    /// 未施行の版なら true
    pub pending: bool,
}

/// 法令1件分のメタデータ（laws.json の1要素）
#[derive(Serialize, Deserialize, Clone)]
pub struct LawMeta {
    /// 法令ID（例: 324AC0000000183）
    pub id: String,
    /// 法令種別（憲法・法律・政令・勅令・府省令・規則）
    pub kind: String,
    pub num: String,
    pub name: String,
    pub kana: String,
    /// 略称（XML の LawTitle の Abbrev 属性）
    pub abbrev: String,
    pub old_name: String,
    pub promulgate: String,
    /// 版の一覧。`primary` 番目が現行版（検索対象）
    pub versions: Vec<LawVersion>,
    pub primary: usize,
    /// fulltext.txt 内の位置（バイト）。本則等 → 改正附則 の順に並ぶ
    pub text_offset: u64,
    pub text_main_len: u64,
    pub text_amend_len: u64,
}

/// 法令データ一式（起動後、最初に必要になった時点で読み込む）
pub struct LawIndex {
    pub laws: Vec<LawMeta>,
    pub by_id: HashMap<String, usize>,
    pub zip: std::sync::Mutex<zip::ZipArchive<fs::File>>,
    pub text: memmap2::Mmap,
    pub imported_at: String,
}

/// laws.json の中身
#[derive(Serialize, Deserialize)]
pub struct LawsFile {
    pub imported_at: String,
    pub laws: Vec<LawMeta>,
}

impl LawIndex {
    /// 取込済みデータを読み込む。データが無ければ Ok(None)。
    pub fn load() -> Result<Option<LawIndex>, String> {
        let dir = lawdata_dir();
        let json_path = dir.join("laws.json");
        if !json_path.exists() {
            return Ok(None);
        }
        let json = fs::read(&json_path).map_err(|e| format!("laws.json を読めません: {e}"))?;
        let file: LawsFile =
            serde_json::from_slice(&json).map_err(|e| format!("laws.json が壊れています: {e}"))?;
        let by_id = file
            .laws
            .iter()
            .enumerate()
            .map(|(i, l)| (l.id.clone(), i))
            .collect();
        let zip_file =
            fs::File::open(dir.join("laws.zip")).map_err(|e| format!("laws.zip を開けません: {e}"))?;
        let zip = zip::ZipArchive::new(zip_file).map_err(|e| format!("laws.zip が壊れています: {e}"))?;
        let text_file = fs::File::open(dir.join("fulltext.txt"))
            .map_err(|e| format!("fulltext.txt を開けません: {e}"))?;
        // 大きなファイルなのでメモリに全部読まず、OS に必要な部分だけ読ませる（メモリマップ）。
        // SAFETY: このファイルはアプリ自身が作成し、使用中に書き換えることはない。
        let text = unsafe { memmap2::Mmap::map(&text_file) }
            .map_err(|e| format!("fulltext.txt を読めません: {e}"))?;
        Ok(Some(LawIndex {
            laws: file.laws,
            by_id,
            zip: std::sync::Mutex::new(zip),
            text,
            imported_at: file.imported_at,
        }))
    }

    /// 指定した版の XML を Zip から読み出す
    pub fn read_xml(&self, key: &str) -> Result<String, String> {
        let mut zip = self.zip.lock().map_err(|_| "内部エラー（Zip）")?;
        let name = format!("{key}/{key}.xml");
        let mut entry = zip
            .by_name(&name)
            .map_err(|_| format!("法令データが見つかりません: {key}"))?;
        let mut s = String::with_capacity(entry.size() as usize);
        entry
            .read_to_string(&mut s)
            .map_err(|e| format!("法令データを読めません: {e}"))?;
        Ok(s)
    }
}

/// ユーザーデータを読む（無ければ空文字列）
pub fn load_userdata() -> Result<String, String> {
    let p = userdata_path();
    if !p.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(&p).map_err(|e| format!("ユーザーデータを読めません: {e}"))
}

/// ユーザーデータを保存する。書き込み途中で落ちても壊れないよう、一時ファイルに書いてから置き換える。
pub fn save_userdata(json: &str) -> Result<(), String> {
    let p = userdata_path();
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("ユーザーデータを保存できません: {e}"))?;
    fs::rename(&tmp, &p).map_err(|e| format!("ユーザーデータを保存できません: {e}"))
}

/// バックアップファイルを書き出す
pub fn export_backup(path: &str, json: &str) -> Result<(), String> {
    fs::write(path, json).map_err(|e| format!("バックアップを書き出せません: {e}"))
}

/// バックアップファイルを読む（JSON として正しいかも確認する）
pub fn read_backup(path: &str) -> Result<String, String> {
    let s = fs::read_to_string(path).map_err(|e| format!("バックアップを読めません: {e}"))?;
    let v: serde_json::Value =
        serde_json::from_str(&s).map_err(|_| "Lawcal のバックアップファイルではありません".to_string())?;
    if v.get("app").and_then(|a| a.as_str()) != Some("Lawcal") {
        return Err("Lawcal のバックアップファイルではありません".into());
    }
    Ok(s)
}
