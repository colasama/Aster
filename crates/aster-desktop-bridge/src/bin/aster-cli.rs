mod support;

fn main() -> std::io::Result<std::process::ExitCode> {
    support::Studio::launch("author-cli.js")
}
