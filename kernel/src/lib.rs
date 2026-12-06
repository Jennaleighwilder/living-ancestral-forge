pub mod abi;
pub mod catalog;
mod conductor;
mod state;
mod transforms;

pub use conductor::{ConductorInput, ConductorReceipt, ConductorVerdict, COMPLETION_MARKER};
pub use state::{
    AttemptInput, AttemptOutcome, AttemptReceipt, HistoryEntry, MurderSession,
    RecoveryReceipt, SessionState,
};
pub use transforms::{transform_all, transform_rule};

use thiserror::Error;

pub const RULES_SHA256: &str =
    "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2";

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum KernelError {
    #[error("unknown 33 Voices rule {0}")]
    UnknownRule(u8),
    #[error("the full Murder kernel accepts printable ASCII input only")]
    NonAsciiInput,
    #[error("rule 28 requires a repeated word")]
    NoRepeatedWord,
    #[error("rule requires at least {required} words; received {actual}")]
    InsufficientWords { required: usize, actual: usize },
    #[error("catalog is invalid: {0}")]
    InvalidCatalog(String),
    #[error("wrong room: expected {expected}, received {actual}")]
    WrongRoom { expected: u8, actual: u8 },
    #[error("attempt was based on a stale chain head")]
    StaleChainHead,
    #[error("session is not accepting room attempts")]
    SessionNotActive,
    #[error("session is not in LOCKJAW")]
    NotLockjaw,
    #[error("LOCKJAW recovery requires the exact C-E-G pattern")]
    InvalidRecoveryPattern,
}
