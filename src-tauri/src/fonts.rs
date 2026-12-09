//! 端末にインストールされている日本語フォントの一覧を取得する（設定画面の「表示フォント」用）。
//!
//! Windows の DirectWrite でフォントファミリーを列挙し、ひらがな・カタカナ・漢字を表示できるものだけを残す。

use serde::Serialize;
use windows::core::{w, PCWSTR};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection, IDWriteLocalizedStrings,
    DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL,
    DWRITE_FONT_WEIGHT_NORMAL,
};

#[derive(Serialize)]
pub struct FontInfo {
    /// CSS の font-family に指定する名前（英語名）
    pub family: String,
    /// 画面に表示する名前（日本語名があれば日本語名）
    pub label: String,
}

/// 日本語を表示できるフォントの一覧（表示名の順）
pub fn japanese_fonts() -> Result<Vec<FontInfo>, String> {
    list().map_err(|e| format!("フォントの一覧を取得できません: {e}"))
}

fn list() -> windows::core::Result<Vec<FontInfo>> {
    // SAFETY: DirectWrite の COM API を、ドキュメントどおりの引数で呼び出している。
    unsafe {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
        let mut collection: Option<IDWriteFontCollection> = None;
        factory.GetSystemFontCollection(&mut collection, false)?;
        let Some(collection) = collection else { return Ok(Vec::new()) };

        let mut fonts = Vec::new();
        for i in 0..collection.GetFontFamilyCount() {
            let family = collection.GetFontFamily(i)?;
            let font = family.GetFirstMatchingFont(
                DWRITE_FONT_WEIGHT_NORMAL,
                DWRITE_FONT_STRETCH_NORMAL,
                DWRITE_FONT_STYLE_NORMAL,
            )?;
            // 「あ」「ア」「漢」を表示できること
            let has_kana = ['あ', 'ア', '漢']
                .iter()
                .all(|c| font.HasCharacter(*c as u32).map(|b| b.as_bool()).unwrap_or(false));
            if !has_kana {
                continue;
            }
            // 中国語・韓国語用フォントもかなを含むので、フォント自身が「日本語（JIS）対応」と
            // 宣言しているもの（OS/2 テーブルのコードページ bit 17）に限る
            let face = font.CreateFontFace()?;
            if codepages(&face).map(|cp| cp & (1 << 17) == 0).unwrap_or(true) {
                continue;
            }
            let names = family.GetFamilyNames()?;
            let en = localized(&names, w!("en-us")).or_else(|| first(&names));
            let Some(en) = en else { continue };
            // 日本語も宣言している中国語・韓国語版（例: Noto Sans SC）を除く
            if ["SC", "TC", "HK", "KR"].iter().any(|s| en.ends_with(&format!(" {s}"))) {
                continue;
            }
            let label = localized(&names, w!("ja-jp")).unwrap_or_else(|| en.clone());
            fonts.push(FontInfo { family: en, label });
        }
        fonts.sort_by(|a, b| a.label.cmp(&b.label));
        fonts.dedup_by(|a, b| a.family == b.family);
        Ok(fonts)
    }
}

/// フォントの OS/2 テーブルにある対応コードページ（ulCodePageRange1）。読めなければ None
unsafe fn codepages(face: &windows::Win32::Graphics::DirectWrite::IDWriteFontFace) -> Option<u32> {
    let tag = u32::from_le_bytes(*b"OS/2");
    let mut data: *mut core::ffi::c_void = std::ptr::null_mut();
    let mut size = 0u32;
    let mut context: *mut core::ffi::c_void = std::ptr::null_mut();
    let mut exists = windows::core::BOOL::default();
    face.TryGetFontTable(tag, &mut data as *mut _ as *mut *mut core::ffi::c_void, &mut size, &mut context, &mut exists).ok()?;
    let result = if exists.as_bool() && size >= 82 && !data.is_null() {
        let bytes = std::slice::from_raw_parts(data as *const u8, size as usize);
        Some(u32::from_be_bytes([bytes[78], bytes[79], bytes[80], bytes[81]]))
    } else {
        None
    };
    if exists.as_bool() {
        face.ReleaseFontTable(context);
    }
    result
}

/// 指定した言語の名前を取り出す
unsafe fn localized(names: &IDWriteLocalizedStrings, locale: PCWSTR) -> Option<String> {
    let mut index = 0u32;
    let mut exists = windows::core::BOOL::default();
    names.FindLocaleName(locale, &mut index, &mut exists).ok()?;
    if !exists.as_bool() {
        return None;
    }
    string_at(names, index)
}

/// 最初の名前を取り出す
unsafe fn first(names: &IDWriteLocalizedStrings) -> Option<String> {
    if names.GetCount() == 0 {
        return None;
    }
    string_at(names, 0)
}

unsafe fn string_at(names: &IDWriteLocalizedStrings, index: u32) -> Option<String> {
    let len = names.GetStringLength(index).ok()? as usize;
    let mut buf = vec![0u16; len + 1];
    names.GetString(index, &mut buf).ok()?;
    Some(String::from_utf16_lossy(&buf[..len]))
}

#[cfg(test)]
mod tests {
    #[test]
    fn lists_japanese_fonts() {
        let fonts = super::japanese_fonts().unwrap();
        // Windows 11 には日本語フォントが必ず入っている
        assert!(fonts.iter().any(|f| f.family == "Yu Gothic" || f.family == "Meiryo"));
        for f in &fonts {
            println!("{} / {}", f.family, f.label);
        }
    }
}
