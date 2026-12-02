//! Pure MaskVault logic: no host calls, unit-tested natively with `cargo test`.

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

/// Map tail: the full map name is `z:<hex tenant did>:vault`.
pub const MAP_TAIL: &str = "vault";

pub const MAX_TOKENS_PER_SESSION: usize = 2_000;
pub const MAX_VALUE_BYTES: usize = 1_000;
pub const MAX_LABEL_CHARS: usize = 80;
pub const MAX_TEXT_BYTES: usize = 200_000;
pub const MAX_SESSIONS_LISTED: u32 = 200;

/// The MaskVault agent DID (compact hex). It is the only caller that may act for
/// a named subject: end users have no T3 credits to delegate with, so the agent
/// relays for the user DID that signed in through T3N email OTP on the server.
pub const RELAYER_DID_HEX: &str = "a5a404b15576ae59e9c622d31ce1dc47f74f1ef4";

/// Token types the masking engine emits, e.g. `[NAME_1]`. Must match src/mask.js.
pub const TYPES: [&str; 11] = [
    "NAME", "ID", "PHONE", "EMAIL", "CARD", "ADDRESS", "DOB", "PASSPORT", "NHI", "ACCOUNT", "CUSTOM",
];

#[derive(Debug, PartialEq)]
pub enum VaultError {
    NoCallingUser,
    InvalidInput(String),
    NoSession,
    CorruptSession,
    TooLarge(&'static str),
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VaultError::NoCallingUser => write!(f, "no calling user: sign in first"),
            VaultError::InvalidInput(why) => write!(f, "invalid input: {why}"),
            VaultError::NoSession => write!(f, "no such session"),
            VaultError::CorruptSession => write!(f, "stored session is unreadable"),
            VaultError::TooLarge(what) => write!(f, "too large: {what}"),
        }
    }
}

/// One masking session, stored under `hex(user did):session id`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Session {
    #[serde(default)]
    pub label: String,
    pub created: u64,
    pub updated: u64,
    pub tokens: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize)]
pub struct SealInput {
    pub session: String,
    #[serde(default)]
    pub label: Option<String>,
    pub tokens: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize)]
pub struct RestoreInput {
    pub session: String,
    pub text: String,
}

#[derive(Debug, Deserialize, Default)]
pub struct ForgetInput {
    #[serde(default)]
    pub session: Option<String>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct SessionSummary {
    pub session: String,
    pub label: String,
    pub count: usize,
    pub types: BTreeMap<String, usize>,
    /// Highest number used per type. Clients continue numbering from here, which stays
    /// collision-free even when a session has gaps (counts alone would not).
    pub max: BTreeMap<String, u32>,
    pub created: u64,
    pub updated: u64,
}

/// Optional fields present on every input: `subject` (relayer only) and `client`
/// (where the call came from, e.g. "web" or "extension", for usage labels).
#[derive(Debug, Deserialize, Default)]
pub struct SubjectField {
    #[serde(default)]
    pub subject: Option<String>,
    #[serde(default)]
    pub client: Option<String>,
}

/// A short lowercase label for the activity log, or "unknown".
pub fn client_label(client: Option<&str>) -> String {
    match client {
        Some(c) if !c.is_empty() && c.len() <= 16 && c.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') => c.to_string(),
        _ => "unknown".to_string(),
    }
}

/// `did:t3n:<hex>` for the activity log: pseudonymous, never an email or a value.
pub fn did_label(did: &[u8]) -> String {
    format!("did:t3n:{}", hex::encode(did))
}

/// `did:t3n:<40 hex>` or bare 40-hex -> 20 raw bytes.
pub fn parse_did_hex(s: &str) -> Result<Vec<u8>, VaultError> {
    let h = s.strip_prefix("did:t3n:").unwrap_or(s);
    if h.len() != 40 || !h.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(VaultError::InvalidInput("subject must be a did:t3n DID".into()));
    }
    hex::decode(h.to_ascii_lowercase()).map_err(|_| VaultError::InvalidInput("subject must be a did:t3n DID".into()))
}

