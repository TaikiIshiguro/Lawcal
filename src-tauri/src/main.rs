// リリースビルドではコンソールウィンドウを表示しない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // 画面表示に必要な WebView2 Runtime が無ければ、案内を表示して終了する
    if !webview2_installed() {
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title("Lawcal")
            .set_description(
                "Microsoft Edge WebView2 Runtime が見つからないため、Lawcal を起動できません。\n\n\
                 対処方法：\n\
                 Microsoft の「WebView2 Runtime」配布ページから「エバーグリーン スタンドアロン インストーラー」を入手してインストールし、\
                 再度 Lawcal を起動してください。\n\
                 （インターネットに接続できない端末では、別の端末で入手したインストーラーをお使いください。）",
            )
            .show();
        std::process::exit(1);
    }
    lawcal_lib::run()
}

/// WebView2 Runtime がインストールされているか（Microsoft 推奨の API で確認する）
fn webview2_installed() -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::GetAvailableCoreWebView2BrowserVersionString;
    let mut version = windows_core::PWSTR::null();
    // SAFETY: 出力用ポインタを渡すだけ。取得した文字列は take_pwstr で解放する。
    let ok = unsafe { GetAvailableCoreWebView2BrowserVersionString(windows_core::PCWSTR::null(), &mut version) }.is_ok();
    let v = webview2_com::take_pwstr(version);
    ok && !v.is_empty()
}
