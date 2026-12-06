use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    transform_all, AttemptInput, ConductorInput, MurderSession,
};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct TransformPayload {
    sentence: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AttemptPayload {
    session: MurderSession,
    attempt: AttemptInput,
    scramble_secret_hex: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RecoveryPayload {
    session: MurderSession,
    prior_chain_head: String,
    pattern: [String; 3],
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ConductorPayload {
    session: MurderSession,
    input: ConductorInput,
}

fn dispatch(operation: &str, input: &str) -> Result<Value, String> {
    match operation {
        "transform_all" => {
            let payload: TransformPayload = serde_json::from_str(input).map_err(|error| error.to_string())?;
            let outputs = transform_all(&payload.sentence).map_err(|error| error.to_string())?;
            serde_json::to_value(outputs.to_vec()).map_err(|error| error.to_string())
        }
        "apply_attempt" => {
            let mut payload: AttemptPayload = serde_json::from_str(input).map_err(|error| error.to_string())?;
            payload.attempt.scramble_secret =
                hex::decode(&payload.scramble_secret_hex).map_err(|error| error.to_string())?;
            let receipt = payload
                .session
                .apply_attempt(payload.attempt)
                .map_err(|error| error.to_string())?;
            Ok(json!({ "session": payload.session, "receipt": receipt }))
        }
        "recover" => {
            let mut payload: RecoveryPayload = serde_json::from_str(input).map_err(|error| error.to_string())?;
            let pattern = [
                payload.pattern[0].as_str(),
                payload.pattern[1].as_str(),
                payload.pattern[2].as_str(),
            ];
            let receipt = payload
                .session
                .recover(payload.prior_chain_head, pattern)
                .map_err(|error| error.to_string())?;
            Ok(json!({ "session": payload.session, "receipt": receipt }))
        }
        "conduct" => {
            let mut payload: ConductorPayload = serde_json::from_str(input).map_err(|error| error.to_string())?;
            let receipt = payload
                .session
                .conduct(payload.input)
                .map_err(|error| error.to_string())?;
            Ok(json!({ "session": payload.session, "receipt": receipt }))
        }
        _ => Err(format!("unknown Murder kernel operation {operation}")),
    }
}

pub fn invoke_json(operation: &str, input: &str) -> String {
    let response = match dispatch(operation, input) {
        Ok(value) => json!({ "ok": true, "value": value }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    serde_json::to_string(&response).expect("fixed response JSON serializes")
}

#[cfg(target_arch = "wasm32")]
fn leak_bytes(bytes: Vec<u8>) -> u64 {
    let len = bytes.len();
    let boxed = bytes.into_boxed_slice();
    let pointer = Box::into_raw(boxed) as *mut u8 as usize;
    ((pointer as u64) << 32) | len as u64
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn murder_alloc(len: usize) -> *mut u8 {
    let boxed = vec![0_u8; len].into_boxed_slice();
    Box::into_raw(boxed) as *mut u8
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn murder_free(pointer: *mut u8, len: usize) {
    if len == 0 {
        return;
    }
    let slice = std::ptr::slice_from_raw_parts_mut(pointer, len);
    drop(Box::from_raw(slice));
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn murder_call(
    operation_pointer: *const u8,
    operation_len: usize,
    input_pointer: *const u8,
    input_len: usize,
) -> u64 {
    let operation_bytes = std::slice::from_raw_parts(operation_pointer, operation_len);
    let input_bytes = std::slice::from_raw_parts(input_pointer, input_len);
    let operation = std::str::from_utf8(operation_bytes);
    let input = std::str::from_utf8(input_bytes);
    let response = match (operation, input) {
        (Ok(operation), Ok(input)) => invoke_json(operation, input),
        _ => serde_json::to_string(&json!({
            "ok": false,
            "error": "operation and input must be valid UTF-8",
        }))
        .expect("fixed error JSON serializes"),
    };
    leak_bytes(response.into_bytes())
}
