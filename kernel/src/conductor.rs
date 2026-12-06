use serde::{Deserialize, Serialize};

use crate::state::{room_tumblers, sha256, HistoryEntry};
use crate::{KernelError, MurderSession, SessionState};

pub const COMPLETION_MARKER: &str = "VERIFIED::RULES=33::COMPLETE";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ConductorVerdict {
    Silence,
    Discord,
    Harmony,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConductorInput {
    pub prior_chain_head: String,
    pub gate_33_output: String,
    pub prior_rooms_valid: bool,
    pub proof_layers_valid: bool,
    pub mirror_dossier_valid: bool,
    pub gift_manifest_valid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConductorReceipt {
    pub room: u8,
    pub tumbler_labels: Vec<u8>,
    pub verdict: ConductorVerdict,
    pub prior_chain_head: String,
    pub chain_head: String,
}

impl MurderSession {
    pub fn conduct(&mut self, input: ConductorInput) -> Result<ConductorReceipt, KernelError> {
        let expected_room = self.active_room.ok_or(KernelError::SessionNotActive)?;
        if expected_room != 7 {
            return Err(KernelError::WrongRoom {
                expected: expected_room,
                actual: 7,
            });
        }
        if input.prior_chain_head != self.chain_head {
            return Err(KernelError::StaleChainHead);
        }

        let gate_valid = input.gate_33_output == COMPLETION_MARKER;
        let all_prior_rooms_admitted = self.admitted_rooms == vec![1, 2, 3, 4, 5, 6];
        let verdict = if !gate_valid {
            ConductorVerdict::Silence
        } else if !all_prior_rooms_admitted
            || !input.prior_rooms_valid
            || !input.proof_layers_valid
            || !input.mirror_dossier_valid
            || !input.gift_manifest_valid
        {
            ConductorVerdict::Discord
        } else {
            ConductorVerdict::Harmony
        };

        let verdict_json = serde_json::to_vec(&(
            7_u8,
            verdict,
            &input.gate_33_output,
            input.prior_rooms_valid,
            input.proof_layers_valid,
            input.mirror_dossier_valid,
            input.gift_manifest_valid,
        ))
        .expect("fixed conductor body serializes");
        let chain_head = sha256(&[input.prior_chain_head.as_bytes(), &verdict_json]);
        let receipt = ConductorReceipt {
            room: 7,
            tumbler_labels: room_tumblers(7),
            verdict,
            prior_chain_head: input.prior_chain_head,
            chain_head: chain_head.clone(),
        };
        self.chain_head = chain_head;
        self.history.push(HistoryEntry::Conductor(receipt.clone()));

        if verdict == ConductorVerdict::Harmony {
            self.admitted_rooms.push(7);
            self.active_room = None;
            self.state = SessionState::Sealed;
        } else {
            self.active_room = Some(7);
            self.state = SessionState::Conducting;
        }
        Ok(receipt)
    }
}
