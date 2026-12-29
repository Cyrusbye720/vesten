use futures_util::future::join_all;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use vesten_core::api::{ApiClient, NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE};
use vesten_core::crypto::{
    decrypt_blob, decrypt_profile, unwrap_key_for, wrap_key_for, CipherEnvelope, KeyRing,
};
use vesten_core::error::{sanitize_http_message, sanitize_network_error};
use vesten_core::helpers::{
    decrypt_chat_payload, decrypt_comment_text, decrypt_crew_meta, decrypt_moment_content,
    decrypt_plan, decrypt_reaction, decrypt_rsvp, decrypt_warm_emoji,
};
use vesten_core::types::{AuthResult, RawMessage, RawMoment};

use crate::models::{
    CommentVm, ConvMemberVm, ConversationVm, FriendVm, MessageVm, MomentAttVm, MomentVm, PlanVm,
    ReactionVm, SecurityEventVm, SecuritySnapshot, SessionVm, Snapshot, ThreadLoadResult, WarmVm,
};
use crate::time_util;

#[derive(Debug, Deserialize)]
struct LoginApiErrorEnvelope {
    error: Option<LoginApiErrorInner>,
}

#[derive(Debug, Deserialize)]
struct LoginApiErrorInner {
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LoginResponsePayload {
    user: vesten_core::types::SessionUser,
    #[serde(rename = "keyBackup")]
    key_backup: Option<String>,
    #[serde(rename = "kdfSalt")]
    kdf_salt: Option<String>,
    token: Option<String>,
    #[serde(rename = "clientIp")]
    client_ip: Option<String>,
}

pub async fn login_with_ip_hint(
    origin: &str,
    handle: &str,
    auth_key: &str,
    previous_ip: Option<String>,
) -> Result<(AuthResult, Option<String>), String> {
    let client = reqwest::Client::builder()
        .user_agent(format!("Vesten-Native/{}", crate::updater::DESKTOP_VERSION))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| sanitize_network_error(&e))?;
    let mut payload = serde_json::json!({
        "handle": handle,
        "authKey": auth_key,
    });
    if let Some(prev) = previous_ip.filter(|s| !s.trim().is_empty()) {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("previousIp".to_string(), serde_json::json!(prev));
        }
    }
    let url = format!("{}/api/auth/login", origin.trim_end_matches('/'));
    let resp = client
        .post(url)
        .header(NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE)
        .header("Origin", "tauri://localhost")
        .json(&payload)
        .send()
        .await
        .map_err(|e| sanitize_network_error(&e))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| sanitize_network_error(&e))?;
    if !status.is_success() {
        let raw_msg = serde_json::from_str::<LoginApiErrorEnvelope>(&text)
            .ok()
            .and_then(|p| p.error)
            .and_then(|e| e.message);
        return Err(sanitize_http_message(status.as_u16(), raw_msg));
    }
    let parsed: LoginResponsePayload = serde_json::from_str(&text)
        .map_err(|_| "Received an unexpected response. Please try again.".to_string())?;
    Ok((
        AuthResult {
            user: parsed.user,
            key_backup: parsed.key_backup,
            kdf_salt: parsed.kdf_salt,
            token: parsed.token,
        },
        parsed.client_ip,
    ))
}

