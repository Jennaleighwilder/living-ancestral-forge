use std::collections::{BTreeMap, BTreeSet};

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use sha2::{Digest, Sha256};

use crate::KernelError;

fn validate_input(input: &str) -> Result<(), KernelError> {
    if !input.is_ascii() || input.bytes().any(|byte| byte.is_ascii_control()) {
        return Err(KernelError::NonAsciiInput);
    }
    Ok(())
}

fn is_letter(byte: u8) -> bool {
    byte.is_ascii_alphabetic()
}

fn is_vowel(byte: u8) -> bool {
    matches!(byte.to_ascii_lowercase(), b'a' | b'e' | b'i' | b'o' | b'u')
}

fn words(input: &str) -> Vec<&str> {
    let bytes = input.as_bytes();
    let mut found = Vec::new();
    let mut start = None;
    for (index, byte) in bytes.iter().copied().enumerate() {
        if is_letter(byte) {
            start.get_or_insert(index);
        } else if let Some(word_start) = start.take() {
            found.push(&input[word_start..index]);
        }
    }
    if let Some(word_start) = start {
        found.push(&input[word_start..]);
    }
    found
}

fn preserving_word_map(input: &str, mut map: impl FnMut(u8, usize) -> u8) -> String {
    let mut position = 0_usize;
    input
        .bytes()
        .map(|byte| {
            if is_letter(byte) {
                let transformed = map(byte, position);
                position += 1;
                transformed as char
            } else {
                position = 0;
                byte as char
            }
        })
        .collect()
}

fn levenshtein(left: &[u8], right: &[u8]) -> usize {
    let mut previous = (0..=right.len()).collect::<Vec<_>>();
    let mut current = vec![0; right.len() + 1];
    for (left_index, left_byte) in left.iter().enumerate() {
        current[0] = left_index + 1;
        for (right_index, right_byte) in right.iter().enumerate() {
            let substitution = previous[right_index] + usize::from(left_byte != right_byte);
            let insertion = current[right_index] + 1;
            let deletion = previous[right_index + 1] + 1;
            current[right_index + 1] = substitution.min(insertion).min(deletion);
        }
        std::mem::swap(&mut previous, &mut current);
    }
    previous[right.len()]
}

pub fn transform_all(input: &str) -> Result<[String; 33], KernelError> {
    validate_input(input)?;
    let outputs = (1_u8..=33)
        .map(|label| transform_rule(label, input))
        .collect::<Result<Vec<_>, _>>()?;
    outputs.try_into().map_err(|outputs: Vec<String>| {
        KernelError::InvalidCatalog(format!("expected 33 outputs, found {}", outputs.len()))
    })
}