/// Whose vault a call touches.
/// - No `subject`: the calling user (self call, or the grantor on a delegated call).
/// - `subject` set: only the MaskVault relayer acting as itself (not delegated) may name one.
pub fn resolve_subject(
    calling: Option<&[u8]>,
    authenticated: Option<&[u8]>,
    delegated: bool,
    requested: Option<&str>,
) -> Result<Vec<u8>, VaultError> {
    match requested {
        None => calling.map(|d| d.to_vec()).ok_or(VaultError::NoCallingUser),
        Some(s) => {
            let actor = authenticated.ok_or(VaultError::NoCallingUser)?;
            if delegated || hex::encode(actor) != RELAYER_DID_HEX {
                return Err(VaultError::InvalidInput("this caller may not act for another subject".into()));
            }
            parse_did_hex(s)
        }
    }
}

pub fn parse<'a, T: Deserialize<'a>>(bytes: &'a [u8]) -> Result<T, VaultError> {
    // serde's message can quote the offending value (which may be personal data), so it is not passed on.
    serde_json::from_slice(bytes)
        .map_err(|e| VaultError::InvalidInput(format!("bad JSON (line {}, column {})", e.line(), e.column())))
}

pub fn validate_session_id(id: &str) -> Result<(), VaultError> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok {
        Ok(())
    } else {
        Err(VaultError::InvalidInput("session must be 1-64 chars of [A-Za-z0-9_-]".into()))
    }
}

/// `[TYPE_N]` with a known type and a 1-6 digit counter.
pub fn is_valid_token(token: &str) -> bool {
    let Some(inner) = token.strip_prefix('[').and_then(|t| t.strip_suffix(']')) else {
        return false;
    };
    let Some((ty, n)) = inner.rsplit_once('_') else {
        return false;
    };
    TYPES.contains(&ty) && !n.is_empty() && n.len() <= 6 && n.bytes().all(|b| b.is_ascii_digit())
}

/// Storage key for one session of one user.
pub fn session_key(user_did: &[u8], session: &str) -> Vec<u8> {
    format!("{}:{}", hex::encode(user_did), session).into_bytes()
}

/// Half-open scan range covering every session of one user: `hex:` .. `hex;`.
pub fn user_range(user_did: &[u8]) -> (Vec<u8>, Vec<u8>) {
    let prefix = hex::encode(user_did);
    (format!("{prefix}:").into_bytes(), format!("{prefix};").into_bytes())
}

pub fn session_id_from_key(key: &[u8]) -> Option<String> {
    let s = std::str::from_utf8(key).ok()?;
    s.split_once(':').map(|(_, id)| id.to_string())
}

/// Merge new pairs into an existing session. A token that already maps to a
/// different value is rejected rather than silently overwritten.
pub fn merge(existing: Option<Session>, input: &SealInput, now: u64) -> Result<Session, VaultError> {
    validate_session_id(&input.session)?;
    let mut s = existing.unwrap_or(Session { created: now, ..Default::default() });
    if let Some(label) = &input.label {
        s.label = label.chars().take(MAX_LABEL_CHARS).collect();
    }
    for (token, value) in &input.tokens {
        if !is_valid_token(token) {
            return Err(VaultError::InvalidInput(format!("bad token {token}")));
        }
        if value.is_empty() || value.len() > MAX_VALUE_BYTES {
            return Err(VaultError::InvalidInput(format!("value for {token} must be 1-{MAX_VALUE_BYTES} bytes")));
        }
        match s.tokens.get(token) {
            Some(old) if old != value => {
                return Err(VaultError::InvalidInput(format!("{token} already holds a different value")))
            }
            _ => {
                s.tokens.insert(token.clone(), value.clone());
            }
        }
    }
    if s.tokens.len() > MAX_TOKENS_PER_SESSION {
        return Err(VaultError::TooLarge("session token count"));
    }
    s.updated = now;
    Ok(s)
}

