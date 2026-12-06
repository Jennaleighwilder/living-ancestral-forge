use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{KernelError, RULES_SHA256};

const RULES_BYTES: &[u8] = include_bytes!("../rules/voice-rules-v2.json");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rule {
    pub label: u8,
    pub rule_id: String,
    pub instruction: String,
    pub family: String,
    pub output_grammar: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuleCatalog {
    pub schema: String,
    pub rules: Vec<Rule>,
}

pub fn load_catalog() -> Result<RuleCatalog, KernelError> {
    let digest = hex::encode(Sha256::digest(RULES_BYTES));
    if digest != RULES_SHA256 {
        return Err(KernelError::InvalidCatalog(format!(
            "digest mismatch: expected {RULES_SHA256}, got {digest}"
        )));
    }

    let catalog: RuleCatalog = serde_json::from_slice(RULES_BYTES)
        .map_err(|error| KernelError::InvalidCatalog(error.to_string()))?;
    if catalog.schema != "voices-lab.rules.v2" {
        return Err(KernelError::InvalidCatalog(format!(
            "unexpected schema {}",
            catalog.schema
        )));
    }
    if catalog.rules.len() != 33 {
        return Err(KernelError::InvalidCatalog(format!(
            "expected 33 rules, found {}",
            catalog.rules.len()
        )));
    }

    let labels = catalog
        .rules
        .iter()
        .map(|rule| rule.label)
        .collect::<BTreeSet<_>>();
    let expected = (1_u8..=33).collect::<BTreeSet<_>>();
    if labels != expected {
        return Err(KernelError::InvalidCatalog(
            "labels must be unique and contiguous from 1 through 33".to_owned(),
        ));
    }
    Ok(catalog)
}
