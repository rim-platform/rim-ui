mod account_lock;
#[cfg(test)]
mod acl_tests;
mod agent_bridge;
mod agent_installer;
mod agent_proxy;
mod agent_runner;
mod app_identity;
mod cloud_agents;
mod desktop_shell;
mod e2ee;
mod history_archive;
pub(crate) mod host_env;
mod identity_backup;
mod key_identity;
mod keybind_profile;
mod logging;
mod main_frame_ipc;
mod message_cache;
mod offline_session;
mod outbound;
mod plugin_host;
mod relay;
mod secret_store;
mod single_instance;
mod small_windows;
mod updater;

use std::sync::Arc;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    // Before anything reads the identifier, so data directories and the single-instance id follow it.
    context.config_mut().identifier = app_identity::identifier().to_string();
    let (updater_config, updater_warning) = updater::UpdaterConfig::bundled();
    // First, so a second copy exits before any other plugin or the setup below runs.
    let builder = updater::register(
        tauri::Builder::default().plugin(single_instance::plugin(&context.config().identifier)),
        &mut context,
        updater_config.as_ref(),
    );
    builder
        // Tauri's IPC set-up, kept out of plugin frames on Windows, where Tauri runs it in
        // every frame.
        .invoke_system(main_frame_ipc::script())
        // Early, so the other plugins' and the app's start-up messages reach the log file.
        .plugin(logging::plugin())
        .manage(updater::UpdaterStatus::of(updater_config.as_ref()))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // Native dialogs — used Rust-side only (the history archive folder picker).
        // No `dialog:*` permission is granted to the renderer.
        .plugin(tauri_plugin_dialog::init())
        // The rim-plugin:// scheme serves the frame shell every plugin frame and
        // panel frame loads, at rim-plugin://shell/v1/; see plugin_protocol.rs.
        .register_asynchronous_uri_scheme_protocol("rim-plugin", |_app, request, responder| {
            let uri = request.uri().to_string();
            let path = uri.strip_prefix("rim-plugin://").unwrap_or(&uri);
            responder.respond(plugin_host::plugin_protocol::respond(path));
        })
        .setup(move |app| {
            // The log plugin installed its logger while plugins were initialized, before this hook.
            if let Some(warning) = updater_warning {
                warning.emit();
            }
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let vault = Arc::new(secret_store::SecretVault::open(&app_data_dir));
            let account_lock = account_lock::init(vault.clone());
            let key_identity = key_identity::init(vault.clone(), account_lock.clone());
            let plugin_state =
                plugin_host::init(&app_data_dir, vault.clone(), account_lock.clone());
            plugin_host::forward_to_ui(app.handle().clone(), &plugin_state);
            app.manage(plugin_state);

            app.manage(message_cache::init(
                &app_data_dir,
                vault.clone(),
                account_lock.clone(),
                key_identity.clone(),
            ));
            app.manage(history_archive::init(&app_data_dir, vault.clone()));
            app.manage(offline_session::init(vault.clone()));
            app.manage(key_identity);
            app.manage(account_lock);
            app.manage(e2ee::attachment_state());
            app.manage(relay::direct::DirectState::default());
            app.manage(relay::home::HomeState::new(vault.clone()));
            app.manage(relay::pow::PowState::default());
            app.manage(vault);
            desktop_shell::setup(app.handle());
            agent_bridge::setup(app.handle());
            agent_runner::setup(app.handle());
            agent_installer::setup(app.handle());
            // Last: the page calls commands as soon as it loads, and they need the state above.
            small_windows::create_main(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != desktop_shell::MAIN_WINDOW {
                return;
            }
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    desktop_shell::on_close_requested(window, api);
                }
                // The app ends with its main window, whatever small windows are open.
                tauri::WindowEvent::Destroyed => {
                    small_windows::close_all(window.app_handle());
                    window.app_handle().exit(0);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            plugin_host::commands::plugin_list,
            plugin_host::commands::plugin_install,
            plugin_host::commands::plugin_enable,
            plugin_host::commands::plugin_disable,
            plugin_host::commands::plugin_uninstall,
            plugin_host::commands::plugin_approve_capabilities,
            plugin_host::commands::plugin_revoke_capability,
            plugin_host::commands::plugin_approve_ai_commands,
            plugin_host::commands::plugin_revoke_ai_consent,
            plugin_host::commands::plugin_run_ai_command,
            plugin_host::commands::plugin_run_outside_agent_command,
            plugin_host::commands::plugin_check_outside_agent_command,
            plugin_host::commands::plugin_execute_command,
            plugin_host::commands::plugin_suggested_keybinds,
            plugin_host::commands::plugin_install_from_git,
            plugin_host::commands::plugin_pick_folder,
            plugin_host::commands::plugin_install_from_local,
            plugin_host::commands::plugin_trust_fingerprint,
            plugin_host::commands::plugin_update,
            plugin_host::commands::plugin_panel_state,
            plugin_host::commands::plugin_relay_ui_event,
            plugin_host::commands::plugin_set_principal,
            plugin_host::commands::plugin_install_bundle,
            plugin_host::bundle_fetch::plugin_fetch_bundle,
            plugin_host::commands::plugin_web_files,
            plugin_host::commands::plugin_panel_files,
            plugin_host::commands::plugin_set_starting,
            plugin_host::commands::plugin_storage_get,
            plugin_host::commands::plugin_storage_set,
            plugin_host::commands::plugin_settings_get,
            plugin_host::commands::plugin_settings_save,
            plugin_host::commands::plugin_settings_reset,
            plugin_host::commands::plugin_web_settings,
            plugin_host::commands::plugin_principal_mappings,
            plugin_host::commands::plugin_check_ai_consent,
            plugin_host::commands::plugin_chat_respond,
            plugin_host::commands::plugin_record_encrypted_reads,
            plugin_host::commands::plugin_grant_commands,
            plugin_host::commands::plugin_revoke_command,
            plugin_host::commands::plugin_record_command_run,
            plugin_host::registry::plugin_signing_source,
            plugin_host::registry::plugin_pick_signing_bundle,
            plugin_host::registry::plugin_export_signature,
            plugin_host::registry::plugin_install_registry_git,
            plugin_host::registry::plugin_detach_registry,
            agent_proxy::agent_chat_completion,
            agent_proxy::agent_validate_credentials,
            agent_proxy::agent_validate_provided_key,
            agent_proxy::agent_list_models,
            agent_proxy::set_provider_key,
            agent_proxy::clear_provider_key,
            agent_proxy::is_provider_key_configured,
            message_cache::commands::message_cache_remove_account,
            message_cache::commands::message_cache_track,
            message_cache::commands::message_cache_sync_begin,
            message_cache::commands::message_cache_sync_apply,
            message_cache::commands::message_cache_timeline,
            message_cache::commands::message_cache_search,
            message_cache::commands::message_cache_thread,
            message_cache::commands::message_cache_message,
            message_cache::commands::message_cache_plugin_messages,
            message_cache::commands::message_cache_plugin_message,
            message_cache::commands::message_cache_plugin_search,
            e2ee::commands::e2ee_status,
            e2ee::commands::e2ee_ensure_identity,
            e2ee::commands::e2ee_key_packages,
            e2ee::commands::e2ee_create_group,
            e2ee::commands::e2ee_commit,
            e2ee::commands::e2ee_settle_commit,
            e2ee::commands::e2ee_process_commits,
            e2ee::commands::e2ee_join,
            e2ee::commands::e2ee_verify,
            e2ee::commands::e2ee_readd_request,
            e2ee::commands::e2ee_readd_check,
            e2ee::commands::e2ee_encrypt_message,
            e2ee::commands::e2ee_reencrypt_message,
            e2ee::commands::e2ee_settle_message,
            e2ee::commands::e2ee_forget,
            e2ee::commands::e2ee_pin,
            e2ee::attachment::e2ee_attachment_encrypt,
            e2ee::attachment::e2ee_attachment_decrypt,
            e2ee::attachment::e2ee_reported_attachment_decrypt,
            e2ee::link_preview::e2ee_link_preview,
            history_archive::commands::history_archive_pick_folder,
            history_archive::commands::history_archive_inspect_folder,
            history_archive::commands::history_archive_status,
            history_archive::commands::history_archive_cloud_services,
            history_archive::commands::history_archive_cloud_authorize,
            history_archive::commands::history_archive_cloud_cancel,
            history_archive::commands::history_archive_cloud_discard,
            history_archive::commands::history_archive_endpoint_check,
            history_archive::commands::history_archive_s3_check,
            history_archive::commands::history_archive_devices,
            history_archive::commands::history_archive_connect,
            history_archive::commands::history_archive_unlock,
            history_archive::commands::history_archive_disconnect,
            history_archive::commands::history_archive_export,
            history_archive::commands::history_archive_restore,
            identity_backup::commands::identity_backup_sync,
            identity_backup::commands::identity_backup_enable,
            identity_backup::commands::identity_backup_take_over,
            identity_backup::commands::identity_backup_can_unlock_archive,
            identity_backup::commands::identity_backup_unlock_archive,
            message_cache::commands::message_cache_snapshot_put,
            message_cache::commands::message_cache_snapshot_get,
            offline_session::offline_session_load,
            offline_session::offline_session_save,
            keybind_profile::keybind_profile_save,
            keybind_profile::keybind_profile_open,
            key_identity::commands::key_identity_accounts,
            key_identity::commands::key_identity_default_device_name,
            key_identity::commands::key_identity_begin_enrollment,
            key_identity::commands::key_identity_sign_signup,
            key_identity::commands::key_identity_remove_draft_keys,
            key_identity::commands::key_identity_restore_draft_keys,
            key_identity::commands::key_identity_forget_unconfirmed,
            key_identity::commands::key_identity_discard_enrollment,
            key_identity::commands::key_identity_recovery_kit,
            key_identity::commands::key_identity_confirm_recovery_kit,
            key_identity::commands::key_identity_settle,
            key_identity::commands::key_identity_sign_login,
            key_identity::commands::key_identity_sign_device_request,
            key_identity::commands::key_identity_sign_delegation,
            key_identity::commands::key_identity_sign_login_for_server,
            relay::commands::relay_verify_discovery,
            relay::commands::relay_replay_server_log,
            relay::commands::relay_host_response_key_seq,
            relay::commands::relay_verify_host_response,
            relay::commands::relay_read_host_event,
            relay::commands::relay_verify_card,
            relay::commands::relay_revocation_ack_key_seq,
            relay::commands::relay_verify_revocation_ack,
            relay::direct::relay_direct_discovery,
            relay::direct::relay_direct_open,
            relay::direct::relay_direct_close,
            relay::direct::relay_direct_graphql,
            relay::direct::relay_direct_socket_open,
            relay::direct::relay_direct_socket_send,
            relay::direct::relay_direct_socket_close,
            relay::home::home_open,
            relay::home::home_fetch,
            relay::home::home_socket_open,
            relay::home::home_socket_send,
            relay::home::home_socket_close,
            relay::home::home_clear,
            relay::pow::relay_solve_pow,
            relay::pow::relay_cancel_pow,
            key_identity::commands::key_identity_sync_log,
            key_identity::commands::key_identity_sign_revocation,
            key_identity::commands::key_identity_begin_rotation,
            key_identity::commands::key_identity_sign_profile_card,
            key_identity::commands::key_identity_sign_plugin_manifest,
            key_identity::commands::key_identity_verify_plugin_manifest,
            key_identity::commands::key_identity_begin_recovery,
            key_identity::commands::key_identity_discard_recovery,
            key_identity::commands::key_identity_sign_password_reset,
            key_identity::commands::key_identity_forget,
            key_identity::commands::key_identity_link_begin,
            key_identity::commands::key_identity_link_review_offer,
            key_identity::commands::key_identity_link_confirm,
            key_identity::commands::key_identity_link_pending,
            key_identity::commands::key_identity_link_resume,
            key_identity::commands::key_identity_link_end,
            key_identity::commands::key_identity_link_offer,
            key_identity::commands::key_identity_link_open_answer,
            key_identity::commands::key_identity_link_accept,
            account_lock::commands::opaque_registration_start,
            account_lock::commands::opaque_registration_finish,
            account_lock::commands::opaque_login_start,
            account_lock::commands::opaque_login_finish,
            account_lock::commands::account_unlock_after_login,
            account_lock::commands::account_unlock_after_signup,
            account_lock::commands::account_unlock_kept,
            account_lock::commands::account_is_kept,
            account_lock::commands::account_unlock_with_recovery,
            account_lock::commands::account_lock,
            account_lock::commands::account_forget_keep,
            account_lock::commands::account_password_rewrap,
            account_lock::commands::account_password_commit,
            account_lock::commands::account_add_recovery_wrap,
            updater::updater_status,
            desktop_shell::desktop_close_action,
            desktop_shell::desktop_set_close_action,
            desktop_shell::desktop_close_ack,
            desktop_shell::desktop_close_choose,
            desktop_shell::desktop_quit,
            desktop_shell::desktop_tray_available,
            desktop_shell::desktop_set_tray_state,
            desktop_shell::desktop_tray_shown,
            desktop_shell::desktop_show_window,
            desktop_shell::desktop_start_at_login,
            desktop_shell::desktop_set_start_at_login,
            agent_bridge::agent_bridge_status,
            agent_bridge::agent_bridge_set_enabled,
            agent_bridge::agent_bridge_ack,
            agent_bridge::agent_bridge_answer,
            agent_runner::agent_runner_start,
            agent_runner::agent_runner_send,
            agent_runner::agent_runner_stop,
            agent_runner::agent_runner_find,
            agent_runner::agent_runner_list,
            agent_runner::agent_runner_allow,
            agent_runner::agent_runner_forget,
            agent_runner::agent_runner_allowed,
            agent_runner::agent_runner_open_terminal,
            agent_runner::agent_runner_pick_folder,
            agent_runner::agent_runner_make_worker_folder,
            agent_runner::agent_runner_project_repos,
            agent_runner::agent_runner_worker_changes,
            agent_runner::agent_runner_clean_worker,
            agent_runner::agent_runner_open_worker_folder,
            agent_runner::claude_code_rim_servers,
            agent_runner::claude_code_probe,
            agent_runner::claude_code_add_rim,
            agent_runner::claude_code_rim_entry_is,
            agent_runner::claude_code_remove_rim,
            agent_installer::agent_installer_catalog,
            agent_installer::agent_installer_install,
            agent_installer::agent_installer_remove,
            cloud_agents::cloud_agent_github_status,
            cloud_agents::cloud_agent_github_connect,
            cloud_agents::cloud_agent_github_check,
            cloud_agents::cloud_agent_github_disconnect,
            cloud_agents::cloud_agent_github_start,
            cloud_agents::cloud_agent_github_task,
            cloud_agents::cloud_agent_claude_routines,
            cloud_agents::cloud_agent_claude_save_routine,
            cloud_agents::cloud_agent_claude_remove_routine,
            cloud_agents::cloud_agent_claude_fire,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            // `run` ends the process without running destructors, so plugin processes and
            // agent runs are stopped here or they outlive the app. Hiding the window to the
            // tray is no exit, so both keep running then.
            if let tauri::RunEvent::Exit = event {
                log::info!("the app is exiting: stopping plugin processes and agent runs");
                let plugins = app.try_state::<plugin_host::PluginHostState>();
                let runner = app.try_state::<agent_runner::AgentRunner>();
                tauri::async_runtime::block_on(async {
                    let plugins = async {
                        if let Some(state) = &plugins {
                            plugin_host::runtime::stop_all(state).await;
                        }
                    };
                    let runs = async {
                        if let Some(runner) = &runner {
                            runner.stop_all().await;
                        }
                    };
                    tokio::join!(plugins, runs);
                });
            }
        });
}