pub fn summarize(session: &str, s: &Session) -> SessionSummary {
    let mut types = BTreeMap::new();
    let mut max: BTreeMap<String, u32> = BTreeMap::new();
    for token in s.tokens.keys() {
        let inner = token.trim_start_matches('[').trim_end_matches(']');
        let (ty, n) = inner.rsplit_once('_').unwrap_or((inner, "0"));
        *types.entry(ty.to_string()).or_insert(0) += 1;
        let n: u32 = n.parse().unwrap_or(0);
        let m = max.entry(ty.to_string()).or_insert(0);
        if n > *m {
            *m = n;
        }
    }
    SessionSummary {
        session: session.to_string(),
        label: s.label.clone(),
        count: s.tokens.len(),
        types,
        max,
        created: s.created,
        updated: s.updated,
    }
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Restored {
    pub text: String,
    pub restored: usize,
    pub missing: Vec<String>,
}

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// Try to read `TYPE[ _-]?N` starting at `i`. Returns (type, number, next index).
fn read_type_num(chars: &[char], mut i: usize, require_underscore: bool) -> Option<(String, String, usize)> {
    let start = i;
    while i < chars.len() && chars[i].is_ascii_uppercase() {
        i += 1;
    }
    let ty: String = chars[start..i].iter().collect();
    if !TYPES.contains(&ty.as_str()) {
        return None;
    }
    if i < chars.len() && matches!(chars[i], '_' | ' ' | '-') {
        if require_underscore && chars[i] != '_' {
            return None;
        }
        i += 1;
    } else if require_underscore {
        return None;
    }
    let ds = i;
    while i < chars.len() && chars[i].is_ascii_digit() && i - ds < 6 {
        i += 1;
    }
    if i == ds {
        return None;
    }
    let num: String = chars[ds..i].iter().collect();
    Some((ty, num, i))
}

/// Same tolerance as `restore()` in src/mask.js: `[NAME_1]`, `【NAME_1】`, `[NAME 1]`,
/// `[ NAME-1 ]` and a bare `NAME_1`. Unknown tokens are left untouched.
pub fn restore(text: &str, tokens: &BTreeMap<String, String>) -> Result<Restored, VaultError> {
    if text.len() > MAX_TEXT_BYTES {
        return Err(VaultError::TooLarge("text"));
    }
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut used = std::collections::BTreeSet::new();
    let mut restored = 0;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        // Bracketed form.
        if c == '[' || c == '【' {
            let mut j = i + 1;
            while j < chars.len() && chars[j] == ' ' {
                j += 1;
            }
            if let Some((ty, num, mut k)) = read_type_num(&chars, j, false) {
                while k < chars.len() && chars[k] == ' ' {
                    k += 1;
                }
                if k < chars.len() && (chars[k] == ']' || chars[k] == '】') {
                    let token = format!("[{ty}_{num}]");
                    if let Some(v) = tokens.get(&token) {
                        out.push_str(v);
                        used.insert(token);
                        restored += 1;
                        i = k + 1;
                        continue;
                    }
                }
            }
        }
        // Bare form: NAME_1 not glued to other word characters.
        if c.is_ascii_uppercase() && (i == 0 || !is_word(chars[i - 1])) {
            if let Some((ty, num, k)) = read_type_num(&chars, i, true) {
                if k >= chars.len() || !is_word(chars[k]) {
                    let token = format!("[{ty}_{num}]");
                    if let Some(v) = tokens.get(&token) {
                        out.push_str(v);
                        used.insert(token);
                        restored += 1;
                        i = k;
                        continue;
                    }
                }
            }
        }
        out.push(c);
        i += 1;
    }
    let missing = tokens.keys().filter(|t| !used.contains(*t)).cloned().collect();
    Ok(Restored { text: out, restored, missing })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn only_the_relayer_may_name_a_subject() {
        let relayer = hex::decode(RELAYER_DID_HEX).unwrap();
        let user = [7u8; 20];
        let other = [9u8; 20];
        let subject = format!("did:t3n:{}", hex::encode(other));
        // self call
        assert_eq!(resolve_subject(Some(&user), Some(&user), false, None).unwrap(), user.to_vec());
        // relayer names a subject
        assert_eq!(resolve_subject(Some(&relayer), Some(&relayer), false, Some(&subject)).unwrap(), other.to_vec());
        // anyone else naming a subject is refused
        assert!(resolve_subject(Some(&user), Some(&user), false, Some(&subject)).is_err());
        // relayer on a delegated call may not override the grantor
        assert!(resolve_subject(Some(&user), Some(&relayer), true, Some(&subject)).is_err());
        // malformed subject
        assert!(resolve_subject(Some(&relayer), Some(&relayer), false, Some("did:t3n:xyz")).is_err());
        // no caller at all
        assert!(resolve_subject(None, None, false, None).is_err());
    }

    #[test]
    fn labels_are_bounded() {
        assert_eq!(client_label(Some("extension")), "extension");
        assert_eq!(client_label(Some("Web")), "unknown");
        assert_eq!(client_label(Some("a-very-long-client-name")), "unknown");
        assert_eq!(client_label(None), "unknown");
        assert_eq!(did_label(&[0xab, 0x01]), "did:t3n:ab01");
    }

    #[test]
    fn tokens_are_validated() {
        assert!(is_valid_token("[NAME_1]"));
        assert!(is_valid_token("[CUSTOM_42]"));
        assert!(!is_valid_token("[FOO_1]"));
        assert!(!is_valid_token("NAME_1"));
        assert!(!is_valid_token("[NAME_]"));
        assert!(!is_valid_token("[NAME_1234567]"));
    }

    #[test]
    fn session_ids_are_validated() {
        assert!(validate_session_id("abc-DEF_123").is_ok());
        assert!(validate_session_id("").is_err());
        assert!(validate_session_id("a/b").is_err());
        assert!(validate_session_id(&"x".repeat(65)).is_err());
    }

    #[test]
    fn merge_adds_and_refuses_conflicts() {
        let first = SealInput { session: "s1".into(), label: Some("租約".into()), tokens: map(&[("[NAME_1]", "王小明")]) };
        let s = merge(None, &first, 100).unwrap();
        assert_eq!(s.created, 100);
        let more = SealInput { session: "s1".into(), label: None, tokens: map(&[("[NAME_1]", "王小明"), ("[PHONE_1]", "0912-345-678")]) };
        let s = merge(Some(s), &more, 200).unwrap();
        assert_eq!(s.tokens.len(), 2);
        assert_eq!((s.created, s.updated, s.label.as_str()), (100, 200, "租約"));
        let clash = SealInput { session: "s1".into(), label: None, tokens: map(&[("[NAME_1]", "陳美麗")]) };
        assert!(merge(Some(s), &clash, 300).is_err());
    }

    #[test]
    fn merge_rejects_bad_tokens_and_values() {
        let bad = SealInput { session: "s".into(), label: None, tokens: map(&[("NAME_1", "x")]) };
        assert!(merge(None, &bad, 1).is_err());
        let empty = SealInput { session: "s".into(), label: None, tokens: map(&[("[NAME_1]", "")]) };
        assert!(merge(None, &empty, 1).is_err());
    }

    #[test]
    fn restore_matches_the_js_engine() {
        let t = map(&[("[NAME_1]", "王小明"), ("[PHONE_1]", "0912-345-678"), ("[NAME_10]", "乙")]);
        let r = restore("親愛的【NAME_1】您好，我們會打 [PHONE 1] 聯絡您。NAME_1 請放心。[NAME_9] 不存在。[NAME_10]", &t).unwrap();
        assert_eq!(r.text, "親愛的王小明您好，我們會打 0912-345-678 聯絡您。王小明 請放心。[NAME_9] 不存在。乙");
        assert_eq!(r.restored, 4);
        assert!(r.missing.is_empty());
    }

    #[test]
    fn restore_leaves_lookalikes_alone() {
        let t = map(&[("[NAME_1]", "甲")]);
        let r = restore("MYNAME_1 NAME_1x [NAMES_1] [ NAME-1 ]", &t).unwrap();
        assert_eq!(r.text, "MYNAME_1 NAME_1x [NAMES_1] 甲");
    }

    #[test]
    fn keys_and_ranges() {
        let did = [0xab, 0xcd];
        assert_eq!(session_key(&did, "s1"), b"abcd:s1".to_vec());
        let (start, end) = user_range(&did);
        assert!(start.as_slice() <= b"abcd:s1".as_slice() && b"abcd:s1".as_slice() < end.as_slice());
        assert!(b"abce:s1".as_slice() >= end.as_slice());
        assert_eq!(session_id_from_key(b"abcd:s1").as_deref(), Some("s1"));
    }

    #[test]
    fn summary_reports_highest_number_for_gapped_sessions() {
        let s = Session { label: String::new(), created: 1, updated: 1, tokens: map(&[("[NAME_1]", "a"), ("[NAME_5]", "b"), ("[PHONE_2]", "c")]) };
        let sum = summarize("s", &s);
        assert_eq!(sum.types.get("NAME"), Some(&2));
        assert_eq!(sum.max.get("NAME"), Some(&5));
        assert_eq!(sum.max.get("PHONE"), Some(&2));
    }

    #[test]
    fn summary_counts_types_without_values() {
        let s = Session { label: "x".into(), created: 1, updated: 2, tokens: map(&[("[NAME_1]", "a"), ("[NAME_2]", "b"), ("[ID_1]", "c")]) };
        let sum = summarize("s", &s);
        assert_eq!(sum.count, 3);
        assert_eq!(sum.types.get("NAME"), Some(&2));
        let json = serde_json::to_string(&sum).unwrap();
        assert!(!json.contains("\"a\""));
    }
}
