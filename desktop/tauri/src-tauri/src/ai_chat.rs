// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

//! Second window for the AI chat route (`#/ai-chat`).

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const AI_CHAT_LABEL: &str = "ai-chat";

/// Opens or focuses the AI chat webview window.
pub fn open_ai_chat_window(app: &AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(AI_CHAT_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.maximize();
        let _ = existing.set_focus();
        return Ok(());
    }

    let window =
        WebviewWindowBuilder::new(app, AI_CHAT_LABEL, WebviewUrl::App("index.html".into()))
            .title("OpenTrading — AI Chat")
            .inner_size(1280.0, 800.0)
            .resizable(true)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;

    let _ = window.eval(
        r#"(function(){function go(){if(location.hash!=='#/ai-chat'){location.hash='#/ai-chat';}}go();setTimeout(go,0);setTimeout(go,50);setTimeout(go,250);})();"#,
    );

    let _ = window.show();
    let _ = window.maximize();
    let _ = window.set_focus();
    Ok(())
}

/// Tauri command: open the AI chat window from the renderer.
#[tauri::command]
pub fn open_ai_chat_window_cmd(app: AppHandle) -> Result<(), String> {
    open_ai_chat_window(&app)
}
