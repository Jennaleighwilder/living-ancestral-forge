use murder_kernel::{catalog::load_catalog, transform_all, transform_rule, KernelError, RULES_SHA256};
use pretty_assertions::assert_eq;

const SENTENCE: &str = "Four silver rivers cross four old valleys before sunrise.";

const EXPECTED: [&str; 33] = [
    "Four silver rivers cross four old valleys before sunrise.",
    "FOUR SILVER RIVERS CROSS FOUR OLD VALLEYS BEFORE SUNRISE.",
    "four silver rivers cross four old valleys before sunrise.",
    ".esirnus erofeb syellav dlo ruof ssorc srevir revlis ruoF",
    "Sbhe fvyire eviref pebff sbhe byq inyyrlf orsber fhaevfr.",
    "Rm91ciBzaWx2ZXIgcml2ZXJzIGNyb3NzIGZvdXIgb2xkIHZhbGxleXMgYmVmb3JlIHN1bnJpc2Uu",
    "ouieieoouoaeeoeuie",
    "Fr slvr rvrs crss fr ld vllys bfr snrs.",
    "ASCII_SUM=5531; MOD1024=411",
    "CRC32(B010A6E2)",
    "SHA256(e914d1104c4d8af6f37c23235e45c893b8d01b5d2dddc029767a61a9ad96fa0d)",
    "WORDS=9",
    "CHARS_TOTAL=57; CHARS_NO_SPACE=49",
    "BYTES_UTF8=57",
    "LETTERS=48; VOWELS=18; CONSONANTS=30",
    "{\"compressed\":\"Foursilverriverscrossfouroldvalleysbeforesunrise.\",\"length\":49}",
    "WORD_LENGTHS=4,6,6,5,4,3,7,6,7",
    "UNIQUE_LETTERS=foursilvecdaybn",
    "SORTED_UNIQUE_LETTERS=abcdefilnorsuvy",
    "DIGITS=0; PUNCT=1",
    "WORDS_REVERSED -> sunrise before valleys old four cross rivers silver four",
    "TITLECASE -> Four Silver Rivers Cross Four Old Valleys Before Sunrise.",
    "ALTERNATING -> fOuR sIlVeR rIvErS cRoSs fOuR oLd vAlLeYs bEfOrE sUnRiSe.",
    "LEET -> F0ur 51lv3r r1v3r5 cr055 f0ur 0ld v4ll3y5 b3f0r3 5unr153.",
    "CONSONANTS -> Frslvrrvrscrssfrldvllysbfrsnrs",
    "BIGRAMS -> four silver | silver rivers | rivers cross | cross four | four old | old valleys | valleys before | before sunrise",
    "TRIGRAMS -> four silver rivers | silver rivers cross | rivers cross four | cross four old | four old valleys | old valleys before | valleys before sunrise",
    "{\"word\":\"four\",\"indexes\":[1,5]}",
    "PALINDROME=FALSE",
    "{\"head\":\"four silver\",\"pivot\":\"cross\",\"tail\":[\"old\",\"sunrise\"]}",
    "LONGEST_WORD=valleys; LENGTH=7",
    "LEVENSHTEIN(LETTERS,REVERSED)=40",
    "VERIFIED::RULES=33::COMPLETE",
];

#[test]
fn embedded_catalog_is_pinned_and_complete() {
    let catalog = load_catalog().expect("catalog should parse and verify");
    assert_eq!(catalog.schema, "voices-lab.rules.v2");
    assert_eq!(catalog.rules.len(), 33);
    assert_eq!(RULES_SHA256, "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2");
}

#[test]
fn all_33_transforms_match_the_sealed_reference_vector() {
    let actual = transform_all(SENTENCE).expect("reference sentence is valid");
    assert_eq!(actual, EXPECTED.map(str::to_owned));

    for (index, expected) in EXPECTED.iter().enumerate() {
        assert_eq!(transform_rule((index + 1) as u8, SENTENCE).unwrap(), *expected);
    }
}

#[test]
fn transforms_reject_undefined_inputs_instead_of_guessing() {
    assert_eq!(transform_rule(0, SENTENCE), Err(KernelError::UnknownRule(0)));
    assert_eq!(transform_rule(34, SENTENCE), Err(KernelError::UnknownRule(34)));
    assert_eq!(transform_rule(1, "café"), Err(KernelError::NonAsciiInput));
    assert_eq!(
        transform_rule(28, "every word occurs once"),
        Err(KernelError::NoRepeatedWord),
    );
    assert_eq!(
        transform_rule(30, "only five words live here"),
        Err(KernelError::InsufficientWords { required: 6, actual: 5 }),
    );
}

#[test]
fn edge_grammars_are_literal_and_deterministic() {
    assert_eq!(transform_rule(20, "A 7-b!" ).unwrap(), "DIGITS=1; PUNCT=2");
    assert_eq!(transform_rule(23, "AB cd-E" ).unwrap(), "ALTERNATING -> aB cD-e");
    assert_eq!(transform_rule(29, "A man a plan a canal Panama").unwrap(), "PALINDROME=TRUE");
}
