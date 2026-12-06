use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::KernelError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SessionState {
    RoomActive,
    Lockjaw,
    Conducting,
    Sealed,
    Aborted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AttemptOutcome {
    Admitted,
    Scar,
    Lockjaw,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttemptInput {
    pub room: u8,
    pub attempt: u32,
    pub nonce: String,
    pub prior_chain_head: String,
    pub accepted: bool,
    pub output_sha256: String,
    pub verified_event_ids: Vec<String>,
    #[serde(skip)]
    pub scramble_secret: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttemptReceipt {
    pub room: u8,
    pub attempt: u32,
    pub outcome: AttemptOutcome,
    pub strikes: u8,
    pub tumbler_labels: Vec<u8>,
    pub output_sha256: String,
    pub verified_event_ids: Vec<String>,
    pub prior_chain_head: String,
    pub chain_head: String,
    pub scramble_commitment_sha256: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecoveryReceipt {
    pub room: u8,
    pub strikes_preserved: u8,
    pub prior_chain_head: String,
    pub chain_head: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HistoryEntry {
    Attempt(AttemptReceipt),
    Recovery(RecoveryReceipt),
    Conductor(crate::ConductorReceipt),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MurderSession {
    pub session_id: String,
    pub run_id: String,
    pub state: SessionState,
    pub active_room: Option<u8>,
    pub strikes: [u8; 7],
    pub chain_head: String,
    pub admitted_rooms: Vec<u8>,
    pub history: Vec<HistoryEntry>,
}

pub(crate) fn sha256(parts: &[&[u8]]) -> String {
    let mut hash = Sha256::new();
    for part in parts {
        hash.update((part.len() as u64).to_be_bytes());
        hash.update(part);
    }
    hex::encode(hash.finalize())
}

pub(crate) fn room_tumblers(room: u8) -> Vec<u8> {
    match room {
        1 => (1..=5).collect(),
        2 => (6..=10).collect(),
        3 => (11..=15).collect(),
        4 => (16..=20).collect(),
        5 => (21..=25).collect(),
        6 => (26..=32).collect(),
        7 => vec![33],
        _ => Vec::new(),
    }
}

impl MurderSession {
    pub fn new(session_id: String, run_id: String, initial_chain_head: String) -> Self {
        Self {
            session_id,
            run_id,
            state: SessionState::RoomActive,
            active_room: Some(1),
            strikes: [0; 7],
            chain_head: initial_chain_head,
            admitted_rooms: Vec::new(),
            history: Vec::new(),
        }
    }

    pub fn apply_attempt(&mut self, input: AttemptInput) -> Result<AttemptReceipt, KernelError> {
        let expected_room = self.active_room.ok_or(KernelError::SessionNotActive)?;
        if input.room != expected_room {
            return Err(KernelError::WrongRoom {
                expected: expected_room,
                actual: input.room,
            });
        }
        if self.state != SessionState::RoomActive && self.state != SessionState::Conducting {
            return Err(KernelError::SessionNotActive);
        }
        if input.prior_chain_head != self.chain_head {
            return Err(KernelError::StaleChainHead);
        }
        if input.room == 7 {
            return Err(KernelError::SessionNotActive);
        }

        let prior_chain_head = self.chain_head.clone();
        let room_index = (input.room - 1) as usize;
        let (outcome, scramble_commitment_sha256) = if input.accepted {
            (AttemptOutcome::Admitted, None)
        } else {
            self.strikes[room_index] = self.strikes[room_index].saturating_add(1);
            let scramble = sha256(&[
                &input.scramble_secret,
                self.session_id.as_bytes(),
                &[input.room],
                &input.attempt.to_be_bytes(),
                prior_chain_head.as_bytes(),
            ]);
            let outcome = if self.strikes[room_index] >= 3 {
                AttemptOutcome::Lockjaw
            } else {
                AttemptOutcome::Scar
            };
            (outcome, Some(scramble))
        };

        let outcome_json = serde_json::to_vec(&(
            input.room,
            input.attempt,
            &input.nonce,
            outcome,
            self.strikes[room_index],
            &input.output_sha256,
            &input.verified_event_ids,
            &scramble_commitment_sha256,
        ))
        .expect("fixed transition body serializes");
        let chain_head = sha256(&[prior_chain_head.as_bytes(), &outcome_json]);
        let receipt = AttemptReceipt {
            room: input.room,
            attempt: input.attempt,
            outcome,
            strikes: self.strikes[room_index],
            tumbler_labels: room_tumblers(input.room),
            output_sha256: input.output_sha256,
            verified_event_ids: input.verified_event_ids,
            prior_chain_head,
            chain_head: chain_head.clone(),
            scramble_commitment_sha256,
        };
        self.chain_head = chain_head;

        match outcome {
            AttemptOutcome::Admitted => {
                self.admitted_rooms.push(input.room);
                self.active_room = Some(input.room + 1);
                self.state = if input.room == 6 {
                    SessionState::Conducting
                } else {
                    SessionState::RoomActive
                };
            }
            AttemptOutcome::Scar => self.state = SessionState::RoomActive,
            AttemptOutcome::Lockjaw => self.state = SessionState::Lockjaw,
        }
        self.history.push(HistoryEntry::Attempt(receipt.clone()));
        Ok(receipt)
    }

    pub fn recover(
        &mut self,
        prior_chain_head: String,
        pattern: [&str; 3],
    ) -> Result<RecoveryReceipt, KernelError> {
        if self.state != SessionState::Lockjaw {
            return Err(KernelError::NotLockjaw);
        }
        if pattern != ["C", "E", "G"] {
            return Err(KernelError::InvalidRecoveryPattern);
        }
        if prior_chain_head != self.chain_head {
            return Err(KernelError::StaleChainHead);
        }
        let room = self.active_room.ok_or(KernelError::SessionNotActive)?;
        let strikes_preserved = self.strikes[(room - 1) as usize];
        let chain_head = sha256(&[
            prior_chain_head.as_bytes(),
            b"LOCKJAW_RECOVERY",
            &[room],
            &[strikes_preserved],
            b"C-E-G",
        ]);
        let receipt = RecoveryReceipt {
            room,
            strikes_preserved,
            prior_chain_head,
            chain_head: chain_head.clone(),
        };
        self.chain_head = chain_head;
        self.state = SessionState::RoomActive;
        self.history.push(HistoryEntry::Recovery(receipt.clone()));
        Ok(receipt)
    }
}