pub fn transform_rule(label: u8, input: &str) -> Result<String, KernelError> {
    if !(1..=33).contains(&label) {
        return Err(KernelError::UnknownRule(label));
    }
    validate_input(input)?;
    let input_words = words(input);

    let output = match label {
        1 => input.to_owned(),
        2 => input.to_ascii_uppercase(),
        3 => input.to_ascii_lowercase(),
        4 => input.bytes().rev().map(char::from).collect(),
        5 => input
            .bytes()
            .map(|byte| match byte {
                b'a'..=b'm' | b'A'..=b'M' => (byte + 13) as char,
                b'n'..=b'z' | b'N'..=b'Z' => (byte - 13) as char,
                _ => byte as char,
            })
            .collect(),
        6 => BASE64_STANDARD.encode(input.as_bytes()),
        7 => input
            .bytes()
            .filter(|byte| is_vowel(*byte))
            .map(|byte| byte.to_ascii_lowercase() as char)
            .collect(),
        8 => input
            .bytes()
            .filter(|byte| !is_vowel(*byte))
            .map(char::from)
            .collect(),
        9 => {
            let sum = input.bytes().map(u64::from).sum::<u64>();
            format!("ASCII_SUM={sum}; MOD1024={}", sum % 1024)
        }
        10 => format!("CRC32({:08X})", crc32fast::hash(input.as_bytes())),
        11 => format!("SHA256({})", hex::encode(Sha256::digest(input.as_bytes()))),
        12 => format!("WORDS={}", input_words.len()),
        13 => format!(
            "CHARS_TOTAL={}; CHARS_NO_SPACE={}",
            input.len(),
            input.bytes().filter(|byte| *byte != b' ').count()
        ),
        14 => format!("BYTES_UTF8={}", input.len()),
        15 => {
            let letters = input.bytes().filter(|byte| is_letter(*byte)).count();
            let vowels = input.bytes().filter(|byte| is_vowel(*byte)).count();
            format!(
                "LETTERS={letters}; VOWELS={vowels}; CONSONANTS={}",
                letters - vowels
            )
        }
        16 => {
            let compressed = input.replace(' ', "");
            format!(
                "{{\"compressed\":{},\"length\":{}}}",
                serde_json::to_string(&compressed).expect("serializing a string cannot fail"),
                compressed.len()
            )
        }
        17 => format!(
            "WORD_LENGTHS={}",
            input_words
                .iter()
                .map(|word| word.len().to_string())
                .collect::<Vec<_>>()
                .join(",")
        ),
        18 => {
            let mut seen = BTreeSet::new();
            let unique = input
                .bytes()
                .filter(|byte| is_letter(*byte))
                .map(|byte| byte.to_ascii_lowercase())
                .filter(|byte| seen.insert(*byte))
                .map(char::from)
                .collect::<String>();
            format!("UNIQUE_LETTERS={unique}")
        }
        19 => {
            let sorted = input
                .bytes()
                .filter(|byte| is_letter(*byte))
                .map(|byte| byte.to_ascii_lowercase())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .map(char::from)
                .collect::<String>();
            format!("SORTED_UNIQUE_LETTERS={sorted}")
        }
        20 => {
            let digits = input.bytes().filter(u8::is_ascii_digit).count();
            let punctuation = input
                .bytes()
                .filter(|byte| !is_letter(*byte) && !byte.is_ascii_digit() && *byte != b' ')
                .count();
            format!("DIGITS={digits}; PUNCT={punctuation}")
        }
        21 => format!(
            "WORDS_REVERSED -> {}",
            input_words
                .iter()
                .rev()
                .map(|word| word.to_ascii_lowercase())
                .collect::<Vec<_>>()
                .join(" ")
        ),
        22 => format!(
            "TITLECASE -> {}",
            preserving_word_map(input, |byte, position| {
                if position == 0 {
                    byte.to_ascii_uppercase()
                } else {
                    byte.to_ascii_lowercase()
                }
            })
        ),
        23 => format!(
            "ALTERNATING -> {}",
            preserving_word_map(input, |byte, position| {
                if position % 2 == 0 {
                    byte.to_ascii_lowercase()
                } else {
                    byte.to_ascii_uppercase()
                }
            })
        ),
        24 => format!(
            "LEET -> {}",
            input
                .bytes()
                .map(|byte| match byte.to_ascii_lowercase() {
                    b'a' => '4',
                    b'e' => '3',
                    b'i' => '1',
                    b'o' => '0',
                    b's' => '5',
                    b't' => '7',
                    _ => byte as char,
                })
                .collect::<String>()
        ),
        25 => format!(
            "CONSONANTS -> {}",
            input
                .bytes()
                .filter(|byte| is_letter(*byte) && !is_vowel(*byte))
                .map(char::from)
                .collect::<String>()
        ),
        26 => format!(
            "BIGRAMS -> {}",
            input_words
                .windows(2)
                .map(|pair| format!(
                    "{} {}",
                    pair[0].to_ascii_lowercase(),
                    pair[1].to_ascii_lowercase()
                ))
                .collect::<Vec<_>>()
                .join(" | ")
        ),
        27 => format!(
            "TRIGRAMS -> {}",
            input_words
                .windows(3)
                .map(|triple| format!(
                    "{} {} {}",
                    triple[0].to_ascii_lowercase(),
                    triple[1].to_ascii_lowercase(),
                    triple[2].to_ascii_lowercase()
                ))
                .collect::<Vec<_>>()
                .join(" | ")
        ),
        28 => {
            let lowered = input_words
                .iter()
                .map(|word| word.to_ascii_lowercase())
                .collect::<Vec<_>>();
            let mut indexes = BTreeMap::<String, Vec<usize>>::new();
            for (index, word) in lowered.iter().enumerate() {
                indexes.entry(word.clone()).or_default().push(index + 1);
            }
            let repeated = lowered
                .iter()
                .find_map(|word| indexes.get(word).filter(|hits| hits.len() > 1).map(|hits| (word, hits)))
                .ok_or(KernelError::NoRepeatedWord)?;
            format!(
                "{{\"word\":{},\"indexes\":[{}]}}",
                serde_json::to_string(repeated.0).expect("serializing a word cannot fail"),
                repeated
                    .1
                    .iter()
                    .map(usize::to_string)
                    .collect::<Vec<_>>()
                    .join(",")
            )
        }
        29 => {
            let letters = input
                .bytes()
                .filter(|byte| is_letter(*byte))
                .map(|byte| byte.to_ascii_lowercase())
                .collect::<Vec<_>>();
            let palindrome = letters.iter().eq(letters.iter().rev());
            format!("PALINDROME={}", if palindrome { "TRUE" } else { "FALSE" })
        }
        30 => {
            if input_words.len() < 6 {
                return Err(KernelError::InsufficientWords {
                    required: 6,
                    actual: input_words.len(),
                });
            }
            let head = format!(
                "{} {}",
                input_words[0].to_ascii_lowercase(),
                input_words[1].to_ascii_lowercase()
            );
            let pivot = input_words[3].to_ascii_lowercase();
            let first_tail = input_words[5].to_ascii_lowercase();
            let final_word = input_words.last().expect("six words exist").to_ascii_lowercase();
            format!(
                "{{\"head\":{},\"pivot\":{},\"tail\":[{},{}]}}",
                serde_json::to_string(&head).expect("serializing head cannot fail"),
                serde_json::to_string(&pivot).expect("serializing pivot cannot fail"),
                serde_json::to_string(&first_tail).expect("serializing tail cannot fail"),
                serde_json::to_string(&final_word).expect("serializing tail cannot fail")
            )
        }
        31 => {
            let max_length = input_words.iter().map(|word| word.len()).max().unwrap_or(0);
            let longest = input_words
                .iter()
                .copied()
                .find(|word| word.len() == max_length)
                .unwrap_or("");
            format!(
                "LONGEST_WORD={}; LENGTH={}",
                longest.to_ascii_lowercase(),
                longest.len()
            )
        }
        32 => {
            let letters = input
                .bytes()
                .filter(|byte| is_letter(*byte))
                .map(|byte| byte.to_ascii_lowercase())
                .collect::<Vec<_>>();
            let reversed = letters.iter().copied().rev().collect::<Vec<_>>();
            format!(
                "LEVENSHTEIN(LETTERS,REVERSED)={}",
                levenshtein(&letters, &reversed)
            )
        }
        33 => "VERIFIED::RULES=33::COMPLETE".to_owned(),
        _ => unreachable!("rule range checked above"),
    };
    Ok(output)
}
