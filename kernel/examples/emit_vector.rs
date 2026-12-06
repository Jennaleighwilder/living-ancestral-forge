fn main() {
    let sentence = "Four silver rivers cross four old valleys before sunrise.";
    let output = murder_kernel::transform_all(sentence).expect("sealed vector must evaluate");
    println!(
        "{}",
        serde_json::to_string(&output.to_vec()).expect("vector must serialize")
    );
}
