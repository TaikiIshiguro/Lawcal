//! e-Gov 法令検索の「すべての法令データ（XMLのみ）」Zip を取り込むモジュール。
//!
//! 取込の流れ:
//! 1. Zip 内の all_law_list.csv から法令一覧を読む
//! 2. 各 XML から略称を取り出し、現行版の本文をプレーンテキスト化して fulltext.txt に追記
//! 3. Zip 自体を laws.zip としてコピー（表示時はここから XML を読む）
//! 4. すべて成功したら、作業フォルダを既存データと入れ替える（失敗時は既存データが残る）

use crate::storage::{data_dir, lawdata_dir, LawMeta, LawVersion, LawsFile};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{BufWriter, Read, Write};

/// 画面に送る進捗情報
#[derive(Serialize, Clone)]
pub struct Progress {
    pub message: String,
    pub done: usize,
    pub total: usize,
}

/// CSV の1行
struct CsvRow {
    kind: String,
    num: String,
    name: String,
    kana: String,
    old_name: String,
    promulgate: String,
    amend_name: String,
    amend_num: String,
    enforce: String,
    enforce_note: String,
    id: String,
    key: String,
    pending: bool,
}

/// Zip を取り込む。`progress` は進捗を画面に知らせるための関数。
pub fn import_zip(zip_path: &str, progress: &dyn Fn(Progress)) -> Result<LawsFile, String> {
    let report = |message: &str, done: usize, total: usize| {
        progress(Progress { message: message.to_string(), done, total })
    };
    report("Zipファイルを確認しています…", 0, 0);

    let file = fs::File::open(zip_path).map_err(|e| format!("ファイルを開けません: {e}"))?;
    let mut zip = zip::ZipArchive::new(file)
        .map_err(|_| "Zipファイルとして読み込めません。e-Gov法令検索からダウンロードしたZipを選択してください。".to_string())?;

    // ---- 1. 法令一覧 CSV ----
    let rows = {
        let mut entry = zip.by_name("all_law_list.csv").map_err(|_| {
            "all_law_list.csv が見つかりません。e-Gov法令検索の「すべての法令データ（XMLのみ）」を選択してください。".to_string()
        })?;
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf).map_err(|e| format!("CSVを読めません: {e}"))?;
        parse_csv(&buf)?
    };

    // 法令IDごとに版をまとめる（CSV の並び順を保つ）
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<CsvRow>> = HashMap::new();
    for r in rows {
        if !groups.contains_key(&r.id) {
            order.push(r.id.clone());
        }
        groups.entry(r.id.clone()).or_default().push(r);
    }

    // ---- 作業フォルダ ----
    let staging = data_dir().join("lawdata.new");
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|e| format!("作業フォルダを作成できません: {e}"))?;
    let result = build(&mut zip, &order, &mut groups, &staging, &report);
    let laws = match result {
        Ok(l) => l,
        Err(e) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    };

    // ---- 3. Zip をコピー ----
    report("Zipファイルを保存しています…", laws.len(), laws.len());
    drop(zip);
    if let Err(e) = fs::copy(zip_path, staging.join("laws.zip")) {
        let _ = fs::remove_dir_all(&staging);
        return Err(format!("Zipファイルをコピーできません: {e}"));
    }

    let imported_at = now_string();
    let file = LawsFile { imported_at, laws };
    let json = serde_json::to_vec(&file).map_err(|e| e.to_string())?;
    fs::write(staging.join("laws.json"), json).map_err(|e| format!("一覧を保存できません: {e}"))?;
    Ok(file)
}

/// 作業フォルダの内容で既存の法令データを置き換える（呼び出し前に既存データのファイルを閉じておくこと）
pub fn swap_in() -> Result<(), String> {
    let current = lawdata_dir();
    let staging = data_dir().join("lawdata.new");
    let old = data_dir().join("lawdata.old");
    let _ = fs::remove_dir_all(&old);
    if current.exists() {
        fs::rename(&current, &old).map_err(|e| format!("既存データを置き換えられません: {e}"))?;
    }
    if let Err(e) = fs::rename(&staging, &current) {
        // 失敗したら元に戻す
        let _ = fs::rename(&old, &current);
        return Err(format!("データを配置できません: {e}"));
    }
    let _ = fs::remove_dir_all(&old);
    Ok(())
}