pub fn decode_moments(
    items: Vec<RawMoment>,
    ring: &KeyRing,
) -> (Vec<MomentVm>, Vec<(String, String)>) {
    let mut moments = Vec::new();
    let mut media_to_fetch = Vec::new();
    for m in items {
        let Ok(pk) = unwrap_key_for(&m.wrapped_key, &ring.box_public_key, &ring.box_private_key) else {
            continue;
        };
        let Ok(dec) = decrypt_moment_content(
            &pk,
            &CipherEnvelope {
                ciphertext: m.ciphertext,
                nonce: m.nonce,
            },
        ) else {
            continue;
        };
        let mut comments = Vec::new();
        for cm in m.comments {
            if let Ok(text) = decrypt_comment_text(
                &pk,
                &CipherEnvelope {
                    ciphertext: cm.ciphertext,
                    nonce: cm.nonce,
                },
            ) {
                comments.push(CommentVm {
                    id: cm.id,
                    author_id: cm.author_id,
                    author_handle: cm.author_handle,
                    text,
                });
            }
        }
        let mut warms = Vec::new();
        for w in m.warms {
            if decrypt_warm_emoji(
                &pk,
                &CipherEnvelope {
                    ciphertext: w.ciphertext,
                    nonce: w.nonce,
                },
            )
            .is_ok()
            {
                warms.push(WarmVm { handle: w.handle });
            }
        }
        let attachments: Vec<MomentAttVm> = dec
            .attachments
            .into_iter()
            .map(|a| {
                if a.kind == "image" {
                    media_to_fetch.push((a.id.clone(), pk.clone()));
                }
                MomentAttVm {
                    id: a.id,
                    name: a.name,
                    mime: a.mime,
                    kind: a.kind,
                    size: a.size,
                }
            })
            .collect();
        moments.push(MomentVm {
            id: m.id,
            author_id: m.author_id,
            author_handle: m.author_handle,
            kind: m.kind,
            crew_id: m.crew_id,
            audience: dec.audience.unwrap_or_else(|| "friends".to_string()),
            text: dec.text,
            created_at: m.created_at,
            expires_at: m.expires_at,
            edited: m.edited_at.is_some(),
            post_key_b64: pk,
            warmed_by_me: m.warmed_by_me,
            attachments,
            warms,
            comments,
        });
    }
    (moments, media_to_fetch)
}

