//! `z:<tenant>:maskvault` — MaskVault's T3N tenant contract.
//!
//! Each signed-in user keeps their re-identification maps ("[NAME_1]" -> "王小明")
//! sealed in the enclave. AI replies are restored inside the enclave, so the map
//! itself is never returned to anyone — not to the app, not to an agent.
//!
//! Map (create before first use, read/write for this contract only):
//! - `vault`: `hex(user DID):session id` -> Session JSON.

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod guest {
    use serde_json::json;

    use super::logic::{self, ForgetInput, RestoreInput, SealInput, Session, VaultError};

    wit_bindgen::generate!({
        world: "maskvault",
        path: "wit",
        generate_all,
    });

    use exports::z::maskvault::contracts::{GenericInput, Guest};
    use host::interfaces::{kv_store, logging};
    use host::tenant::tenant_context;

    fn vault_map() -> String {
        format!("z:{}:{}", hex::encode(tenant_context::tenant_did()), logic::MAP_TAIL)
    }

    /// Whose vault this call touches. On a delegated call the host sets calling-user-did
    /// to the grantor; only the MaskVault relayer may name a `subject` explicitly.
    /// Returns the subject plus the labels every reply carries into the T3N activity log
    /// (`user` = pseudonymous DID, `client` = where the call came from), which is what
    /// the public usage page counts. The node strips `custom` from the response.
    fn user(req: &GenericInput) -> Result<(Vec<u8>, String, String), String> {
        let requested: logic::SubjectField = logic::parse(input(req)).map_err(|e| e.to_string())?;
        let subject = logic::resolve_subject(
            tenant_context::calling_user_did().as_deref(),
            tenant_context::authenticated_did().as_deref(),
            tenant_context::is_delegated(),
            requested.subject.as_deref(),
        )
        .map_err(|e| e.to_string())?;
        let did = logic::did_label(&subject);
        Ok((subject, did, logic::client_label(requested.client.as_deref())))
    }

    fn input(req: &GenericInput) -> &[u8] {
        req.input.as_deref().unwrap_or(b"{}")
    }

    fn load(key: &[u8]) -> Result<Option<Session>, String> {
        match kv_store::get(&vault_map(), key)? {
            None => Ok(None),
            Some(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|_| VaultError::CorruptSession.to_string()),
        }
    }

    fn reply(value: serde_json::Value) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&value).map_err(|e| e.to_string())
    }

    fn actor() -> &'static str {
        let relayer = tenant_context::authenticated_did().map(|d| hex::encode(d) == logic::RELAYER_DID_HEX).unwrap_or(false);
        if tenant_context::is_delegated() { "delegated-agent" } else if relayer { "maskvault-agent" } else { "self" }
    }

    struct Component;

    impl Guest for Component {
        fn seal(req: GenericInput) -> Result<Vec<u8>, String> {
            let (user, did, client) = user(&req)?;
            let req: SealInput = logic::parse(input(&req)).map_err(|e| e.to_string())?;
            let key = logic::session_key(&user, &req.session);
            let merged = logic::merge(load(&key)?, &req, tenant_context::cluster_timestamp_secs()).map_err(|e| e.to_string())?;
            let bytes = serde_json::to_vec(&merged).map_err(|e| e.to_string())?;
            kv_store::put(&vault_map(), &key, &bytes)?;
            // Never log a value, only that something happened.
            logging::info("seal: session updated")?;
            reply(json!({
                "sealed": req.tokens.len(),
                "total": merged.tokens.len(),
                "custom": { "vault_op": "seal", "by": actor(), "pairs": req.tokens.len().to_string(), "user": did, "client": client },
            }))
        }

        fn restore(req: GenericInput) -> Result<Vec<u8>, String> {
            let (user, did, client) = user(&req)?;
            let req: RestoreInput = logic::parse(input(&req)).map_err(|e| e.to_string())?;
            logic::validate_session_id(&req.session).map_err(|e| e.to_string())?;
            let session = load(&logic::session_key(&user, &req.session))?.ok_or_else(|| VaultError::NoSession.to_string())?;
            let r = logic::restore(&req.text, &session.tokens).map_err(|e| e.to_string())?;
            logging::info("restore: reply restored")?;
            reply(json!({
                "text": r.text,
                "restored": r.restored,
                "missing": r.missing,
                "custom": { "vault_op": "restore", "by": actor(), "restored": r.restored.to_string(), "user": did, "client": client },
            }))
        }

        fn sessions(req: GenericInput) -> Result<Vec<u8>, String> {
            let (user, did, client) = user(&req)?;
            let (start, end) = logic::user_range(&user);
            let rows = kv_store::scan(&vault_map(), &start, &end, logic::MAX_SESSIONS_LISTED)?;
            let mut list = Vec::with_capacity(rows.len());
            for (key, value) in rows {
                let Some(id) = logic::session_id_from_key(&key) else { continue };
                let Ok(s) = serde_json::from_slice::<Session>(&value) else { continue };
                list.push(logic::summarize(&id, &s));
            }
            list.sort_by(|a, b| b.updated.cmp(&a.updated));
            reply(json!({ "sessions": list, "custom": { "vault_op": "sessions", "by": actor(), "user": did, "client": client } }))
        }

        fn forget(req: GenericInput) -> Result<Vec<u8>, String> {
            let (user, did, client) = user(&req)?;
            let req: ForgetInput = logic::parse(input(&req)).map_err(|e| e.to_string())?;
            let mut deleted = 0u32;
            match req.session {
                Some(id) => {
                    logic::validate_session_id(&id).map_err(|e| e.to_string())?;
                    if kv_store::delete(&vault_map(), &logic::session_key(&user, &id))? {
                        deleted += 1;
                    }
                }
                None => {
                    let (start, end) = logic::user_range(&user);
                    for (key, _) in kv_store::scan(&vault_map(), &start, &end, logic::MAX_SESSIONS_LISTED)? {
                        if kv_store::delete(&vault_map(), &key)? {
                            deleted += 1;
                        }
                    }
                }
            }
            logging::info("forget: sessions deleted")?;
            reply(json!({ "deleted": deleted, "custom": { "vault_op": "forget", "by": actor(), "user": did, "client": client } }))
        }
    }

    export!(Component);
}