/// 各 XML を読み、法令メタデータと全文テキストを作る
fn build(
    zip: &mut zip::ZipArchive<fs::File>,
    order: &[String],
    groups: &mut HashMap<String, Vec<CsvRow>>,
    staging: &std::path::Path,
    report: &dyn Fn(&str, usize, usize),
) -> Result<Vec<LawMeta>, String> {
    let text_file = fs::File::create(staging.join("fulltext.txt"))
        .map_err(|e| format!("全文データを作成できません: {e}"))?;
    let mut text_out = BufWriter::new(text_file);
    let mut offset: u64 = 0;
    let mut laws = Vec::with_capacity(order.len());
    let total = order.len();

    for (n, id) in order.iter().enumerate() {
        if n % 50 == 0 {
            report("法令データを読み込んでいます…", n, total);
        }
        let mut rows = groups.remove(id).unwrap_or_default();
        // 版は施行日（フォルダ名の日付部分）の古い順に並べる
        rows.sort_by(|a, b| date_of(&a.key).cmp(date_of(&b.key)));
        // 現行版 = 未施行でない版のうち最も新しいもの（無ければ最初の版）
        let primary = rows.iter().rposition(|r| !r.pending).unwrap_or(0);

        let xml = read_entry(zip, &rows[primary].key)?;
        let abbrev = attr_of_first(&xml, "LawTitle", "Abbrev").unwrap_or_default();
        let (main, amend) = extract_text(&xml);
        text_out.write_all(main.as_bytes()).map_err(|e| e.to_string())?;
        text_out.write_all(amend.as_bytes()).map_err(|e| e.to_string())?;

        let p = &rows[primary];
        laws.push(LawMeta {
            id: id.clone(),
            kind: p.kind.clone(),
            num: p.num.clone(),
            name: p.name.clone(),
            kana: p.kana.clone(),
            abbrev,
            old_name: p.old_name.clone(),
            promulgate: p.promulgate.clone(),
            primary,
            text_offset: offset,
            text_main_len: main.len() as u64,
            text_amend_len: amend.len() as u64,
            versions: rows
                .iter()
                .map(|r| LawVersion {
                    key: r.key.clone(),
                    enforce: r.enforce.clone(),
                    enforce_note: r.enforce_note.clone(),
                    amend_name: r.amend_name.clone(),
                    amend_num: r.amend_num.clone(),
                    pending: r.pending,
                })
                .collect(),
        });
        offset += (main.len() + amend.len()) as u64;
    }
    text_out.flush().map_err(|e| e.to_string())?;
    Ok(laws)
}

/// フォルダ名 `ID_YYYYMMDD_改正ID` から日付部分を取り出す
fn date_of(key: &str) -> &str {
    key.split('_').nth(1).unwrap_or("")
}

fn read_entry(zip: &mut zip::ZipArchive<fs::File>, key: &str) -> Result<String, String> {
    let name = format!("{key}/{key}.xml");
    let mut entry = zip
        .by_name(&name)
        .map_err(|_| format!("Zip内に {name} が見つかりません"))?;
    let mut s = String::with_capacity(entry.size() as usize);
    entry
        .read_to_string(&mut s)
        .map_err(|e| format!("{name} を読めません: {e}"))?;
    Ok(s)
}

