use std::{
    env, io,
    process::{Command, ExitCode},
};

fn main() -> io::Result<ExitCode> {
    let executable = env::current_exe()?;
    let resources = executable
        .parent()
        .and_then(|bin| bin.parent())
        .ok_or_else(|| io::Error::other("Install aster-cli in resources/bin"))?;
    let application = resources
        .parent()
        .ok_or_else(|| io::Error::other("Aster installation directory is missing"))?;
    let runtime = if cfg!(target_os = "windows") {
        "Aster.exe"
    } else if cfg!(target_os = "macos") {
        "MacOS/Aster"
    } else {
        "aster"
    };
    let mut command = Command::new(application.join(runtime));
    command
        .env("ELECTRON_RUN_AS_NODE", "1")
        .arg(resources.join("app.asar/dist-electron/electron/author-cli.js"))
        .args(env::args_os().skip(1));

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        Err(command.exec())
    }
    #[cfg(not(unix))]
    {
        let status = command.status()?;
        Ok(ExitCode::from(
            status
                .code()
                .and_then(|n| u8::try_from(n).ok())
                .unwrap_or(1),
        ))
    }
}
