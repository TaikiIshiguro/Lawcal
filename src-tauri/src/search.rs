//! 法令の検索（法令名検索・本文全文検索）。
//!
//! - 検索語はスペース（半角・全角）で区切ると AND 検索になる。
//! - 各検索語は正規表現として扱う（Rust の regex 構文）。
//! - 本文検索は fulltext.txt を複数スレッドで並列に走査する。

use crate::storage::{LawIndex, LawMeta};
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};

/// 画面から受け取る検索条件
#[derive(Deserialize)]
pub struct SearchQuery {
    pub text: String,
    /// "title"（法令名）または "body"（本文）
    pub target: String,
    /// 対象とする法令種別（空なら全種別）
    pub kinds: Vec<String>,
    /// 本文検索で改正附則も対象にするか
    pub include_amend: bool,
}

/// 一致箇所の抜粋（前・一致部分・後）
#[derive(Serialize)]
pub struct Snippet {
    pub before: String,
    pub hit: String,
    pub after: String,
}

/// 検索結果の1件
#[derive(Serialize)]
pub struct SearchHit {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub num: String,
    pub abbrev: String,
    /// 本文検索での一致件数（最初の検索語について）
    pub count: usize,
    pub snippets: Vec<Snippet>,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    /// 該当件数（表示上限を超えた分も含む）
    pub total: usize,
    pub elapsed_ms: u64,
}

/// 表示する結果の上限
const MAX_HITS: usize = 2000;
/// 1法令あたりの抜粋数
const MAX_SNIPPETS: usize = 3;
/// 抜粋の前後の文字数
const CONTEXT_CHARS: usize = 40;

/// 法令種別の並び順（e-Gov 法令検索と同じ順）
fn kind_order(kind: &str) -> usize {
    ["憲法", "法律", "政令", "勅令", "府省令", "規則"]
        .iter()
        .position(|k| *k == kind)
        .unwrap_or(99)
}

/// 検索語を正規表現に変換する
fn build_regexes(text: &str) -> Result<Vec<Regex>, String> {
    let terms: Vec<&str> = text
        .split(|c: char| c == ' ' || c == '\u{3000}')
        .filter(|t| !t.is_empty())
        .collect();
    if terms.is_empty() {
        return Err("検索語を入力してください".into());
    }
    terms
        .iter()
        .map(|t| Regex::new(t).map_err(|e| format!("正規表現が正しくありません（{t}）: {e}")))
        .collect()
}

pub fn search(index: &LawIndex, q: &SearchQuery) -> Result<SearchResult, String> {
    let started = std::time::Instant::now();
    let regexes = build_regexes(&q.text)?;
    let kind_ok = |l: &LawMeta| q.kinds.is_empty() || q.kinds.iter().any(|k| *k == l.kind);

    let mut hits: Vec<(usize, SearchHit)> = if q.target == "title" {
        // 法令名・略称・読み・旧法令名・法令番号のいずれかに各検索語が一致すればよい
        index
            .laws
            .iter()
            .enumerate()
            .filter(|(_, l)| kind_ok(l))
            .filter(|(_, l)| {
                let fields = [&l.name, &l.abbrev, &l.kana, &l.old_name, &l.num];
                regexes.iter().all(|r| fields.iter().any(|f| r.is_match(f)))
            })
            .map(|(i, l)| (i, hit_of(l, 0, Vec::new())))
            .collect()
    } else {
        let text: &[u8] = &index.text;
        index
            .laws
            .par_iter()
            .enumerate()
            .filter(|(_, l)| kind_ok(l))
            .filter_map(|(i, l)| {
                let start = l.text_offset as usize;
                let len = l.text_main_len + if q.include_amend { l.text_amend_len } else { 0 };
                let end = (start + len as usize).min(text.len());
                let body = std::str::from_utf8(text.get(start..end)?).ok()?;
                if !regexes.iter().all(|r| r.is_match(body)) {
                    return None;
                }
                // 最初の検索語について一致件数と抜粋を作る
                let mut count = 0;
                let mut snippets = Vec::new();
                for m in regexes[0].find_iter(body) {
                    if m.start() == m.end() {
                        continue; // 空文字に一致するパターンは数えない
                    }
                    count += 1;
                    if snippets.len() < MAX_SNIPPETS {
                        snippets.push(snippet(body, m.start(), m.end()));
                    }
                }
                Some((i, hit_of(l, count, snippets)))
            })
            .collect()
    };

    // 法令種別 → 法令ID（≒ 公布年代順）で並べる
    hits.sort_by(|(ia, a), (ib, b)| {
        kind_order(&a.kind)
            .cmp(&kind_order(&b.kind))
            .then_with(|| index.laws[*ia].id.cmp(&index.laws[*ib].id))
    });
    let total = hits.len();
    hits.truncate(MAX_HITS);
    Ok(SearchResult {
        hits: hits.into_iter().map(|(_, h)| h).collect(),
        total,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn hit_of(l: &LawMeta, count: usize, snippets: Vec<Snippet>) -> SearchHit {
    SearchHit {
        id: l.id.clone(),
        name: l.name.clone(),
        kind: l.kind.clone(),
        num: l.num.clone(),
        abbrev: l.abbrev.clone(),
        count,
        snippets,
    }
}

/// 一致箇所の前後を切り出す（改行は空白に置き換える）
fn snippet(body: &str, start: usize, end: usize) -> Snippet {
    let before: String = body[..start].chars().rev().take(CONTEXT_CHARS).collect::<Vec<_>>().into_iter().rev().collect();
    let after: String = body[end..].chars().take(CONTEXT_CHARS).collect();
    let hit: String = body[start..end].chars().take(200).collect();
    let clean = |s: String| s.replace('\n', " ");
    Snippet { before: clean(before), hit: clean(hit), after: clean(after) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_terms_on_both_spaces() {
        let r = build_regexes("民法　第[一二]条 a").unwrap();
        assert_eq!(r.len(), 3);
        assert!(build_regexes("  ").is_err());
        assert!(build_regexes("(").is_err());
    }

    #[test]
    fn snippet_respects_char_boundaries() {
        let s = snippet("あいうえお\nかきくけこ", 6, 9);
        assert_eq!(s.before, "あい");
        assert_eq!(s.hit, "う");
        assert_eq!(s.after, "えお かきくけこ");
    }
}