/// all_law_list.csv を読む
fn parse_csv(buf: &[u8]) -> Result<Vec<CsvRow>, String> {
    // 先頭の BOM を除く
    let buf = buf.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(buf);
    let mut rdr = csv::ReaderBuilder::new().flexible(true).from_reader(buf);
    let headers = rdr.headers().map_err(|e| format!("CSVを読めません: {e}"))?.clone();
    // 列名で列番号を探す（列の並びが変わっても動くように）
    let col = |name: &str| -> Result<usize, String> {
        headers
            .iter()
            .position(|h| h.trim() == name)
            .ok_or_else(|| format!("CSVに「{name}」列がありません"))
    };
    let c_kind = col("法令種別")?;
    let c_num = col("法令番号")?;
    let c_name = col("法令名")?;
    let c_kana = col("法令名読み")?;
    let c_old = col("旧法令名")?;
    let c_prom = col("公布日")?;
    let c_aname = col("改正法令名")?;
    let c_anum = col("改正法令番号")?;
    let c_enf = col("施行日")?;
    let c_note = col("施行日備考")?;
    let c_id = col("法令ID")?;
    let c_url = col("本文URL")?;
    let c_pending = col("未施行")?;

    let mut rows = Vec::new();
    for rec in rdr.records() {
        let rec = rec.map_err(|e| format!("CSVを読めません: {e}"))?;
        let get = |i: usize| rec.get(i).unwrap_or("").trim().to_string();
        // 本文URL …/law/{法令ID}/{施行日}_{改正法令ID} → Zip 内フォルダ名 {法令ID}_{施行日}_{改正法令ID}
        let url = get(c_url);
        let parts: Vec<&str> = url.trim_end_matches('/').rsplit('/').take(2).collect();
        if parts.len() < 2 {
            continue;
        }
        rows.push(CsvRow {
            kind: get(c_kind),
            num: get(c_num),
            name: get(c_name),
            kana: get(c_kana),
            old_name: get(c_old),
            promulgate: get(c_prom),
            amend_name: get(c_aname),
            amend_num: get(c_anum),
            enforce: get(c_enf),
            enforce_note: get(c_note),
            id: get(c_id),
            key: format!("{}_{}", parts[1], parts[0]),
            pending: !get(c_pending).is_empty(),
        });
    }
    if rows.is_empty() {
        return Err("CSVに法令がありません".into());
    }
    Ok(rows)
}

/// 最初に現れる要素 `tag` の属性 `attr` の値を返す
fn attr_of_first(xml: &str, tag: &str, attr: &str) -> Option<String> {
    let start = xml.find(&format!("<{tag}"))?;
    let end = start + xml[start..].find('>')?;
    let head = &xml[start..end];
    let key = format!("{attr}=\"");
    let a = head.find(&key)? + key.len();
    let b = a + head[a..].find('"')?;
    Some(decode_entities(&head[a..b]))
}

/// 法令 XML からタグを除いたテキストを作る。
/// 戻り値は（本則・原始附則・別表など, 改正附則）。目次（TOC）とルビの読み（Rt）は含めない。
/// 見出しや段落の終わりで改行するので、正規表現の `.` は段落をまたがない。
pub fn extract_text(xml: &str) -> (String, String) {
    let mut main = String::with_capacity(xml.len() / 2);
    let mut amend = String::new();
    let mut in_amend = false;
    let mut skip_depth = 0usize; // TOC / Rt の内側にいる間は 1 以上
    let mut pos = 0usize;

    while let Some(lt_rel) = xml[pos..].find('<') {
        let lt = pos + lt_rel;
        // タグの前のテキスト
        let text = xml[pos..lt].trim_matches(|c| c == ' ' || c == '\n' || c == '\r' || c == '\t');
        if !text.is_empty() && skip_depth == 0 {
            let out = if in_amend { &mut amend } else { &mut main };
            out.push_str(&decode_entities(text));
        }
        let Some(gt_rel) = xml[lt..].find('>') else { break };
        let gt = lt + gt_rel;
        let tag = &xml[lt + 1..gt];
        pos = gt + 1;
        if tag.starts_with('?') || tag.starts_with('!') {
            continue;
        }
        let closing = tag.starts_with('/');
        let self_closing = tag.ends_with('/');
        let name = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");

        if name == "TOC" || name == "Rt" {
            if self_closing {
                continue;
            }
            if closing {
                skip_depth = skip_depth.saturating_sub(1);
            } else {
                skip_depth += 1;
            }
            continue;
        }
        if name == "SupplProvision" && !self_closing {
            if closing {
                // 改正附則の終わり
                if in_amend {
                    push_sep(&mut amend, '\n');
                }
                in_amend = false;
            } else {
                in_amend = tag.contains("AmendLawNum=");
            }
            continue;
        }
        if !closing || skip_depth > 0 {
            continue;
        }
        let out = if in_amend { &mut amend } else { &mut main };
        match name {
            // 文中の要素：区切らない
            "Ruby" | "Sup" | "Sub" | "Line" | "Sentence" => {}
            // 番号や欄の後は全角スペースで区切る（例:「第一条　この法律は…」）
            "ArticleTitle" | "ParagraphNum" | "ItemTitle" | "Column" | "TableColumn" => {
                push_sep(out, '\u{3000}')
            }
            n if n.starts_with("Subitem") && n.ends_with("Title") => push_sep(out, '\u{3000}'),
            // それ以外（見出し・段落など）の終わりは改行
            _ => push_sep(out, '\n'),
        }
    }
    if !main.ends_with('\n') && !main.is_empty() {
        main.push('\n');
    }
    if !amend.ends_with('\n') && !amend.is_empty() {
        amend.push('\n');
    }
    (main, amend)
}

