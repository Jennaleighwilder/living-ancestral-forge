use murder_kernel::{
    AttemptInput, AttemptOutcome, ConductorInput, ConductorVerdict, KernelError,
    MurderSession, SessionState, COMPLETION_MARKER,
};

fn digest(byte: char) -> String {
    byte.to_string().repeat(64)
}

fn attempt(session: &MurderSession, room: u8, number: u32, accepted: bool) -> AttemptInput {
    AttemptInput {
        room,
        attempt: number,
        nonce: format!("nonce-{room}-{number}"),
        prior_chain_head: session.chain_head.clone(),
        accepted,
        output_sha256: digest(if accepted { 'a' } else { 'b' }),
        verified_event_ids: vec![format!("sha256:{}", digest('e'))],
        scramble_secret: b"server-only-test-secret".to_vec(),
    }
}

fn session() -> MurderSession {
    MurderSession::new(
        format!("sha256:{}", digest('1')),
        format!("sha256:{}", digest('2')),
        digest('0'),
    )
}

#[test]
fn rooms_are_strictly_sequential_and_stale_heads_fail_closed() {
    let mut lock = session();
    assert_eq!(lock.state, SessionState::RoomActive);
    assert_eq!(lock.active_room, Some(1));

    let skipped = attempt(&lock, 2, 1, true);
    assert_eq!(lock.apply_attempt(skipped), Err(KernelError::WrongRoom { expected: 1, actual: 2 }));

    let first = attempt(&lock, 1, 1, true);
    let replay = first.clone();
    let admitted = lock.apply_attempt(first).unwrap();
    assert_eq!(admitted.outcome, AttemptOutcome::Admitted);
    assert_eq!(admitted.tumbler_labels, vec![1, 2, 3, 4, 5]);
    assert_eq!(lock.active_room, Some(2));
    assert_eq!(lock.apply_attempt(replay), Err(KernelError::WrongRoom { expected: 2, actual: 1 }));

    let mut stale = attempt(&lock, 2, 2, true);
    stale.prior_chain_head = digest('f');
    assert_eq!(lock.apply_attempt(stale), Err(KernelError::StaleChainHead));
}

#[test]
fn scars_scramble_deterministically_and_three_strikes_enter_lockjaw() {
    let mut left = session();
    let mut right = session();

    let left_first = left.apply_attempt(attempt(&left, 1, 1, false)).unwrap();
    let right_first = right.apply_attempt(attempt(&right, 1, 1, false)).unwrap();
    assert_eq!(left_first.outcome, AttemptOutcome::Scar);
    assert_eq!(left_first.scramble_commitment_sha256, right_first.scramble_commitment_sha256);
    assert_eq!(left.strikes[0], 1);

    let second_input = attempt(&left, 1, 2, false);
    let second = left.apply_attempt(second_input).unwrap();
    assert_eq!(second.outcome, AttemptOutcome::Scar);
    assert_eq!(left.strikes[0], 2);

    let third_input = attempt(&left, 1, 3, false);
    let third = left.apply_attempt(third_input).unwrap();
    assert_eq!(third.outcome, AttemptOutcome::Lockjaw);
    assert_eq!(left.strikes[0], 3);
    assert_eq!(left.state, SessionState::Lockjaw);
    assert_eq!(left.history.len(), 3);

    assert_eq!(
        left.recover(left.chain_head.clone(), ["C", "E", "F"]),
        Err(KernelError::InvalidRecoveryPattern),
    );
    let recovery = left.recover(left.chain_head.clone(), ["C", "E", "G"]).unwrap();
    assert_eq!(recovery.strikes_preserved, 3);
    assert_eq!(left.strikes[0], 3);
    assert_eq!(left.state, SessionState::RoomActive);
    assert_eq!(left.history.len(), 4);
}

fn advance_to_conductor(mut lock: MurderSession) -> MurderSession {
    for room in 1..=6 {
        let input = attempt(&lock, room, room as u32, true);
        lock.apply_attempt(input).unwrap();
    }
    assert_eq!(lock.active_room, Some(7));
    lock
}

fn conductor_input(lock: &MurderSession) -> ConductorInput {
    ConductorInput {
        prior_chain_head: lock.chain_head.clone(),
        gate_33_output: COMPLETION_MARKER.to_owned(),
        prior_rooms_valid: true,
        proof_layers_valid: true,
        mirror_dossier_valid: true,
        gift_manifest_valid: true,
    }
}

#[test]
fn conductor_emits_only_silence_discord_or_harmony() {
    let mut silence_lock = advance_to_conductor(session());
    let mut silence_input = conductor_input(&silence_lock);
    silence_input.gate_33_output = "almost".to_owned();
    let silence = silence_lock.conduct(silence_input).unwrap();
    assert_eq!(silence.verdict, ConductorVerdict::Silence);
    assert_ne!(silence_lock.state, SessionState::Sealed);

    let mut discord_lock = advance_to_conductor(session());
    let mut discord_input = conductor_input(&discord_lock);
    discord_input.proof_layers_valid = false;
    let discord = discord_lock.conduct(discord_input).unwrap();
    assert_eq!(discord.verdict, ConductorVerdict::Discord);
    assert_ne!(discord_lock.state, SessionState::Sealed);

    let mut harmony_lock = advance_to_conductor(session());
    let harmony_input = conductor_input(&harmony_lock);
    let harmony = harmony_lock.conduct(harmony_input).unwrap();
    assert_eq!(harmony.verdict, ConductorVerdict::Harmony);
    assert_eq!(harmony_lock.state, SessionState::Sealed);
    assert_eq!(harmony_lock.active_room, None);
    assert_eq!(harmony_lock.admitted_rooms, vec![1, 2, 3, 4, 5, 6, 7]);
}

#[test]
fn conductor_cannot_run_before_the_outer_six_rooms_are_admitted() {
    let mut lock = session();
    let input = conductor_input(&lock);
    assert_eq!(lock.conduct(input), Err(KernelError::WrongRoom { expected: 1, actual: 7 }));
}
