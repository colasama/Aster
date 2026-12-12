use std::{
    env, io,
    process::{Command, ExitCode},
};

pub struct Studio;

impl Studio {
    pub fn launch(entry: &str) -> io::Result<ExitCode> {
        let executable = env::current_exe()?;
        let root = executable
            .parent()
            .and_then(|bin| bin.parent())
            .ok_or_else(|| io::Error::other("Install the Studio launcher in bin"))?;
        let node = root
            .join("studio")
            .join(format!("node{}", env::consts::EXE_SUFFIX));
        let mut command = Command::new(if node.is_file() { node } else { "node".into() });
        command
            .arg(root.join("studio/electron").join(entry))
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
}