/// 区切り文字を追加する（直前が既に区切りなら追加しない）
fn push_sep(s: &mut String, c: char) {
    match s.chars().last() {
        None | Some('\n') => {}
        Some('\u{3000}') if c == '\u{3000}' => {}
        Some('\u{3000}') => {
            s.pop();
            s.push(c);
        }
        _ => s.push(c),
    }
}

/// XML の文字参照（&amp; など）を元の文字に戻す
pub fn decode_entities(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i..];
        let Some(semi) = after.find(';') else {
            out.push_str(after);
            return out;
        };
        let ent = &after[1..semi];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ if ent.starts_with("#x") => u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32),
            _ if ent.starts_with('#') => ent[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &after[semi + 1..];
            }
            None => {
                out.push('&');
                rest = &after[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// 現在日時（ローカル時刻の代わりに UTC から日本時間を計算。外部ライブラリを増やさないため）
fn now_string() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
        + 9 * 3600;
    let days = (secs / 86400) as i64;
    let (y, m, d) = civil_from_days(days);
    let t = secs % 86400;
    format!("{y}-{m:02}-{d:02} {:02}:{:02}", t / 3600, (t % 3600) / 60)
}

/// 1970-01-01 からの日数を年月日に変換（Howard Hinnant のアルゴリズム）
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_text() {
        let xml = r#"<?xml version="1.0"?><Law><LawBody><LawTitle Abbrev="略">テスト法</LawTitle>
<TOC><TOCLabel>目次</TOCLabel></TOC>
<MainProvision><Article Num="1"><ArticleCaption>（目的）</ArticleCaption><ArticleTitle>第一条</ArticleTitle>
<Paragraph Num="1"><ParagraphNum/><ParagraphSentence><Sentence>この<Ruby>法<Rt>ほう</Rt></Ruby>律は&amp;。</Sentence></ParagraphSentence>
<Item Num="1"><ItemTitle>一</ItemTitle><ItemSentence><Sentence>号です。</Sentence></ItemSentence></Item></Paragraph></Article></MainProvision>
<SupplProvision><SupplProvisionLabel>附　則</SupplProvisionLabel></SupplProvision>
<SupplProvision AmendLawNum="x"><SupplProvisionLabel>附　則</SupplProvisionLabel><Paragraph><ParagraphSentence><Sentence>改正。</Sentence></ParagraphSentence></Paragraph></SupplProvision>
</LawBody></Law>"#;
        let (main, amend) = extract_text(xml);
        assert_eq!(main, "テスト法\n（目的）\n第一条　この法律は&。\n一　号です。\n附　則\n");
        assert_eq!(amend, "附　則\n改正。\n");
        assert_eq!(attr_of_first(xml, "LawTitle", "Abbrev").as_deref(), Some("略"));
    }

    #[test]
    fn date() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20000), (2024, 10, 4));
    }
}