pub async fn load_snapshot(
    origin: String,
    token: String,
    ring: KeyRing,
    skip_avatars: HashSet<String>,
    skip_media: HashSet<String>,
) -> Result<Snapshot, String> {
    let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
    api.set_token(Some(token));
    let (me_res, friends_res, convs_res, moments_res, plans_res, notifs_res) = tokio::join!(
        api.me(),
        api.friends(),
        api.conversations(),
        api.moments(30, None, None),
        api.plans(),
        api.notifications(),
    );
    let me = me_res.map_err(|e| e.to_string())?;
    let my_profile = me
        .profile
        .as_ref()
        .and_then(|env| decrypt_profile(&ring.profile_key, env).ok());
    let f_resp = friends_res.map_err(|e| e.to_string())?;
    let mut friends = Vec::new();
    let mut fmap = HashMap::new();
    let mut avatar_jobs: Vec<(String, String, String)> = Vec::new();

    if let Some(mid) = &me.avatar_media_id {
        if !skip_avatars.contains(&me.id) {
            avatar_jobs.push((me.id.clone(), mid.clone(), ring.profile_key.clone()));
        }
    }

    let mut share_key_jobs: Vec<(String, String)> = Vec::new();
    for f in f_resp.friends {
        if f.needs_my_key {
            if let Ok(wrapped) = wrap_key_for(&ring.profile_key, &f.pub_box) {
                share_key_jobs.push((f.id.clone(), wrapped));
            }
        }
        let mut display_name = f.handle.clone();
        let mut bio = String::new();
        let mut status = String::new();
        if let (Some(wk), Some(prof)) = (f.wrapped_key, f.profile) {
            if let Ok(fk) = unwrap_key_for(&wk, &ring.box_public_key, &ring.box_private_key) {
                if let Ok(dec) = decrypt_profile(&fk, &prof) {
                    if !dec.display_name.is_empty() {
                        display_name = dec.display_name;
                    }
                    bio = dec.bio;
                    status = dec.status;
                }
                if let Some(mid) = &f.avatar_media_id {
                    if !skip_avatars.contains(&f.id) {
                        avatar_jobs.push((f.id.clone(), mid.clone(), fk));
                    }
                }
            }
        }
        let vm = FriendVm {
            id: f.id.clone(),
            handle: f.handle,
            display_name,
            bio,
            status,
            pub_box: f.pub_box,
            pub_sign: f.pub_sign,
            inner_circle: f.inner_circle,
            online: f.online,
            last_seen_at: f.last_seen_at,
        };
        fmap.insert(f.id, vm.clone());
        friends.push(vm);
    }

    if !share_key_jobs.is_empty() {
        let share_futs = share_key_jobs.into_iter().map(|(fid, wrapped)| {
            let api_ref = &api;
            async move {
                let _ = api_ref.share_profile_key(&fid, &wrapped).await;
            }
        });
        join_all(share_futs).await;
    }

    let raw_convs = convs_res.map_err(|e| e.to_string())?;
    let mut conversations = Vec::new();
    let mut conv_map = HashMap::new();
    let mut seen_dm_peers: std::collections::HashSet<String> = std::collections::HashSet::new();
    for c in raw_convs {
        if c.conv_type == "dm" {
            let peer_id = c
                .members
                .iter()
                .find(|m| m.id != me.id)
                .map(|m| m.id.clone())
                .unwrap_or_default();
            if !peer_id.is_empty() && !seen_dm_peers.insert(peer_id) {
                continue;
            }
        }
        let Ok(key) = unwrap_key_for(&c.wrapped_key, &ring.box_public_key, &ring.box_private_key) else {
            continue;
        };
        let other = c.members.iter().find(|m| m.id != me.id);
        let meta = c.meta.as_ref().and_then(|env| decrypt_crew_meta(&key, env).ok());
        let title = if c.conv_type == "crew" {
            meta.as_ref()
                .map(|m| m.name.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Crew".to_string())
        } else {
            other
                .map(|m| {
                    fmap.get(&m.id)
                        .map(|f| f.display_name.clone())
                        .unwrap_or_else(|| format!("@{}", m.handle))
                })
                .unwrap_or_else(|| "Direct message".to_string())
        };
        let preview = match c.last_message {
            Some(lm) if lm.deleted => "Message removed".to_string(),
            Some(lm) => match (lm.ciphertext, lm.nonce) {
                (Some(ct), Some(nonce)) => decrypt_chat_payload(
                    &key,
                    &CipherEnvelope {
                        ciphertext: ct,
                        nonce,
                    },
                )
                .map(|p| {
                    if p.kind == "media" {
                        "Shared media".to_string()
                    } else {
                        p.text
                    }
                })
                .unwrap_or_else(|_| "Encrypted message".to_string()),
                _ => String::new(),
            },
            None => "Start a conversation".to_string(),
        };
        let other_online = other.map(|m| m.online).unwrap_or(false);
        let other_last_seen = other
            .and_then(|m| m.last_seen_at.clone())
            .or_else(|| other.and_then(|m| fmap.get(&m.id).and_then(|f| f.last_seen_at.clone())));
        let vm = ConversationVm {
            id: c.id.clone(),
            conv_type: c.conv_type.clone(),
            role: c.role,
            key_b64: key,
            title,
            note: meta.map(|m| m.note).unwrap_or_default(),
            subtitle: if c.conv_type == "crew" {
                format!("{} members", c.members.len())
            } else {
                format!("@{}", other.map(|m| m.handle.as_str()).unwrap_or(""))
            },
            preview,
            unread: c.unread,
            online: other_online,
            last_seen_at: other_last_seen,
            other_user_id: other.map(|m| m.id.clone()),
            disappear_seconds: c.disappear_seconds,
            pinned_message_id: c.pinned_message_id,
            my_read_receipts_enabled: c.my_read_receipts_enabled,
            my_typing_visible: c.my_typing_visible,
            my_wallpaper_media_id: c.my_wallpaper_media_id,
            members: c
                .members
                .into_iter()
                .map(|m| ConvMemberVm {
                    id: m.id,
                    handle: m.handle,
                    role: m.role,
                    online: m.online,
                    last_seen_at: m.last_seen_at,
                    last_read_at: m.last_read_at,
                })
                .collect(),
        };
        conv_map.insert(c.id, vm.clone());
        conversations.push(vm);
    }

    let raw_moments = moments_res.map_err(|e| e.to_string())?;
    let moments_next_token = raw_moments.next_page_token;
    let (moments, media_jobs) = decode_moments(raw_moments.items, &ring);
    let pending_media_jobs: Vec<(String, String)> = media_jobs
        .into_iter()
        .filter(|(mid, _)| !skip_media.contains(mid))
        .collect();
    let avatar_fut = join_all(avatar_jobs.into_iter().map(|(uid, mid, key)| {
        let api_ref = &api;
        async move {
            let enc = download_media_cached(api_ref, &mid).await.ok()?;
            let plain = decrypt_blob(&key, &enc).ok()?;
            Some((uid, plain))
        }
    }));
    let media_fut = join_all(pending_media_jobs.into_iter().map(|(mid, key)| {
        let api_ref = &api;
        async move {
            let enc = download_media_cached(api_ref, &mid).await.ok()?;
            let plain = decrypt_blob(&key, &enc).ok()?;
            Some((mid, plain))
        }
    }));
    let (avatar_results, media_results) = tokio::join!(avatar_fut, media_fut);
    let avatars: Vec<(String, Vec<u8>)> = avatar_results.into_iter().flatten().collect();
    let media: Vec<(String, Vec<u8>)> = media_results.into_iter().flatten().collect();

    let raw_plans = plans_res.unwrap_or_default();
    let mut plans = Vec::new();
    for p in raw_plans {
        let Some(conv) = conv_map.get(&p.conversation_id) else {
            continue;
        };
        let Ok(data) = decrypt_plan(
            &conv.key_b64,
            &CipherEnvelope {
                ciphertext: p.ciphertext,
                nonce: p.nonce,
            },
        ) else {
            continue;
        };
        let mut going = 0;
        let mut maybe = 0;
        let mut my_rsvp = None;
        for r in p.rsvps {
            if let Ok(status) = decrypt_rsvp(
                &conv.key_b64,
                &CipherEnvelope {
                    ciphertext: r.ciphertext,
                    nonce: r.nonce,
                },
            ) {
                if status == "going" {
                    going += 1;
                }
                if status == "maybe" {
                    maybe += 1;
                }
                if r.user_id == me.id {
                    my_rsvp = Some(status);
                }
            }
        }
        plans.push(PlanVm {
            id: p.id,
            conv_title: conv.title.clone(),
            conv_key_b64: conv.key_b64.clone(),
            title: data.title,
            starts_at: data.starts_at,
            location: data.location,
            notes: data.notes,
            going_count: going,
            maybe_count: maybe,
            my_rsvp,
        });
    }

    let (notifications, unread_notifications) = notifs_res.unwrap_or_default();
    Ok(Snapshot {
        user_id: me.id,
        handle: me.handle.clone(),
        handle_change_allowed_at: me.handle_change_allowed_at,
        display_name: my_profile
            .as_ref()
            .map(|p| p.display_name.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or(me.handle),
        bio: my_profile.as_ref().map(|p| p.bio.clone()).unwrap_or_default(),
        status: my_profile
            .as_ref()
            .map(|p| p.status.clone())
            .unwrap_or_default(),
        settings: Some(me.settings),
        step_up: me.step_up,
        friends,
        incoming: f_resp.incoming,
        outgoing: f_resp.outgoing,
        conversations,
        moments,
        moments_next_token,
        plans,
        notifications,
        unread_notifications,
        avatars,
        media,
    })
}

pub async fn load_more_moments(
    origin: String,
    token: String,
    ring: KeyRing,
    page_token: String,
) -> Result<(Vec<MomentVm>, Option<String>, Vec<(String, Vec<u8>)>), String> {
    let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
    api.set_token(Some(token));
    let page = api
        .moments(30, None, Some(&page_token))
        .await
        .map_err(|e| e.to_string())?;
    let next = page.next_page_token;
    let (items, jobs) = decode_moments(page.items, &ring);
    let mut media = Vec::new();
    for (mid, key) in jobs {
        if let Ok(enc) = download_media_cached(&api, &mid).await {
            if let Ok(plain) = decrypt_blob(&key, &enc) {
                media.push((mid, plain));
            }
        }
    }
    Ok((items, next, media))
}

pub async fn load_thread_messages(
    origin: String,
    token: String,
    conv_id: String,
    conv_key: String,
    my_id: String,
    my_handle: String,
    fmap: HashMap<String, String>,
    page_token: Option<String>,
) -> Result<ThreadLoadResult, String> {
    let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
    api.set_token(Some(token));
    let page = api
        .messages(&conv_id, 50, page_token.as_deref())
        .await
        .map_err(|e| e.to_string())?;
    let mut messages = Vec::new();
    let mut media_ids = Vec::new();
    for m in page.messages {
        let vm = decode_single_message(m, &conv_key, &my_id, &my_handle, &fmap);
        if let Some(mid) = &vm.media_id {
            if matches!(vm.media_kind.as_deref(), Some("image") | Some("sticker")) {
                media_ids.push(mid.clone());
            }
        }
        messages.push(vm);
    }
    let media_futs = media_ids.into_iter().map(|mid| {
        let api_ref = api.clone();
        let key_ref = conv_key.clone();
        async move {
            let enc = download_media_cached(&api_ref, &mid).await.ok()?;
            let plain = decrypt_blob(&key_ref, &enc).ok()?;
            Some((mid, plain))
        }
    });
    let media: Vec<(String, Vec<u8>)> = futures_util::future::join_all(media_futs)
        .await
        .into_iter()
        .flatten()
        .collect();
    let marked_read_at = if page_token.is_none() {
        api.mark_read(&conv_id)
            .await
            .ok()
            .map(|_| time_util::now_iso_utc())
    } else {
        None
    };
    Ok(ThreadLoadResult {
        messages,
        next_token: page.next_page_token,
        media,
        marked_read_at,
    })
}

pub fn decode_single_message(
    m: RawMessage,
    conv_key: &str,
    my_id: &str,
    my_handle: &str,
    fmap: &HashMap<String, String>,
) -> MessageVm {
    let payload = if !m.deleted {
        match (m.ciphertext, m.nonce) {
            (Some(ct), Some(nonce)) => decrypt_chat_payload(
                conv_key,
                &CipherEnvelope {
                    ciphertext: ct,
                    nonce,
                },
            )
            .ok(),
            _ => None,
        }
    } else {
        None
    };
    let reactions: Vec<ReactionVm> = m
        .reactions
        .into_iter()
        .filter_map(|r| {
            decrypt_reaction(
                conv_key,
                &CipherEnvelope {
                    ciphertext: r.ciphertext,
                    nonce: r.nonce,
                },
            )
            .ok()
            .map(|emoji| ReactionVm {
                user_id: r.user_id,
                emoji,
            })
        })
        .collect();
    let mine = m.sender_id.as_deref() == Some(my_id);
    let sender = if mine {
        my_handle.to_string()
    } else {
        m.sender_id
            .as_ref()
            .and_then(|id| fmap.get(id))
            .cloned()
            .unwrap_or_else(|| "friend".to_string())
    };
    MessageVm {
        id: m.id,
        sender_id: m.sender_id,
        sender_handle: sender,
        reply_to_id: m.reply_to_id,
        mine,
        kind: payload
            .as_ref()
            .map(|p| p.kind.clone())
            .unwrap_or_else(|| "text".to_string()),
        text: if m.deleted {
            "Message removed".to_string()
        } else {
            payload
                .as_ref()
                .map(|p| p.text.clone())
                .unwrap_or_else(|| "Encrypted message".to_string())
        },
        created_at: m.created_at,
        delivered_at: m.delivered_at,
        media_id: payload.as_ref().and_then(|p| p.media_id.clone()),
        media_name: payload.as_ref().and_then(|p| p.media_name.clone()),
        media_kind: payload.as_ref().and_then(|p| p.media_kind.clone()),
        media_size: payload.as_ref().and_then(|p| p.media_size),
        edited: m.edited_at.is_some(),
        deleted: m.deleted,
        pending: false,
        failed: false,
        forwarded: m.forwarded,
        reactions,
    }
}

async fn fetch_json_value(origin: &str, token: &str, path: &str) -> Option<serde_json::Value> {
    let client = reqwest::Client::new();
    let url = format!("{}/api{}", origin.trim_end_matches('/'), path);
    let resp = client
        .get(url)
        .header(NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE)
        .bearer_auth(token)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<serde_json::Value>().await.ok()
}

pub async fn load_security(origin: String, token: String) -> Result<SecuritySnapshot, String> {
    let mut api = ApiClient::new(origin.clone()).map_err(|e| e.to_string())?;
    api.set_token(Some(token.clone()));

    let sessions = fetch_json_value(&origin, &token, "/auth/sessions")
        .await
        .and_then(|v| v.get("sessions").and_then(|a| a.as_array()).cloned())
        .map(|arr| {
            arr.into_iter()
                .filter_map(|item| {
                    Some(SessionVm {
                        id: item.get("id")?.as_str()?.to_string(),
                        user_agent: item
                            .get("userAgent")
                            .and_then(|u| u.as_str())
                            .unwrap_or("")
                            .to_string(),
                        current: item
                            .get("current")
                            .and_then(|b| b.as_bool())
                            .unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let events = fetch_json_value(&origin, &token, "/auth/events")
        .await
        .and_then(|v| v.get("events").and_then(|a| a.as_array()).cloned())
        .map(|arr| {
            arr.into_iter()
                .filter_map(|item| {
                    Some(SecurityEventVm {
                        kind: item.get("type")?.as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(SecuritySnapshot {
        sessions,
        events,
        email: api.email_status().await.ok(),
        blocks: api.blocks().await.unwrap_or_default(),
    })
}

pub async fn load_archived(
    origin: String,
    token: String,
    ring: KeyRing,
) -> Result<(Vec<MomentVm>, Vec<(String, Vec<u8>)>), String> {
    let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
    api.set_token(Some(token));
    let page = api
        .archived_moments(40, None)
        .await
        .map_err(|e| e.to_string())?;
    let (moments, jobs) = decode_moments(page.items, &ring);
    let mut media = Vec::new();
    for (mid, key) in jobs {
        if let Ok(enc) = download_media_cached(&api, &mid).await {
            if let Ok(plain) = decrypt_blob(&key, &enc) {
                media.push((mid, plain));
            }
        }
    }
    Ok((moments, media))
}

async fn download_media_cached(api: &ApiClient, media_id: &str) -> Result<Vec<u8>, String> {
    if let Some(cached) = crate::media_cache::read(media_id) {
        return Ok(cached);
    }
    let enc = api.download_media(media_id).await.map_err(|e| e.to_string())?;
    crate::media_cache::write(media_id, &enc);
    Ok(enc)
}

pub fn guess_mime(path: &std::path::Path) -> (&'static str, &'static str) {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => ("image/png", "image"),
        Some("jpg") | Some("jpeg") => ("image/jpeg", "image"),
        Some("webp") => ("image/webp", "image"),
        Some("gif") => ("image/gif", "image"),
        Some("mp4") | Some("m4v") => ("video/mp4", "video"),
        Some("mov") => ("video/quicktime", "video"),
        Some("webm") => ("video/webm", "video"),
        Some("mkv") => ("video/x-matroska", "video"),
        Some("avi") => ("video/x-msvideo", "video"),
        Some("3gp") => ("video/3gpp", "video"),
        Some("ogv") => ("video/ogg", "video"),
        Some("mp3") => ("audio/mpeg", "voice"),
        Some("m4a") => ("audio/mp4", "voice"),
        Some("wav") => ("audio/wav", "voice"),
        Some("ogg") | Some("opus") => ("audio/ogg", "voice"),
        Some("aac") => ("audio/aac", "voice"),
        Some("flac") => ("audio/flac", "voice"),
        _ => ("application/octet-stream", "file"),
    }
}
