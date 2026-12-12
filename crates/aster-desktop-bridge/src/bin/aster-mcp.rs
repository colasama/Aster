mod support;

fn main() -> std::io::Result<std::process::ExitCode> {
    support::Studio::launch("automation-mcp.js")
}
